import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export", // static export -> S3 + CloudFront, no SSR runtime
  images: { unoptimized: true },
  trailingSlash: true, // emit /batch/index.html etc. for clean S3 routing
};

export default nextConfig;
