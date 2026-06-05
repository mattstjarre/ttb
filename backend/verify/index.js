"use strict";

// TTB Label Verification — synchronous API handler (API Gateway proxy).
// Routes:
//   GET  /config              -> client bootstrap
//   POST /verify              -> verify a single label (sync, ~5s)
//   POST /batch               -> create a batch, return presigned upload URLs
//   POST /batch/{id}/enqueue  -> fan uploaded images out to the worker queue
//   GET  /batch/{id}          -> poll batch progress + results

const crypto = require("crypto");
const { verifyApplication } = require("./lib/verify");
const { requirementsFor, FIELD_LABELS } = require("./lib/rules");
const { getAuthContext, loadGuestCode, capExhausted, recordGuestUsage, redeemGuest } = require("./shared/auth");
const { writeEvent } = require("./shared/audit");
const { createBatch, getBatch } = require("./lib/store");
const { corsHeaders } = require("./lib/cors");
const { logger } = require("./shared/log");

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "").split(",").filter(Boolean);
const AUTH_MODE = process.env.AUTH_MODE || "open";
const UPLOADS_BUCKET = process.env.UPLOADS_BUCKET;
const BATCH_QUEUE_URL = process.env.BATCH_QUEUE_URL;

function respond(statusCode, body, origin) {
  return { statusCode, headers: corsHeaders(ALLOWED_ORIGINS, origin), body: JSON.stringify(body) };
}

exports.handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || "";
  const method = event.httpMethod;
  const resource = event.resource || event.path || "";
  const log = logger(event.requestContext?.requestId || crypto.randomUUID());

  if (method === "OPTIONS") return respond(204, {}, origin);

  try {
    log.info("request", { method, resource });
    if (resource === "/config" && method === "GET") {
      return respond(200, { service: "ttb-label-verification", authMode: AUTH_MODE, status: "ok" }, origin);
    }

    // Who am I? Powers the frontend access gate (matches the agent's pattern).
    if (resource === "/me" && method === "GET") {
      const auth = await getAuthContext(event);
      if (!auth.authorized) {
        return respond(auth.status || 401, { authorized: false, user: auth.user || null }, origin);
      }
      return respond(200, { authorized: true, user: auth.user || null, isGuest: !!auth.guestCode }, origin);
    }

    // Guest redemption is unauthenticated — it IS the login step.
    if (resource === "/auth/redeem-guest" && method === "POST") {
      const { code } = JSON.parse(event.body || "{}");
      const sourceIp = event.requestContext?.identity?.sourceIp || "unknown";
      const result = await redeemGuest(code, sourceIp);
      if (result.status === 200 && result.body?.user?.email) {
        await writeEvent({ email: result.body.user.email, type: "guest_redeem" }).catch(() => {});
      }
      return respond(result.status, result.body, origin);
    }

    const auth = await getAuthContext(event);
    if (!auth.authorized) return respond(auth.status || 401, { error: "Unauthorized" }, origin);

    if (resource === "/verify" && method === "POST") return handleVerify(event, origin, auth, log);
    if (resource === "/batch" && method === "POST") return handleCreateBatch(event, origin, auth);
    if (resource === "/batch/{id}/enqueue" && method === "POST") return handleEnqueue(event, origin);
    if (resource === "/batch/{id}" && method === "GET") return handleGetBatch(event, origin);

    return respond(404, { error: "Not found", resource, method }, origin);
  } catch (err) {
    log.error("handler_error", { resource, method, message: err.message, stack: err.stack });
    return respond(500, { error: "Internal error", detail: err.message }, origin);
  }
};

async function handleVerify(event, origin, auth, log) {
  const body = JSON.parse(event.body || "{}");
  const { imageBase64, mimeType = "image/png", images, application = null, escalate = true } = body;

  // Accept an application's images (front/back/neck) or a single legacy image.
  let imageList;
  if (Array.isArray(images) && images.length) {
    imageList = images.slice(0, 5).map((im) => ({ bytes: Buffer.from(im.base64, "base64"), mimeType: im.mimeType || "image/png" }));
  } else if (imageBase64) {
    imageList = [{ bytes: Buffer.from(imageBase64, "base64"), mimeType }];
  } else {
    return respond(400, { error: "Provide images[] or imageBase64" }, origin);
  }

  // If an application is provided it must be COMPLETE — reject before spending a
  // Bedrock call (and a guest's token budget) on an incomplete submission.
  // A null/empty application means regulatory-only, which is allowed.
  if (application && typeof application === "object") {
    const MATCH = ["brandName", "classType", "alcoholContent", "netContents", "producerName", "producerAddress", "countryOfOrigin"];
    const anyFilled = MATCH.some((k) => String(application[k] ?? "").trim());
    if (anyFilled) {
      const missing = requirementsFor(application.beverageType || "distilled_spirits").required.filter(
        (k) => !String(application[k] ?? "").trim()
      );
      if (missing.length) {
        const labels = missing.map((k) => FIELD_LABELS[k] || k).join(", ");
        return respond(400, { error: `Application is incomplete — missing required field(s): ${labels}` }, origin);
      }
    }
  }

  // Guest token-cap pre-check.
  let guestCode = auth.guestCode || null;
  if (guestCode) {
    const codeRow = await loadGuestCode(guestCode);
    if (!codeRow) return respond(403, { error: "Invalid guest code" }, origin);
    if (capExhausted(codeRow)) return respond(403, { error: "Guest token cap reached" }, origin);
  }

  const result = await verifyApplication(imageList, application, { escalate });

  // Bill the guest cap after a successful run.
  const t = totalTokens(result);
  if (guestCode) {
    await recordGuestUsage(guestCode, t.inputTokens, t.outputTokens);
  }

  // Record the verification on the user's activity timeline (powers the
  // dashboard "Guest activity" view). Fire-and-forget.
  if (auth.user?.email) {
    await writeEvent({
      email: auth.user.email,
      type: "label_verify",
      overall: result.overall,
      beverageType: result.beverageType,
      flagged: result.fields.filter((f) => f.status !== "pass").length,
      fieldsChecked: result.fields.length,
      latencyMs: result.latencyMs,
      tokensIn: t.inputTokens,
      tokensOut: t.outputTokens,
    }).catch(() => {});
  }

  log?.info("verify_complete", {
    overall: result.overall,
    beverageType: result.beverageType,
    imageCount: result.imageCount,
    fieldsChecked: result.fields.length,
    flagged: result.fields.filter((f) => f.status !== "pass").length,
    escalations: result.escalations?.length || 0,
    latencyMs: result.latencyMs,
    tokensIn: t.inputTokens,
    tokensOut: t.outputTokens,
    costUsd: result.usage?.totalCostUsd,
    isGuest: !!guestCode,
  });
  return respond(200, result, origin);
}

function totalTokens(result) {
  const e = result.usage?.extract || {};
  const esc = result.usage?.escalation?.tokens || {};
  return {
    inputTokens: (e.inputTokens || 0) + (esc.inputTokens || 0),
    outputTokens: (e.outputTokens || 0) + (esc.outputTokens || 0),
  };
}

// Create a batch and hand back presigned PUT URLs for each label image.
async function handleCreateBatch(event, origin, auth) {
  const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");
  const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
  const s3 = new S3Client({ region: process.env.AWS_REGION || "us-east-1" });

  const body = JSON.parse(event.body || "{}");
  const count = Math.min(Math.max(parseInt(body.count, 10) || 0, 1), 500);
  const batchId = crypto.randomUUID();
  const items = Array.from({ length: count }, (_, i) => ({ key: `${batchId}/${i}` }));

  const uploads = await Promise.all(
    items.map(async (it) => ({
      key: it.key,
      url: await getSignedUrl(s3, new PutObjectCommand({ Bucket: UPLOADS_BUCKET, Key: it.key }), { expiresIn: 900 }),
    }))
  );

  await createBatch(batchId, items, auth.user?.email || null);
  return respond(200, { batchId, uploads }, origin);
}

// Fan uploaded images out to the worker queue (one SQS message per label).
async function handleEnqueue(event, origin) {
  const { SQSClient, SendMessageBatchCommand } = require("@aws-sdk/client-sqs");
  const sqs = new SQSClient({ region: process.env.AWS_REGION || "us-east-1" });

  const batchId = event.pathParameters?.id;
  const body = JSON.parse(event.body || "{}");
  const items = Array.isArray(body.items) ? body.items : [];
  if (!batchId || !items.length) return respond(400, { error: "batchId and items[] required" }, origin);

  // SQS SendMessageBatch caps at 10 per call.
  for (let i = 0; i < items.length; i += 10) {
    const chunk = items.slice(i, i + 10);
    await sqs.send(new SendMessageBatchCommand({
      QueueUrl: BATCH_QUEUE_URL,
      Entries: chunk.map((it, j) => ({
        Id: String(i + j),
        MessageBody: JSON.stringify({ batchId, key: it.key, mimeType: it.mimeType || "image/png", application: it.application || null }),
      })),
    }));
  }
  return respond(202, { batchId, enqueued: items.length }, origin);
}

async function handleGetBatch(event, origin) {
  const batchId = event.pathParameters?.id;
  const batch = await getBatch(batchId);
  if (!batch) return respond(404, { error: "Batch not found" }, origin);
  return respond(200, batch, origin);
}
