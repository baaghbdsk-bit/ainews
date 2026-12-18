import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async redirects() {
    return [
      {
        source: '/home',
        destination: '/latest',
        permanent: true,
      },
    ];
  },
  async headers() {
    // Public, anonymous content only: the browser revalidates (max-age=0) while
    // the CDN may serve cached HTML/RSC for 10 minutes. Listed explicitly so
    // cron APIs and editor routes can never match by accident.
    const cacheHeaders = [
      {
        key: "Cache-Control",
        value: "public, max-age=0, s-maxage=600, stale-while-revalidate=300",
      },
    ];
    const publicPages = [
      "/",
      "/home",
      "/latest",
      "/trending",
      "/saved",
      "/benchmarks",
      "/benchmarks/:slug*",
      "/about",
      "/connect",
      "/topic/:slug*",
      "/sitemap.xml",
      "/robots.txt",
    ];
    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];
    return [
      { source: "/(.*)", headers: securityHeaders },
      ...publicPages.map((source) => ({ source, headers: cacheHeaders })),
    ];
  },
};

export default nextConfig;
