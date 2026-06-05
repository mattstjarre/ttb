import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export", // static export -> S3 + CloudFront, no SSR runtime
  images: { unoptimized: true },
  trailingSlash: true, // emit /batch/index.html etc. for clean S3 routing
  // This app is the workspace root; pin it so Next doesn't warn about the sibling
  // root lockfile (which exists for the eval/QA tooling, not the frontend).
  turbopack: { root: __dirname },
};

export default nextConfig;
