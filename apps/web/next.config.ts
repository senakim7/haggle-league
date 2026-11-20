import path from "node:path";
import type { NextConfig } from "next";

const apiUrl = process.env.API_URL ?? "http://localhost:8787";

const config: NextConfig = {
  // 워크스페이스 패키지는 빌드 없이 TS 소스를 내보내므로 Next가 직접 변환한다.
  transpilePackages: ["@haggle/schema"],
  turbopack: { root: path.join(import.meta.dirname, "../..") },
  // API를 같은 출처(/api)로 프록시한다. 웹과 API 도메인이 달라도 쿠키가 1st-party로 남는다.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/api/:path*` }];
  },
  // 압축하면 SSE가 버퍼에 쌓여 한꺼번에 도착한다.
  compress: false,
};

export default config;
