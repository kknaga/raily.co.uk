import { Suspense } from "react";
import type { Metadata } from "next";
import { RandomRideBodySkeleton } from "@/components/PageSkeletons";
import { RandomRideClient } from "@/components/RandomRideClient";
import type { StationOption } from "@/components/StationCombobox";
import { getStationFrequencyLeaderboard } from "@/lib/queries/leaderboards";
import { getRandomRidePool } from "@/lib/queries/random-ride";
import { getSiteCityById } from "@/lib/rail/cities";
import { getServerSiteCityId } from "@/lib/rail/city-cookie";
import {
  DEFAULT_SPEED_ID,
  generateRailSeed,
  parseRandomRideParams,
} from "@/lib/rail/random-ride-engine";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const RANDOM_RIDE_TITLE = "Random Ride — UK Train Roulette";
const RANDOM_RIDE_DESCRIPTION =
  "Pick a spontaneous UK train ride across Great Britain or from any UK station—direct or multi-leg—with our live departure-board elimination randomiser.";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{
    mode?: string | string[];
    from?: string | string[];
    duration?: string | string[];
    sector?: string | string[];
    conn?: string | string[];
    live?: string | string[];
    seed?: string | string[];
    pick?: string | string[];
    speed?: string | string[];
  }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const hasParams = Object.values(params).some((v) =>
    Array.isArray(v) ? v.length > 0 : Boolean(v),
  );
  return {
    title: RANDOM_RIDE_TITLE,
    description: RANDOM_RIDE_DESCRIPTION,
    ...(hasParams ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical: "/random-ride" },
    ...buildSocialMetadata({
      title: RANDOM_RIDE_TITLE,
      description: RANDOM_RIDE_DESCRIPTION,
      url: "/random-ride",
    }),
  };
}

async function RandomRideLoader({
  parsed,
  cityId,
}: {
  parsed: ReturnType<typeof parseRandomRideParams>;
  cityId: string;
}) {
  const activeCity = getSiteCityById(cityId);
  const [initialPool, busiestStations] = await Promise.all([
    getRandomRidePool({
      mode: parsed.mode,
      fromQuery: parsed.from,
      duration: parsed.duration,
      sector: parsed.sector,
      liveOnly: parsed.liveOnly,
      connections: parsed.connections,
    }),
    getStationFrequencyLeaderboard("7d", "busiest", 8, cityId),
  ]);

  const cityStations: StationOption[] = activeCity?.primaryStations.length
    ? activeCity.primaryStations.slice(0, 8).map((st) => ({
        code: st.code,
        name: st.name,
        crs: st.code.length === 3 ? st.code : null,
      }))
    : [];

  const popularStations: StationOption[] =
    cityStations.length > 0
      ? cityStations
      : busiestStations.length > 0
        ? busiestStations.map((s) => ({
            code: s.crs ?? s.tiploc,
            name: s.stationName,
            crs: s.crs,
          }))
        : [
            { code: "PAD", name: "London Paddington", crs: "PAD" },
            { code: "EUS", name: "London Euston", crs: "EUS" },
            { code: "KGX", name: "London King's Cross", crs: "KGX" },
            { code: "MAN", name: "Manchester Piccadilly", crs: "MAN" },
            { code: "BHM", name: "Birmingham New Street", crs: "BHM" },
            { code: "EDB", name: "Edinburgh Waverley", crs: "EDB" },
            { code: "YRK", name: "York", crs: "YRK" },
            { code: "BRI", name: "Bristol Temple Meads", crs: "BRI" },
          ];

  const initialSeed = parsed.seed ?? generateRailSeed();

  return (
    <RandomRideClient
      initialPool={initialPool}
      initialMode={parsed.mode}
      initialDuration={parsed.duration}
      initialSector={parsed.sector}
      initialConnections={parsed.connections}
      initialLiveOnly={parsed.liveOnly}
      initialSeed={initialSeed}
      initialPick={parsed.pick ?? null}
      hasExplicitSeed={Boolean(parsed.seed)}
      initialSpeedId={parsed.speed ?? DEFAULT_SPEED_ID}
      popularStations={popularStations}
    />
  );
}

export default async function RandomRidePage({
  searchParams,
}: {
  searchParams: Promise<{
    mode?: string | string[];
    from?: string | string[];
    duration?: string | string[];
    sector?: string | string[];
    conn?: string | string[];
    live?: string | string[];
    seed?: string | string[];
    pick?: string | string[];
    speed?: string | string[];
  }>;
}) {
  const [rawParams, cityId] = await Promise.all([
    searchParams,
    getServerSiteCityId(),
  ]);
  const parsed = parseRandomRideParams(rawParams);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <div className="space-y-1.5 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          Random Ride
        </h1>
        <p className="max-w-2xl text-xs text-[var(--text-muted)]">
          Direct and multi-leg route randomiser across Great Britain National
          Rail stations.
        </p>
      </div>

      <Suspense fallback={<RandomRideBodySkeleton />}>
        <RandomRideLoader parsed={parsed} cityId={cityId} />
      </Suspense>
    </div>
  );
}
