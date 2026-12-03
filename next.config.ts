import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Go Route Handlers (route.go)。experimental。docs/adr/0002 参照
    goRoutes: true,
  },
};

export default nextConfig;
