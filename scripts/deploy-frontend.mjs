// Build the frontend against the deployed API and publish it to S3 + CloudFront.
// Reads stack outputs written by `cdk deploy --outputs-file` so the API URL,
// bucket, and distribution don't have to be hand-copied.
//
//   npm run deploy:infra   # writes infra/cdk-outputs.json
//   npm run deploy:frontend

import { execSync } from "node:child_process";
import fs from "node:fs";

const OUTPUTS = "infra/cdk-outputs.json";
if (!fs.existsSync(OUTPUTS)) {
  console.error(`Missing ${OUTPUTS}. Run \`npm run deploy:infra\` first.`);
  process.exit(1);
}

const out = JSON.parse(fs.readFileSync(OUTPUTS, "utf8")).TtbStack;
const apiUrl = String(out.ApiUrl).replace(/\/$/, "");
const bucket = out.FrontendBucket;
const distributionId = out.DistributionId;

console.log(`API   ${apiUrl}\nbucket ${bucket}\ncf     ${distributionId}\n`);

const run = (cmd, opts = {}) => execSync(cmd, { stdio: "inherit", ...opts });

run("npm run build", { cwd: "frontend", env: { ...process.env, NEXT_PUBLIC_API_URL: apiUrl } });
run(`aws s3 sync frontend/out/ s3://${bucket}/ --delete`);
run(`aws cloudfront create-invalidation --distribution-id ${distributionId} --paths "/*"`);

console.log(`\nDeployed: ${out.SiteUrl}`);
