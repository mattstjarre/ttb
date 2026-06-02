"use strict";

// TTB Label Verification — synchronous API handler (API Gateway proxy).
//
// STUB: routing + CORS skeleton only. The extract -> compare -> escalate
// pipeline lands in step 3. Returns 501 for not-yet-implemented routes so the
// deployed shell is reachable and CORS works end-to-end.

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "").split(",").filter(Boolean);
const AUTH_MODE = process.env.AUTH_MODE || "open";

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0] || "*";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Content-Type": "application/json",
  };
}

function respond(statusCode, body, origin) {
  return { statusCode, headers: corsHeaders(origin), body: JSON.stringify(body) };
}

exports.handler = async (event) => {
  const origin = event.headers?.origin || event.headers?.Origin || "";
  const method = event.httpMethod;
  const resource = event.resource || event.path || "";

  if (method === "OPTIONS") return respond(204, {}, origin);

  // Client bootstrap — safe to expose, tells the SPA how the backend is configured.
  if (resource === "/config" && method === "GET") {
    return respond(200, { service: "ttb-label-verification", authMode: AUTH_MODE, status: "ok" }, origin);
  }

  return respond(501, { error: "Not implemented yet", resource, method }, origin);
};
