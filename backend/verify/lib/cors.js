"use strict";

// CORS header construction, isolated so it can be unit-tested without standing up
// the Lambda. The security-relevant rule: when an allow-list IS configured we never
// reflect a wildcard. An origin that is on the list is echoed back; an origin that
// is NOT on the list gets a concrete allowed origin instead of "*", so a browser
// blocks the cross-origin response rather than the API silently permitting any site.
// Only when NO allow-list is configured (the standalone / open-evaluation deploy)
// do we fall back to "*".
function resolveAllowOrigin(allowedOrigins, origin) {
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) {
    return "*"; // open mode: no allow-list configured
  }
  if (origin && allowedOrigins.includes(origin)) {
    return origin; // exact match — reflect it
  }
  return allowedOrigins[0]; // configured but not allowed — never wildcard
}

function corsHeaders(allowedOrigins, origin) {
  const allow = resolveAllowOrigin(allowedOrigins, origin);
  const headers = {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Content-Type": "application/json",
  };
  // Responses vary by request Origin whenever we may echo it — keep caches honest.
  if (allow !== "*") headers["Vary"] = "Origin";
  return headers;
}

module.exports = { resolveAllowOrigin, corsHeaders };
