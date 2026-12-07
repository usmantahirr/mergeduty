import type { NextConfig } from "next";

// Static export: FastAPI serves web/out in production, so the browser talks to one origin.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: false,
  images: { unoptimized: true },
  devIndicators: false,
};

export default nextConfig;
