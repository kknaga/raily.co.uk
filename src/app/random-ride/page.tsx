import type { Metadata } from "next";
import { Dices } from "lucide-react";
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

export const metadata: Metadata = {
  title: RANDOM_RIDE_TITLE,
  description: RANDOM_RIDE_DESCRIPTION,
  alternates: { canonical: "/random-ride" },
  ...buildSocialMetadata({
    title: RANDOM_RIDE_TITLE,
    description: RANDOM_RIDE_DESCRIPTION,
    url: "/random-ride",
  }),
};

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
      <div className="space-y-2.5 sm:space-y-3">
        <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-muted)]">
          <Dices
            className="h-3.5 w-3.5 text-[#003875] dark:text-[#60A5FA]"
            aria-hidden="true"
          />
          <span>UK Rail Roulette</span>
        </div>

        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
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
