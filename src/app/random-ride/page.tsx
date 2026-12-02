import type { Metadata } from "next";
import { RailTrackGlyph } from "@/components/RailMotif";
import { RandomRideClient } from "@/components/RandomRideClient";
import type { StationOption } from "@/components/StationCombobox";
import { getStationFrequencyLeaderboard } from "@/lib/queries/leaderboards";
import { getRandomRidePool } from "@/lib/queries/random-ride";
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
    speed?: string | string[];
  }>;
}) {
  const rawParams = await searchParams;
  const parsed = parseRandomRideParams(rawParams);

  const [initialPool, busiestStations] = await Promise.all([
    getRandomRidePool({
      mode: parsed.mode,
      fromQuery: parsed.from,
      duration: parsed.duration,
      sector: parsed.sector,
      liveOnly: parsed.liveOnly,
      connections: parsed.connections,
    }),
    getStationFrequencyLeaderboard("7d", "busiest", 8),
  ]);

  const popularStations: StationOption[] =
    busiestStations.length > 0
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
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:space-y-8 sm:px-6 sm:py-12">
      <div className="space-y-2.5 border-b border-[var(--border-subtle)] pb-6 sm:space-y-3">
        <div className="flex items-center gap-2">
          <RailTrackGlyph className="h-2.5 w-6 text-[var(--rail-blue)]" />
          <span className="editorial-kicker">UK Rail Roulette</span>
        </div>

        <h1 className="font-serif text-3xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
          Random Ride
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--text-muted)] sm:text-base">
          Feeling spontaneous? Spin up a completely random UK train journey, or
          start from any National Rail station—combining direct services and
          multi-line connections across Great Britain.
        </p>
      </div>

      <RandomRideClient
        initialPool={initialPool}
        initialMode={parsed.mode}
        initialDuration={parsed.duration}
        initialSector={parsed.sector}
        initialConnections={parsed.connections}
        initialLiveOnly={parsed.liveOnly}
        initialSeed={initialSeed}
        initialSpeedId={parsed.speed ?? DEFAULT_SPEED_ID}
        popularStations={popularStations}
      />
    </div>
  );
}
