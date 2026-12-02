import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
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
      { source: "/", headers: shortCache },
      { source: "/crowding", headers: shortCache },
      { source: "/journey", headers: shortCache },
      { source: "/delays", headers: pageCache },
      { source: "/cancellations", headers: pageCache },
      { source: "/punctuality", headers: pageCache },
      { source: "/delay-repay", headers: pageCache },
      { source: "/operators", headers: pageCache },
      { source: "/operator/:path*", headers: pageCache },
      { source: "/journeys", headers: pageCache },
      { source: "/trains", headers: pageCache },
      { source: "/train-class/:path*", headers: pageCache },
      { source: "/train/:path*", headers: pageCache },
      { source: "/stations", headers: pageCache },
      { source: "/station/:path*", headers: pageCache },
      { source: "/route/:path*", headers: pageCache },
      { source: "/random-ride", headers: pageCache },
      { source: "/sitemap.xml", headers: pageCache },
      { source: "/about", headers: staticCache },
      { source: "/privacy", headers: staticCache },
      { source: "/api/random-ride", headers: apiCache },
      { source: "/api/search", headers: apiCache },
      { source: "/api/stations", headers: apiCache },
    ];
  },
};

export default nextConfig;
