"use strict";

// Vendored auth + guest-token-cap helpers — a self-contained implementation of
// the stjarre platform pattern so this repo reads standalone on GitHub.
//
// Two modes (AUTH_MODE):
//   open     -> no login; every request authorized. Local dev / standalone eval.
//   platform -> validate a Bearer session against the shared sessions table,
//               authorize via tool assignment, and bound guest spend by token cap.
//
// Sessions live in SESSIONS_TABLE keyed by `token`; user profiles + tools + guest
// codes live in MAIN_TABLE. The ttb Lambda reads/writes these shared tables
// directly (same account), so guest redemption needs no call back to stjarre.

const crypto = require("crypto");

const AUTH_MODE = process.env.AUTH_MODE || "open";
const MAIN_TABLE = process.env.MAIN_TABLE;
const SESSIONS_TABLE = process.env.SESSIONS_TABLE;
const TOOL_HOST = process.env.TTB_TOOL_HOST; // e.g. "ttb.stjarre.com"
const ACTIVITY_THRESHOLD = 300; // seconds between lastActivity touch-ups
const GUEST_USER_DOMAIN = "stjarre.demo";
const GUEST_SESSION_EXPIRY = 24 * 60 * 60; // hygiene only — the token cap is the real guard

let _doc = null;
function doc() {
  if (_doc) return _doc;
  const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
  const { DynamoDBDocumentClient } = require("@aws-sdk/lib-dynamodb");
  _doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || "us-east-1" }), {
    marshallOptions: { removeUndefinedValues: true },
  });
  return _doc;
}

function bearer(event) {
  const h = event.headers || {};
  const raw = h.authorization || h.Authorization || "";
  return raw.startsWith("Bearer ") ? raw.slice(7) : null;
}

// ---- Session + authorization ----------------------------------------------
async function validateSession(token) {
  const { GetCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");
  const now = Math.floor(Date.now() / 1000);
  const res = await doc().send(new GetCommand({ TableName: SESSIONS_TABLE, Key: { token } }));
  const s = res.Item;
  if (!s || (s.expiresAt && s.expiresAt < now)) return null;
  if (now - (s.lastActivity || 0) > ACTIVITY_THRESHOLD) {
    await doc().send(new UpdateCommand({
      TableName: SESSIONS_TABLE,
      Key: { token },
      UpdateExpression: "SET lastActivity = :now",
      ExpressionAttributeValues: { ":now": now },
    })).catch(() => {});
  }
  return s.email;
}

async function getUser(email) {
  const { GetCommand } = require("@aws-sdk/lib-dynamodb");
  const r = await doc().send(new GetCommand({ TableName: MAIN_TABLE, Key: { PK: `USER#${email}`, SK: "PROFILE" } }));
  return r.Item || null;
}

async function userHasToolAccess(user) {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.isGuest) return true; // spend bounded by guest token cap
  const { GetCommand } = require("@aws-sdk/lib-dynamodb");
  for (const toolId of user.assignedTools || []) {
    const t = await doc().send(new GetCommand({ TableName: MAIN_TABLE, Key: { PK: "TOOLS", SK: `TOOL#${toolId}` } }));
    if (!t.Item?.url) continue;
    try {
      if (new URL(t.Item.url).hostname === TOOL_HOST) return true;
    } catch {
      /* ignore malformed URL */
    }
  }
  return false;
}

/**
 * Resolve the auth context for a request.
 * @returns {Promise<{authorized:boolean, status?:number, mode:string, user:object|null, guestCode?:string}>}
 */
async function getAuthContext(event) {
  if (AUTH_MODE !== "platform") return { authorized: true, mode: "open", user: null };
  const token = bearer(event);
  if (!token) return { authorized: false, status: 401, mode: "platform", user: null };
  const email = await validateSession(token);
  if (!email) return { authorized: false, status: 401, mode: "platform", user: null };
  const user = await getUser(email);
  if (!user) return { authorized: false, status: 401, mode: "platform", user: null };
  if (!(await userHasToolAccess(user))) return { authorized: false, status: 403, mode: "platform", user };
  return { authorized: true, mode: "platform", user, guestCode: user.isGuest ? user.guestCode : undefined };
}

// ---- Guest redemption + token cap -----------------------------------------
async function loadGuestCode(code) {
  const { GetCommand } = require("@aws-sdk/lib-dynamodb");
  const res = await doc().send(new GetCommand({ TableName: MAIN_TABLE, Key: { PK: "GUEST", SK: `CODE#${code}` } }));
  return res.Item || null;
}

function capExhausted(codeRow) {
  return !codeRow || codeRow.revoked === true || (codeRow.totalTokensUsed || 0) >= (codeRow.tokenCap || 0);
}

async function recordGuestUsage(code, tokensIn, tokensOut) {
  const { UpdateCommand } = require("@aws-sdk/lib-dynamodb");
  try {
    await doc().send(new UpdateCommand({
      TableName: MAIN_TABLE,
      Key: { PK: "GUEST", SK: `CODE#${code}` },
      UpdateExpression: "ADD totalTokensUsed :d SET lastUsedAt = :now",
      ExpressionAttributeValues: { ":d": (tokensIn || 0) + (tokensOut || 0), ":now": Date.now() },
    }));
  } catch (err) {
    console.warn("recordGuestUsage failed:", err.message);
  }
}

// Redeem a guest code for a session — mirrors stjarre's /auth/redeem-guest,
// writing to the same shared tables (synthetic guest user + session row).
async function redeemGuest(code, sourceIp) {
  const { PutCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");
  const trimmed = typeof code === "string" ? code.trim() : "";
  if (!trimmed) return { status: 400, body: { error: "Code is required" } };

  const row = await loadGuestCode(trimmed);
  if (!row || row.revoked === true) return { status: 400, body: { error: "This demo link is invalid or has been revoked." } };
  if ((row.totalTokensUsed || 0) >= (row.tokenCap || 0)) {
    return { status: 403, body: { error: "This demo session has reached its usage limit." } };
  }

  const guestEmail = `guest-${trimmed}@${GUEST_USER_DOMAIN}`;
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);

  await doc().send(new PutCommand({
    TableName: MAIN_TABLE,
    Item: {
      PK: `USER#${guestEmail}`, SK: "PROFILE", email: guestEmail, name: row.label || `Guest ${trimmed}`,
      role: "user", status: "active", isGuest: true, guestCode: trimmed, assignedTools: [],
      createdAt: nowMs, GSI1PK: "USERS", GSI1SK: `ACTIVE#${nowMs}`,
    },
  }));

  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = nowSec + GUEST_SESSION_EXPIRY;
  await doc().send(new PutCommand({
    TableName: SESSIONS_TABLE,
    Item: { token, email: guestEmail, createdAt: nowSec, expiresAt, ttl: expiresAt, isGuest: true, guestCode: trimmed },
  }));

  await doc().send(new UpdateCommand({
    TableName: MAIN_TABLE,
    Key: { PK: "GUEST", SK: `CODE#${trimmed}` },
    UpdateExpression: "ADD redeemCount :one SET lastUsedAt = :now, lastUsedIp = :ip",
    ExpressionAttributeValues: { ":one": 1, ":now": nowMs, ":ip": sourceIp || "unknown" },
  })).catch(() => {});

  return {
    status: 200,
    body: { token, expiresAt: expiresAt * 1000, user: { email: guestEmail, name: row.label || `Guest ${trimmed}`, role: "user", isGuest: true } },
  };
}

module.exports = { AUTH_MODE, getAuthContext, loadGuestCode, capExhausted, recordGuestUsage, redeemGuest };
