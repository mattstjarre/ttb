import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as path from "path";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import * as apigateway from "aws-cdk-lib/aws-apigateway";
import * as iam from "aws-cdk-lib/aws-iam";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import { StaticSite, StaticSiteDomain } from "./static-site";

/**
 * TTB Label Verification — self-contained, parameterized stack.
 *
 * Everything is driven by CDK context so the same code deploys two ways:
 *
 *   1. On the stjarre platform account (custom domain + shared auth):
 *      cdk deploy \
 *        -c domainName=stjarre.com -c subdomain=ttb \
 *        -c certificateArn=arn:aws:acm:us-east-1:<acct>:certificate/<id> \
 *        -c mainTableName=dashboard-main
 *      => served at https://ttb.stjarre.com, auth + guest token caps via the
 *         shared MAIN_TABLE (AUTH_MODE=platform).
 *
 *   2. Standalone (e.g. a fresh evaluator account), zero context:
 *      cdk deploy
 *      => served at the default CloudFront domain, no login (AUTH_MODE=open).
 */
export class TtbStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ---- Parameterization (all optional) ----
    const domainName = this.node.tryGetContext("domainName") as string | undefined; // "stjarre.com"
    const subdomain = (this.node.tryGetContext("subdomain") as string) || "ttb";
    const certificateArn = this.node.tryGetContext("certificateArn") as string | undefined;
    // Shared platform tables backing auth. `mainTableName` (user profiles, tools,
    // guest codes) present => AUTH_MODE=platform; absent => open. `sessionsTableName`
    // (bearer-token sessions) is required for platform login/redemption.
    const mainTableName = this.node.tryGetContext("mainTableName") as string | undefined;
    const sessionsTableName = this.node.tryGetContext("sessionsTableName") as string | undefined;

    const useDomain = Boolean(domainName && certificateArn);
    const siteDomain = useDomain ? `${subdomain}.${domainName}` : undefined;
    const authMode = mainTableName ? "platform" : "open";

    // CORS / allowed origins: the deployed site (if domained) + local dev.
    const allowedOrigins = [
      ...(siteDomain ? [`https://${siteDomain}`] : []),
      "http://localhost:3000",
    ];

    // ---- Data: ttb's OWN results / batch-job table (self-contained) ----
    // Short-lived rows (ttl) — nothing sensitive retained. See docs/production-considerations.md.
    const resultsTable = new dynamodb.Table(this, "ResultsTable", {
      tableName: "ttb-results",
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      timeToLiveAttribute: "ttl",
    });

    // ---- Uploads bucket: short-lived label images, auto-expired after 7 days ----
    const uploadsBucket = new s3.Bucket(this, "UploadsBucket", {
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      lifecycleRules: [{ expiration: cdk.Duration.days(7) }],
      cors: [
        {
          allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET],
          allowedOrigins: allowedOrigins.length ? allowedOrigins : ["*"],
          allowedHeaders: ["*"],
          maxAge: 3000,
        },
      ],
    });

    // ---- Batch queue (+ DLQ) for async fan-out ----
    const batchDlq = new sqs.Queue(this, "BatchDLQ", {
      retentionPeriod: cdk.Duration.days(14),
    });
    const batchQueue = new sqs.Queue(this, "BatchQueue", {
      visibilityTimeout: cdk.Duration.seconds(150),
      deadLetterQueue: { queue: batchDlq, maxReceiveCount: 3 },
    });

    // ---- Bedrock model scope: Nova Lite (extract) + Nova Micro (judge) + Haiku (escalate) ----
    const region = this.region;
    const bedrockModelArns = [
      // Cross-region inference profiles (what we actually invoke)
      `arn:aws:bedrock:${region}:${this.account}:inference-profile/us.amazon.nova-lite-v1:0`,
      `arn:aws:bedrock:${region}:${this.account}:inference-profile/us.amazon.nova-micro-v1:0`,
      `arn:aws:bedrock:${region}:${this.account}:inference-profile/us.anthropic.claude-haiku-4-5-20251001-v1:0`,
      // Underlying foundation models in each region a us.* profile may route to
      ...["us-east-1", "us-east-2", "us-west-2"].flatMap((r) => [
        `arn:aws:bedrock:${r}::foundation-model/amazon.nova-lite-v1:0`,
        `arn:aws:bedrock:${r}::foundation-model/amazon.nova-micro-v1:0`,
        `arn:aws:bedrock:${r}::foundation-model/anthropic.claude-haiku-4-5-20251001-v1:0`,
      ]),
    ];
    const bedrockPolicy = new iam.PolicyStatement({
      actions: ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
      resources: bedrockModelArns,
    });

    // ---- Lambda code asset (shared by the sync API + the batch worker) ----
    const verifyAsset = lambda.Code.fromAsset(path.join(__dirname, "../../backend/verify"));
    const commonEnv: Record<string, string> = {
      RESULTS_TABLE: resultsTable.tableName,
      UPLOADS_BUCKET: uploadsBucket.bucketName,
      BATCH_QUEUE_URL: batchQueue.queueUrl,
      EXTRACT_MODEL: "us.amazon.nova-lite-v1:0",
      JUDGE_MODEL: "us.amazon.nova-micro-v1:0",
      ESCALATION_MODEL: "us.anthropic.claude-haiku-4-5-20251001-v1:0",
      AUTH_MODE: authMode,
      ALLOWED_ORIGINS: allowedOrigins.join(","),
      ...(mainTableName ? { MAIN_TABLE: mainTableName } : {}),
      ...(sessionsTableName ? { SESSIONS_TABLE: sessionsTableName } : {}),
      // Non-guest users are authorized if they hold a tool whose URL host matches.
      ...(siteDomain ? { TTB_TOOL_HOST: siteDomain } : {}),
    };

    // Sync path — single label, must return in ~5s.
    const apiLambda = new lambda.Function(this, "VerifyApiLambda", {
      runtime: lambda.Runtime.NODEJS_24_X,
      handler: "index.handler",
      code: verifyAsset,
      environment: commonEnv,
      timeout: cdk.Duration.seconds(30),
      memorySize: 1024,
    });

    // Async path — one SQS message per label, concurrency-capped so a 300-label
    // batch can't blow past the Bedrock account rate quota.
    const batchWorker = new lambda.Function(this, "BatchWorkerLambda", {
      runtime: lambda.Runtime.NODEJS_24_X,
      handler: "worker.handler",
      code: verifyAsset,
      environment: commonEnv,
      timeout: cdk.Duration.seconds(120),
      memorySize: 1024,
      reservedConcurrentExecutions: 5,
    });
    batchWorker.addEventSource(new SqsEventSource(batchQueue, { batchSize: 1 }));

    // ---- Permissions ----
    for (const fn of [apiLambda, batchWorker]) {
      fn.addToRolePolicy(bedrockPolicy);
      resultsTable.grantReadWriteData(fn);
      uploadsBucket.grantReadWrite(fn);
      batchQueue.grantSendMessages(fn);
    }
    // Shared platform tables (auth sessions + guest token caps) — only when provided.
    if (mainTableName) {
      const mainTable = dynamodb.Table.fromTableName(this, "MainTable", mainTableName);
      mainTable.grantReadWriteData(apiLambda);
      mainTable.grantReadWriteData(batchWorker);
    }
    if (sessionsTableName) {
      const sessionsTable = dynamodb.Table.fromTableName(this, "SessionsTable", sessionsTableName);
      sessionsTable.grantReadWriteData(apiLambda);
      sessionsTable.grantReadWriteData(batchWorker);
    }

    // ---- API Gateway ----
    const api = new apigateway.RestApi(this, "TtbApi", {
      restApiName: "TTB Label Verification API",
      defaultCorsPreflightOptions: {
        allowOrigins: allowedOrigins.length ? allowedOrigins : apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: ["Content-Type", "Authorization"],
      },
      binaryMediaTypes: ["application/pdf", "image/*"],
      deployOptions: { stageName: "prod" },
    });
    // Force a fresh deployment each synth so method changes always take effect.
    api.latestDeployment?.addToLogicalId(new Date().toISOString());

    const integ = new apigateway.LambdaIntegration(apiLambda);
    api.root.addResource("config").addMethod("GET", integ); // client bootstrap (authMode, etc.)
    api.root.addResource("me").addMethod("GET", integ); // access gate: who am I / authorized?
    api.root.addResource("auth").addResource("redeem-guest").addMethod("POST", integ); // guest code -> session
    api.root.addResource("verify").addMethod("POST", integ); // single label, synchronous
    const batch = api.root.addResource("batch");
    batch.addMethod("POST", integ); // create a batch -> presigned upload URLs
    const batchId = batch.addResource("{id}");
    batchId.addMethod("GET", integ); // poll batch progress + results
    batchId.addResource("enqueue").addMethod("POST", integ); // signal uploads done -> fan out to SQS

    // ---- Frontend hosting (S3 + CloudFront, optional custom domain) ----
    let domain: StaticSiteDomain | undefined;
    if (useDomain) {
      const hostedZone = route53.HostedZone.fromLookup(this, "HostedZone", {
        domainName: domainName!,
      });
      const certificate = acm.Certificate.fromCertificateArn(
        this,
        "Certificate",
        certificateArn!
      );
      domain = { siteDomain: siteDomain!, hostedZone, certificate };
    }
    const site = new StaticSite(this, "Site", {
      bucketName: `ttb-label-verification-${this.account}`,
      domain,
    });

    // ---- Outputs ----
    new cdk.CfnOutput(this, "SiteUrl", { value: site.siteUrl });
    new cdk.CfnOutput(this, "ApiUrl", { value: api.url });
    new cdk.CfnOutput(this, "FrontendBucket", { value: site.bucket.bucketName });
    new cdk.CfnOutput(this, "DistributionId", { value: site.distribution.distributionId });
    new cdk.CfnOutput(this, "AuthMode", { value: authMode });
  }
}
