import type { Metadata } from "next";
import { cookies } from "next/headers";
import { CommuterHomeDashboard } from "@/components/CommuterHomeDashboard";
import {
  computeBatchHash,
  getCorridorLiveOnlyTrips,
  resolveLiveTripsBatch,
  type CorridorLiveTripsResult,
  type LiveTripSnapshot,
} from "@/lib/queries/live-trips";
import { getServerSiteCityId } from "@/lib/rail/city-cookie";
import {
  COMMUTE_COOKIE_NAME,
  parseHomeCommuteCookie,
  parseTripsCookie,
  TRIPS_COOKIE_NAME,
  type SavedTripSpec,
} from "@/lib/saved-rail";
import { SITE_URL, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UK Train & Carriage Crowding | raily.co.uk",
  description:
    "Live UK train and per-carriage crowding for your exact daily trips, real-time train location, and historical carriage analytics.",
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const cookieStore = await cookies();
  const initialSpecs: SavedTripSpec[] = parseTripsCookie(
    cookieStore.get(TRIPS_COOKIE_NAME)?.value,
  );
  const commuteCookie = parseHomeCommuteCookie(
    cookieStore.get(COMMUTE_COOKIE_NAME)?.value,
  );

  const initialCorridorSpec =
    initialSpecs.length > 0
      ? {
          fromCode: initialSpecs[0].fromCode,
          toCode: initialSpecs[0].toCode,
        }
      : commuteCookie?.kind === "corridor"
        ? {
            fromCode: commuteCookie.fromCode,
            toCode: commuteCookie.toCode,
          }
        : null;

  const [initialTrips, initialCorridor, initialCityId]: [
    LiveTripSnapshot[],
    CorridorLiveTripsResult | null,
    string,
  ] = await Promise.all([
    initialSpecs.length > 0
      ? resolveLiveTripsBatch(initialSpecs)
      : Promise.resolve([]),
    initialCorridorSpec
      ? getCorridorLiveOnlyTrips({
          fromQuery: initialCorridorSpec.fromCode,
          toQuery: initialCorridorSpec.toCode,
          limit: 6,
        })
      : Promise.resolve(null),
    getServerSiteCityId(),
  ]);
  const initialHash = computeBatchHash(initialTrips);

  const websiteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "raily.co.uk",
    url: SITE_URL,
    description:
      "Live UK train and per-carriage crowding for your exact daily trips, real-time train location, and historical carriage analytics.",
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
        initialSpecs={initialSpecs}
        initialTrips={initialTrips}
        initialHash={initialHash}
        initialCorridor={initialCorridor}
        initialCityId={initialCityId}
      />
    </div>
  );
}
