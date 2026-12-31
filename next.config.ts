import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheMaxMemorySize: 20 * 1024 * 1024,
  typedRoutes: process.env.RAILY_TYPED_ROUTES === "1",
  reactCompiler: true,
  images: {
    unoptimized: true,
  },
  experimental: {
    turbopackRustReactCompiler: true,
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
  typescript: {
    // Only skipped when scripts/run-build.mjs has already passed native TypeScript 7 (`tsc --noEmit`).
    ignoreBuildErrors: process.env.RAILY_SKIP_NEXT_TYPECHECK === "1",
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [
          {
            type: "host",
            value: "www.raily.co.uk",
          },
        ],
        destination: "https://raily.co.uk/:path*",
        permanent: true,
      },
    ];
  },
  async headers() {
    const shortCache = [
      {
        key: "Cache-Control",
        value: "public, s-maxage=60, stale-while-revalidate=300",
      },
    ];
    const pageCache = [
      {
        key: "Cache-Control",
        value: "public, s-maxage=180, stale-while-revalidate=600",
      },
    ];
    const staticCache = [
      {
        key: "Cache-Control",
        value: "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    ];
    const apiCache = [
      {
        key: "Cache-Control",
        value: "public, s-maxage=120, stale-while-revalidate=300",
      },
    ];

    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
        ],
      },
      {
        source: "/api/health",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate, max-age=0",
          },
        ],
      },
      {
        source: "/api/live/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate, no-transform",
          },
          {
            key: "X-Accel-Buffering",
            value: "no",
          },
        ],
      },
      { source: "/crowding", headers: shortCache },
      { source: "/crowding/:path*", headers: shortCache },
      { source: "/crowding/:slug/history", headers: staticCache },
      { source: "/stats", headers: pageCache },
      { source: "/station/:path*", headers: shortCache },
      { source: "/journey", headers: shortCache },
      { source: "/reliability", headers: pageCache },
      { source: "/delay-repay", headers: pageCache },
      { source: "/operator/:path*", headers: pageCache },
      { source: "/trains", headers: pageCache },
      { source: "/train-class/:path*", headers: pageCache },
      { source: "/train/:path*", headers: pageCache },
      { source: "/route/:path*", headers: pageCache },
      { source: "/random-ride", headers: pageCache },
      { source: "/sitemap.xml", headers: pageCache },
      { source: "/about", headers: staticCache },
      { source: "/contact", headers: staticCache },
      { source: "/terms", headers: staticCache },
      { source: "/privacy", headers: staticCache },
      { source: "/guides", headers: staticCache },
      { source: "/guides/:path*", headers: staticCache },
      { source: "/api/random-ride", headers: apiCache },
      { source: "/api/corridor-reliability", headers: shortCache },
      { source: "/api/stations", headers: apiCache },
      { source: "/api/commute/station-crowding", headers: apiCache },
      { source: "/api/station-board", headers: shortCache },
    ];
  },
};

export default nextConfig;
