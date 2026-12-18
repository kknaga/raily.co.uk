import type { Metadata } from "next";
import { cookies } from "next/headers";
import { CommuterHomeDashboard } from "@/components/CommuterHomeDashboard";
import {
  getCorridorLiveCrowding,
  getStationLiveCrowding,
} from "@/lib/queries/crowding";
import {
  COMMUTE_COOKIE_NAME,
  parseHomeCommuteCookie,
  type HomeLineEntry,
} from "@/lib/saved-rail";
import { SITE_URL, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UK Train & Carriage Crowding | raily.co.uk",
  description:
    "Live UK train and per-carriage crowding, exact carriage fill percentages, and historical crowding by station and route.",
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const cookieStore = await cookies();
  const savedCookie = parseHomeCommuteCookie(
    cookieStore.get(COMMUTE_COOKIE_NAME)?.value,
  );

  let initialSeedEntry: HomeLineEntry | null = null;
  let initialPayload:
    | {
        kind: "corridor";
        data: NonNullable<Awaited<ReturnType<typeof getCorridorLiveCrowding>>>;
      }
    | {
        kind: "station";
        data: NonNullable<Awaited<ReturnType<typeof getStationLiveCrowding>>>;
      }
    | null = null;

  if (savedCookie?.kind === "corridor") {
    const data = await getCorridorLiveCrowding({
      fromQuery: savedCookie.fromCode,
      toQuery: savedCookie.toCode,
      limit: 8,
    });
    if (data) {
      initialPayload = { kind: "corridor", data };
      initialSeedEntry = {
        item: {
          kind: "journey",
          fromCode: data.from.code,
          fromName: data.from.name,
          toCode: data.to.code,
          toName: data.to.name,
          isDefault: true,
        },
        isPinned: false,
        isDefault: false,
        visits: 1,
      };
    }
  } else if (savedCookie?.kind === "station") {
    const data = await getStationLiveCrowding({
      stationQuery: savedCookie.code,
      limit: 8,
    });
    if (data) {
      initialPayload = { kind: "station", data };
      initialSeedEntry = {
        item: {
          kind: "station",
          code: data.station.code,
          name: data.station.name,
        },
        isPinned: false,
        isDefault: false,
        visits: 1,
      };
    }
  }

  const websiteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "raily.co.uk",
    url: SITE_URL,
    description:
      "Live UK train and per-carriage crowding, exact carriage fill percentages, and historical crowding by station and route.",
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_URL}/station/{search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };

  return (
    <div className="mx-auto max-w-4xl px-4 pb-12 pt-4 sm:px-6 sm:pt-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(websiteLd) }}
      />
      <CommuterHomeDashboard
        initialSeedEntry={initialSeedEntry}
        initialPayload={initialPayload}
      />
    </div>
  );
}
