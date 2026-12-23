import type { NextConfig } from "next";
import { SITE_URL } from "./src/lib/site";

const nextConfig: NextConfig = {
  // Every screen is live chain data; nothing here benefits from prerender caching.
  cacheComponents: false,
  reactStrictMode: true,
  poweredByHeader: false,
  async redirects() {
    // One address for people and search engines. The API still answers on the old one.
    const toMain = ["www.earlyout.app", "earlyout.vercel.app"].map((value) => ({
      source: "/:path((?!api/).*)",
      has: [{ type: "host" as const, value }],
      destination: `${SITE_URL}/:path`,
      permanent: true,
    }));
    return [
      ...toMain,
      { source: "/how-it-works", destination: "/holders", permanent: true },
      { source: "/distributors", destination: "/platforms", permanent: true },
      { source: "/developers", destination: "/docs", permanent: true },
      { source: "/about", destination: "/company", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
        ],
      },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
