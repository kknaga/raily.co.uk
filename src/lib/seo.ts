export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") || "https://raily.co.uk";

export function absoluteUrl(pathname: string): string {
  const safePath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${SITE_URL}${safePath}`;
}

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function buildRouteRedirectTarget(
  corridorSlug: string,
  opts?: { window?: string; date?: string },
): string {
  const base = `/crowding/${corridorSlug}`;
  const sp = new URLSearchParams();
  const win = opts?.window?.trim();
  const date = opts?.date?.trim();
  if (win || date) {
    sp.set("tab", "reliability");
    if (win) sp.set("window", win);
    if (date) sp.set("date", date);
    return `${base}?${sp.toString()}`;
  }
  return base;
}

export function formatStationSeoTitle(name: string, codeLabel: string): string {
  const stationLabel = /\bstation\b/i.test(name) ? name : `${name} Railway Station`;
  return `${stationLabel} (${codeLabel}) Crowding & Departures`;
}

export function buildSocialMetadata({
  title,
  description,
  url,
  type = "website",
}: {
  title: string;
  description: string;
  url: string;
  type?: "website" | "article";
}) {
  const fullTitle = title.includes("raily.co.uk") ? title : `${title} | raily.co.uk`;
  return {
    openGraph: {
      type,
      siteName: "raily.co.uk",
      locale: "en_GB",
      url,
      title: fullTitle,
      description,
      images: [
        {
          url: "/og-image.png",
          width: 1200,
          height: 630,
          alt: fullTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image" as const,
      title: fullTitle,
      description,
      images: ["/og-image.png"],
    },
  };
}
