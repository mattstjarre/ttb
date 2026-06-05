"use strict";

// Persistence for batch jobs and per-label results in the ttb-results table.
// Rows carry a TTL (~7 days) so nothing is retained long-term — see
// docs/production-considerations.md. The sync path does not need to store.

const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, PutCommand, GetCommand, QueryCommand } = require("@aws-sdk/lib-dynamodb");

const REGION = process.env.AWS_REGION || "us-east-1";
const TABLE = process.env.RESULTS_TABLE;
const TTL_DAYS = 7;

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: REGION }), {
  marshallOptions: { removeUndefinedValues: true },
});

function ttl() {
  return Math.floor(Date.now() / 1000) + TTL_DAYS * 86400;
}

async function createBatch(batchId, items, owner) {
  await doc.send(new PutCommand({
    TableName: TABLE,
    Item: { PK: `BATCH#${batchId}`, SK: "META", batchId, owner: owner || null, total: items.length, done: 0, createdAt: new Date().toISOString(), ttl: ttl() },
  }));
}

async function getBatch(batchId) {
  const meta = await doc.send(new GetCommand({ TableName: TABLE, Key: { PK: `BATCH#${batchId}`, SK: "META" } }));
  if (!meta.Item) return null;
  const items = await doc.send(new QueryCommand({
    TableName: TABLE,
    KeyConditionExpression: "PK = :pk AND begins_with(SK, :item)",
    ExpressionAttributeValues: { ":pk": `BATCH#${batchId}`, ":item": "ITEM#" },
  }));
  const rows = items.Items || [];
  // `done` is DERIVED from the number of stored item rows, not a running
  // counter. SQS delivers at-least-once, so a redelivered message must not
  // double-count: each item row is keyed by ITEM#<key> and overwrites in place,
  // making the count idempotent under retries.
  return { ...meta.Item, done: rows.length, results: rows.map((i) => i.result).filter(Boolean) };
}

async function putBatchItemResult(batchId, key, result) {
  // Idempotent: re-processing the same key overwrites the same row. No counter
  // increment — getBatch derives `done` from the item-row count (see above).
  await doc.send(new PutCommand({
    TableName: TABLE,
    Item: { PK: `BATCH#${batchId}`, SK: `ITEM#${key}`, key, result, ttl: ttl() },
  }));
}

module.exports = { createBatch, getBatch, putBatchItemResult };
