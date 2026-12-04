import type { NextConfig } from "next";

// Go は Vercel の Go Runtime(api/*.go)でビルドされる。
// experimental.goRoutes はビルド環境に Go が無く失敗するため使わない。docs/adr/0002 参照
const nextConfig: NextConfig = {};

export default nextConfig;
