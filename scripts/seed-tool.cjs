// One-time: register the "Label Verification" tool in the stjarre dashboard so
// non-guest users can be granted access to ttb.stjarre.com. Authorization keys
// off the tool's URL host (see backend/verify/shared/auth.js -> userHasToolAccess).
// Idempotent (fixed id). Guests don't need this — their access is the guest link.
//
//   node scripts/seed-tool.cjs
//
// Uses the AWS SDK bundled with the verify Lambda; resolves it via module.paths.

const path = require("path");
module.paths.push(path.join(__dirname, "..", "backend", "verify", "node_modules"));

const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, PutCommand } = require("@aws-sdk/lib-dynamodb");

const TABLE = process.env.MAIN_TABLE || "dashboard-main";
const SITE = process.env.TTB_SITE_URL || "https://ttb.stjarre.com";
const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || "us-east-1" }));

const id = "ttb-label-verification";

(async () => {
  await doc.send(
    new PutCommand({
      TableName: TABLE,
      Item: {
        PK: "TOOLS",
        SK: `TOOL#${id}`,
        id,
        name: "Label Verification",
        description: "Verify alcohol beverage labels against application data and TTB labeling requirements.",
        icon: "default",
        url: SITE,
        requiredRoles: [],
        createdAt: Date.now(),
      },
    })
  );
  console.log(`Seeded tool "${id}" -> ${SITE} in ${TABLE}`);
})().catch((e) => {
  console.error("seed failed:", e.message);
  process.exit(1);
});
