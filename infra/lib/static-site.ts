import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as route53targets from "aws-cdk-lib/aws-route53-targets";
import * as acm from "aws-cdk-lib/aws-certificatemanager";

export interface StaticSiteDomain {
  siteDomain: string;
  hostedZone: route53.IHostedZone;
  certificate: acm.ICertificate;
}

export interface StaticSiteProps {
  bucketName: string;
  /**
   * Optional custom domain. When omitted, the site is served from the default
   * CloudFront domain — so the repo deploys standalone with no Route53 hosted
   * zone or ACM certificate required.
   */
  domain?: StaticSiteDomain;
}

/**
 * Content-Security-Policy for the static SPA. Deliberately tight:
 * - no plugins/objects, no framing, locked base-uri and form-action;
 * - scripts/styles are first-party (Next static export inlines a small bootstrap
 *   script and next/font injects a style tag, hence 'unsafe-inline' on those two);
 * - images allow data:/blob: for client-side label previews (canvas/object URLs);
 * - connect-src allows https: so the SPA can reach the API Gateway endpoint;
 * - worker-src allows blob: for the bundled pdf.js worker.
 */
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "worker-src 'self' blob:",
  "connect-src 'self' https:",
  "manifest-src 'self'",
].join("; ");

/**
 * Private S3 origin + CloudFront with Origin Access Control (OAC), a security-
 * headers response policy, and SPA routing. Hardened over the platform's original
 * public-website-bucket construct:
 *   - the bucket blocks ALL public access; only CloudFront (via OAC) can read it;
 *   - HSTS, CSP, X-Content-Type-Options, frame + referrer policies on every response;
 *   - a CloudFront viewer function maps directory paths to their static index.html
 *     (the REST origin has no website-style auto-index) while preserving /guest/{code}
 *     deep links, which share one client-rendered shell.
 * 403/404 from the origin fall back to index.html (200) for client-side routes.
 */
export class StaticSite extends Construct {
  public readonly bucket: s3.Bucket;
  public readonly distribution: cloudfront.Distribution;
  public readonly siteUrl: string;

  constructor(scope: Construct, id: string, props: StaticSiteProps) {
    super(scope, id);

    // Private bucket — no public access, no website endpoint. CloudFront reaches it
    // through OAC with a least-privilege bucket policy added automatically below.
    this.bucket = new s3.Bucket(this, "Bucket", {
      bucketName: props.bucketName,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // The REST (OAC) origin does not auto-serve index.html for "directory" URLs the
    // way an S3 website endpoint does. This viewer-request function restores that:
    // it appends index.html to trailing-slash / extensionless paths, and routes every
    // /guest/{code} deep link to the single guest shell (the code is read client-side).
    const routerFn = new cloudfront.Function(this, "Router", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(`
        function handler(event) {
          var request = event.request;
          var uri = request.uri;
          // Guest deep links all render from one shell; the code is parsed in the browser.
          if (uri.indexOf('/guest/') === 0 && uri.indexOf('.') === -1) {
            request.uri = '/guest/index.html';
            return request;
          }
          var lastSlash = uri.lastIndexOf('/');
          var lastDot = uri.lastIndexOf('.');
          var hasExtension = lastDot > lastSlash;
          if (uri.charAt(uri.length - 1) === '/') {
            request.uri = uri + 'index.html';
          } else if (!hasExtension) {
            request.uri = uri + '/index.html';
          }
          return request;
        }
      `),
    });

    const securityHeaders = new cloudfront.ResponseHeadersPolicy(this, "SecurityHeaders", {
      comment: "TTB static site security headers",
      securityHeadersBehavior: {
        strictTransportSecurity: {
          accessControlMaxAge: cdk.Duration.days(730),
          includeSubdomains: true,
          preload: false, // conservative on a shared parent domain (stjarre.com)
          override: true,
        },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        contentSecurityPolicy: { contentSecurityPolicy: CSP, override: true },
      },
    });

    this.distribution = new cloudfront.Distribution(this, "Distribution", {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(this.bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: securityHeaders,
        cachePolicy: new cloudfront.CachePolicy(this, "CachePolicy", {
          defaultTtl: cdk.Duration.seconds(0),
          minTtl: cdk.Duration.seconds(0),
          maxTtl: cdk.Duration.days(1),
          enableAcceptEncodingGzip: true,
          enableAcceptEncodingBrotli: true,
        }),
        functionAssociations: [
          { function: routerFn, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST },
        ],
      },
      defaultRootObject: "index.html",
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      errorResponses: [
        { httpStatus: 404, responseHttpStatus: 200, responsePagePath: "/index.html", ttl: cdk.Duration.seconds(0) },
        { httpStatus: 403, responseHttpStatus: 200, responsePagePath: "/index.html", ttl: cdk.Duration.seconds(0) },
      ],
      ...(props.domain
        ? { domainNames: [props.domain.siteDomain], certificate: props.domain.certificate }
        : {}),
    });

    if (props.domain) {
      new route53.ARecord(this, "AliasRecord", {
        zone: props.domain.hostedZone,
        recordName: props.domain.siteDomain,
        target: route53.RecordTarget.fromAlias(
          new route53targets.CloudFrontTarget(this.distribution)
        ),
      });
      this.siteUrl = `https://${props.domain.siteDomain}`;
    } else {
      this.siteUrl = `https://${this.distribution.distributionDomainName}`;
    }
  }
}
