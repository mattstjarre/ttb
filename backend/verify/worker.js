"use strict";

// TTB Label Verification — batch worker (SQS event source, batchSize=1).
// Pulls the label image from S3, runs the same verify() pipeline as the sync
// path, and writes the per-label result to the results table. Concurrency is
// capped at the Lambda (reservedConcurrentExecutions) to respect the Bedrock
// account rate quota. Failures are reported back so SQS can retry / DLQ them.

const { verify } = require("./lib/verify");
const { putBatchItemResult } = require("./lib/store");
const { logger } = require("./shared/log");

const UPLOADS_BUCKET = process.env.UPLOADS_BUCKET;

async function getImage(key) {
  const { S3Client, GetObjectCommand } = require("@aws-sdk/client-s3");
  const s3 = new S3Client({ region: process.env.AWS_REGION || "us-east-1" });
  const res = await s3.send(new GetObjectCommand({ Bucket: UPLOADS_BUCKET, Key: key }));
  return Buffer.from(await res.Body.transformToByteArray());
}

exports.handler = async (event) => {
  const failures = [];
  for (const record of event.Records || []) {
    // Trace each label by its SQS message id; the batch/key tie it to the job.
    const log = logger(record.messageId);
    try {
      const msg = JSON.parse(record.body);
      const bytes = await getImage(msg.key);
      const result = await verify(bytes, msg.mimeType || "image/png", msg.application || null);
      await putBatchItemResult(msg.batchId, msg.key, result);
      log.info("batch_item_complete", {
        batchId: msg.batchId,
        key: msg.key,
        overall: result.overall,
        latencyMs: result.latencyMs,
        costUsd: result.usage?.totalCostUsd,
      });
    } catch (err) {
      // Reported back to SQS so it can retry, then DLQ after maxReceiveCount.
      log.error("batch_item_failed", { message: err.message });
      failures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures: failures };
};
