import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native module used by the PNG renderer; keep it out of the bundle.
  serverExternalPackages: ["@resvg/resvg-js"],
  // Ship the TTF fonts with every server function: print files, proofs and
  // invoices are rendered in route handlers AND in server actions on pages.
  outputFileTracingIncludes: {
    "/**/*": ["./public/fonts/**/*"],
  },
  experimental: {
    // CSV and gallery uploads go through server actions (default limit is 1 MB)
    serverActions: { bodySizeLimit: "6mb" },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // HTTPS only (Vercel serves HTTPS; this tells browsers to never downgrade)
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
