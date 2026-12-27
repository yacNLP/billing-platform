import type { NextConfig } from "next";

// Serves the API on the address of the dashboard, as /api. Browsers refuse the
// session cookie of an API that is on another site.
const apiProxyUrl = process.env.API_PROXY_URL?.replace(/\/+$/, "");

const nextConfig: NextConfig = {
  rewrites: async () =>
    apiProxyUrl
      ? [{ source: "/api/:path*", destination: `${apiProxyUrl}/:path*` }]
      : [],
  poweredByHeader: false,
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    },
  ],
};

export default nextConfig;
