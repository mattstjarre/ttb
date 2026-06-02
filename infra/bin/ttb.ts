#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { TtbStack } from "../lib/ttb-stack";

const app = new cdk.App();

new TtbStack(app, "TtbStack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    // CloudFront custom domains require us-east-1 ACM certs; keep the stack there.
    region: process.env.CDK_DEFAULT_REGION || "us-east-1",
  },
});
