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
 * S3 (website) + CloudFront, optionally fronted by a Route53 alias on a custom
 * domain. Static-export SPA hosting: 404/403 fall back to index.html for
 * client-side routing. Adapted from the stjarre platform's StaticSite construct,
 * with the custom domain made optional for standalone deploys.
 */
export class StaticSite extends Construct {
  public readonly bucket: s3.Bucket;
  public readonly distribution: cloudfront.Distribution;
  public readonly siteUrl: string;

  constructor(scope: Construct, id: string, props: StaticSiteProps) {
    super(scope, id);
    const stack = cdk.Stack.of(this);

    this.bucket = new s3.Bucket(this, "Bucket", {
      bucketName: props.bucketName,
      publicReadAccess: true,
      blockPublicAccess: new s3.BlockPublicAccess({
        blockPublicAcls: false,
        ignorePublicAcls: false,
        blockPublicPolicy: false,
        restrictPublicBuckets: false,
      }),
      websiteIndexDocument: "index.html",
      websiteErrorDocument: "index.html",
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    this.distribution = new cloudfront.Distribution(this, "Distribution", {
      defaultBehavior: {
        origin: new origins.HttpOrigin(
          `${this.bucket.bucketName}.s3-website-${stack.region}.amazonaws.com`,
          { protocolPolicy: cloudfront.OriginProtocolPolicy.HTTP_ONLY }
        ),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: new cloudfront.CachePolicy(this, "CachePolicy", {
          defaultTtl: cdk.Duration.seconds(0),
          minTtl: cdk.Duration.seconds(0),
          maxTtl: cdk.Duration.days(1),
          enableAcceptEncodingGzip: true,
          enableAcceptEncodingBrotli: true,
        }),
      },
      defaultRootObject: "index.html",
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
