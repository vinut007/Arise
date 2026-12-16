import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Disabled: with cacheComponents enabled, Next 16 returns HTTP 200 from
  // notFound() (known issues vercel/next.js#98518 and #99287), which makes
  // unknown college URLs look like soft-404s to search engines. Real 404
  // status codes matter more for SEO than partial prerendering here.
  cacheComponents: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Proxy /api/* to the Rust backend. Keeping the browser on ONE origin means
  // the HttpOnly session cookie is set and sent without CORS credentials
  // gymnastics — and never becomes readable from JavaScript.
  async rewrites() {
    const backend = process.env.API_ORIGIN ?? "http://127.0.0.1:3001";
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
  // Security headers for every document response (BUG-09). The API adds its
  // own set via axum middleware; these cover the HTML/JS shell.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          {
            key: "Content-Security-Policy",
            // Next serves inline bootstrap scripts/styles, so 'unsafe-inline'
            // (and 'unsafe-eval' for the dev server) is required. The policy
            // still blocks cross-origin script/form/frame injection.
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https: http:",
              "font-src 'self' data:",
              "connect-src 'self' ws: wss: http://127.0.0.1:* http://localhost:*",
              "frame-ancestors 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
