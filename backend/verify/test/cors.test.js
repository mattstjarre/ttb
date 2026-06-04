"use strict";

const { test } = require("node:test");
const assert = require("node:assert");
const { resolveAllowOrigin, corsHeaders } = require("../lib/cors");

const SITE = "https://ttb.stjarre.com";
const LOCAL = "http://localhost:3000";
const LIST = [SITE, LOCAL];

test("no allow-list configured -> wildcard (open / standalone deploy)", () => {
  assert.equal(resolveAllowOrigin([], SITE), "*");
  assert.equal(resolveAllowOrigin(undefined, SITE), "*");
  assert.equal(corsHeaders([], SITE)["Access-Control-Allow-Origin"], "*");
});

test("allow-listed origin is reflected exactly", () => {
  assert.equal(resolveAllowOrigin(LIST, SITE), SITE);
  assert.equal(resolveAllowOrigin(LIST, LOCAL), LOCAL);
});

test("configured allow-list NEVER wildcards an unknown origin (the hardening)", () => {
  // A cross-origin attacker site must not get "*" back — it gets a concrete
  // allowed origin instead, so the browser blocks the response.
  const evil = "https://evil.example.com";
  const allow = resolveAllowOrigin(LIST, evil);
  assert.notEqual(allow, "*");
  assert.notEqual(allow, evil);
  assert.equal(allow, SITE); // first configured origin
});

test("missing/empty origin with a configured list -> a concrete origin, not wildcard", () => {
  assert.equal(resolveAllowOrigin(LIST, ""), SITE);
  assert.equal(resolveAllowOrigin(LIST, undefined), SITE);
});

test("Vary: Origin is set whenever the response is origin-specific", () => {
  assert.equal(corsHeaders(LIST, SITE)["Vary"], "Origin");
  assert.equal(corsHeaders(LIST, "https://evil.example.com")["Vary"], "Origin");
  // Wildcard responses are not origin-specific, so no Vary needed.
  assert.equal(corsHeaders([], SITE)["Vary"], undefined);
});

test("standard CORS headers are always present", () => {
  const h = corsHeaders(LIST, SITE);
  assert.equal(h["Access-Control-Allow-Headers"], "Content-Type, Authorization");
  assert.equal(h["Access-Control-Allow-Methods"], "GET, POST, OPTIONS");
  assert.equal(h["Content-Type"], "application/json");
});
