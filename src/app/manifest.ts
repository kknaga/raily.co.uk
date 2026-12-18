import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "raily.co.uk | UK Train & Carriage Crowding",
    short_name: "raily",
    description:
      "Live UK train and per-carriage crowding, exact carriage fill percentages, historical busyness, and departures.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#111418",
    theme_color: "#111418",
    categories: ["travel", "utilities"],
    icons: [
      {
        src: "/icons/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-maskable-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
