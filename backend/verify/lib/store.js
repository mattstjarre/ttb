"use strict";

// Persistence for batch jobs and per-label results in the ttb-results table.
// Rows carry a TTL (~7 days) so nothing is retained long-term — see
// docs/production-considerations.md. The sync path does not need to store.

const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, PutCommand, GetCommand, QueryCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");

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
  return { ...meta.Item, results: (items.Items || []).map((i) => i.result).filter(Boolean) };
}

async function putBatchItemResult(batchId, key, result) {
  await doc.send(new PutCommand({
    TableName: TABLE,
    Item: { PK: `BATCH#${batchId}`, SK: `ITEM#${key}`, key, result, ttl: ttl() },
  }));
  await doc.send(new UpdateCommand({
    TableName: TABLE,
    Key: { PK: `BATCH#${batchId}`, SK: "META" },
    UpdateExpression: "ADD done :one",
    ExpressionAttributeValues: { ":one": 1 },
  }));
}

module.exports = { createBatch, getBatch, putBatchItemResult };
