"use strict";

// Vendored auth + guest-token-cap helpers (self-contained copy of the stjarre
// platform pattern, so this repo reads standalone on GitHub).
//
// Two modes, set by AUTH_MODE:
//   open     -> no login; every request authorized. Used for local dev and
//               standalone evaluation (no shared platform table).
//   platform -> validate a Bearer session against the shared MAIN_TABLE and,
//               for guest sessions, enforce a per-code token cap.
//
// NOTE: platform-mode session validation against the live stjarre schema is
// finalized in step 6 (stjarre wiring). Guest-cap helpers below match the known
// `PK: GUEST, SK: CODE#{code}` schema and are ready now.

const AUTH_MODE = process.env.AUTH_MODE || "open";
const MAIN_TABLE = process.env.MAIN_TABLE;

let doc = null;
function docClient() {
  if (doc) return doc;
  const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient } = require("@aws-sdk/lib-dynamodb");
  doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || "us-east-1" }));
  return doc;
}

function bearer(event) {
  const h = event.headers || {};
  const raw = h.authorization || h.Authorization || "";
  return raw.startsWith("Bearer ") ? raw.slice(7) : null;
}

/**
 * Resolve the auth context for a request.
 * @returns {Promise<{authorized:boolean, status?:number, mode:string, user:object|null, guestCode?:string}>}
 */
async function getAuthContext(event) {
  if (AUTH_MODE !== "platform") {
    return { authorized: true, mode: "open", user: null };
  }
  const token = bearer(event);
  if (!token) return { authorized: false, status: 401, mode: "platform", user: null };

  const user = await validateSession(token);
  if (!user) return { authorized: false, status: 401, mode: "platform", user: null };
  return { authorized: true, mode: "platform", user, guestCode: user.isGuest ? user.guestCode : undefined };
}

// TODO(step 6): validate against the live stjarre session schema in MAIN_TABLE.
async function validateSession(_token) {
  return null;
}

// --- Guest token-cap helpers (known schema) --------------------------------
async function loadGuestCode(code) {
  const { GetCommand } = require("@aws-sdk/lib-dynamodb");
  const res = await docClient().send(new GetCommand({ TableName: MAIN_TABLE, Key: { PK: "GUEST", SK: `CODE#${code}` } }));
  return res.Item || null;
}

function capExhausted(codeRow) {
  return codeRow && (codeRow.totalTokensUsed || 0) >= (codeRow.tokenCap || 0);
}

async function recordGuestUsage(code, tokensIn, tokensOut) {
  const { UpdateCommand } = require("@aws-sdk/lib-dynamodb");
  try {
    await docClient().send(new UpdateCommand({
      TableName: MAIN_TABLE,
      Key: { PK: "GUEST", SK: `CODE#${code}` },
      UpdateExpression: "ADD totalTokensUsed :d SET lastUsedAt = :now",
      ExpressionAttributeValues: { ":d": (tokensIn || 0) + (tokensOut || 0), ":now": new Date().toISOString() },
    }));
  } catch (err) {
    console.warn("recordGuestUsage failed:", err.message);
  }
}

module.exports = { AUTH_MODE, getAuthContext, loadGuestCode, capExhausted, recordGuestUsage };
