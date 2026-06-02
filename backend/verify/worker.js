"use strict";

// TTB Label Verification — batch worker (SQS event source).
//
// STUB: one message per label. The real worker (step 3) will pull the image
// from S3, run the same verify() pipeline as the sync path, and write the
// per-label result to the results table. For now it just acknowledges messages.

exports.handler = async (event) => {
  for (const record of event.Records || []) {
    console.log("batch label message received:", record.messageId, record.body);
  }
  return { batchItemFailures: [] };
};
