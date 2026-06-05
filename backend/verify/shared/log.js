"use strict";

// Minimal structured JSON logger. One JSON object per line, queryable directly
// in CloudWatch Logs Insights. Every line carries a correlationId so a single
// request can be traced across the API handler and (for batch) the worker.
// Intentionally dependency-free — structured logging shouldn't add a package.

function emit(level, correlationId, event, fields) {
  const line = { level, ts: new Date().toISOString(), correlationId, event, ...(fields || {}) };
  (level === "ERROR" ? console.error : console.log)(JSON.stringify(line));
}

// Returns a logger bound to one correlation id.
function logger(correlationId) {
  const id = correlationId || "unknown";
  return {
    correlationId: id,
    info: (event, fields) => emit("INFO", id, event, fields),
    warn: (event, fields) => emit("WARN", id, event, fields),
    error: (event, fields) => emit("ERROR", id, event, fields),
  };
}

module.exports = { logger };
