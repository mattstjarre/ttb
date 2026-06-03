"use strict";

// Append-only per-user activity stream — same schema as the stjarre platform's
// audit log (PK: AUDIT#{email}), so ttb guest sessions surface in the dashboard's
// "Guest activity" timeline alongside everything else. Fire-and-forget: a failed
// audit write must never break a verification.

const crypto = require("crypto");

const MAIN_TABLE = process.env.MAIN_TABLE;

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

async function writeEvent({ email, type, ...rest }) {
  if (!email || !type || !MAIN_TABLE) return;
  const ts = Date.now();
  const id = crypto.randomBytes(4).toString("hex");
  try {
    const { PutCommand } = require("@aws-sdk/lib-dynamodb");
    await doc().send(
      new PutCommand({
        TableName: MAIN_TABLE,
        // Reverse-padded ts so newest sorts first on a ScanIndexForward=false query.
        Item: { PK: `AUDIT#${email}`, SK: `EVT#${String(ts).padStart(13, "0")}#${id}`, email, type, ts, ...rest },
      })
    );
  } catch (err) {
    console.warn("audit.writeEvent failed:", err.message);
  }
}

module.exports = { writeEvent };
