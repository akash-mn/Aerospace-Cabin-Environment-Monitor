import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/**": ["./db/001_telemetry.sql"],
  },
  serverExternalPackages: ["ioredis", "ws", "pg"],
};

export default nextConfig;
