"use strict";

// TTB Label Verification — batch worker (SQS event source, batchSize=1).
// Pulls the label image from S3, runs the same verify() pipeline as the sync
// path, and writes the per-label result to the results table. Concurrency is
// capped at the Lambda (reservedConcurrentExecutions) to respect the Bedrock
// account rate quota. Failures are reported back so SQS can retry / DLQ them.

const { verify } = require("./lib/verify");
const { putBatchItemResult } = require("./lib/store");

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
    try {
      const msg = JSON.parse(record.body);
      const imageBytes = await getImage(msg.key);
      const result = await verify(imageBytes, msg.mimeType || "image/png", msg.application || null);
      await putBatchItemResult(msg.batchId, msg.key, result);
    } catch (err) {
      console.error("batch item failed:", record.messageId, err.message);
      failures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures: failures };
};
