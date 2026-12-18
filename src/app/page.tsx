import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { AdSlot } from "@/components/AdSlot";
import { CommuterHomeDashboard } from "@/components/CommuterHomeDashboard";
import type { StationOption } from "@/components/StationCombobox";
import {
  getCorridorLiveCrowding,
  SHOWCASE_CORRIDORS,
} from "@/lib/queries/crowding";
import { getStationFrequencyLeaderboard } from "@/lib/queries/leaderboards";
import { COMMUTE_COOKIE_NAME, parseCommuteCookie } from "@/lib/saved-rail";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UK Train & Carriage Crowding | Live & Historical | raily.co.uk",
  description:
    "Check live per-carriage train crowding, exact coach fill percentages, and historical crowding by time of day, day of week, and month for your UK commute.",
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const cookieStore = await cookies();
  const savedCookie = parseCommuteCookie(
    cookieStore.get(COMMUTE_COOKIE_NAME)?.value,
  );

  const activeFrom = savedCookie?.fromCode ?? SHOWCASE_CORRIDORS[0].fromCode;
  const activeTo = savedCookie?.toCode ?? SHOWCASE_CORRIDORS[0].toCode;

  const [initialDefaultData, busiestStations] = await Promise.all([
    getCorridorLiveCrowding({
      fromQuery: activeFrom,
      toQuery: activeTo,
      limit: 6,
    }),
    getStationFrequencyLeaderboard("7d", "busiest", 6),
  ]);

  const popularStations: StationOption[] =
    busiestStations.length > 0
      ? busiestStations.slice(0, 6).map((s) => ({
          code: s.crs ?? s.tiploc,
          name: s.stationName,
          crs: s.crs,
        }))
      : [
          { code: "STL", name: "Southall", crs: "STL" },
          { code: "LST", name: "London Liverpool Street", crs: "LST" },
          { code: "PAD", name: "London Paddington", crs: "PAD" },
          { code: "LBG", name: "London Bridge", crs: "LBG" },
          { code: "CHX", name: "London Charing Cross", crs: "CHX" },
          { code: "ECR", name: "East Croydon", crs: "ECR" },
        ];

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-6 sm:px-6 sm:py-10">
      <section className="space-y-2">
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
          Live Train &amp; Carriage Crowding
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Pin your daily commute to check exact carriage fill levels in seconds.
        </p>
      </section>

      <CommuterHomeDashboard
        initialDefaultData={initialDefaultData}
        initialHasCookieLine={Boolean(savedCookie)}
        showcaseCorridors={SHOWCASE_CORRIDORS}
        popularStations={popularStations}
      />

      <AdSlot id="home-mid" placement="mid" />

      {/* Light below-the-fold SEO & Coverage Summary */}
      <section
        aria-label="UK crowding data coverage"
        className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-xs leading-relaxed text-[var(--text-muted)]"
      >
        <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
          How UK Train &amp; Carriage Crowding Works
        </h2>
        <p>
          raily.co.uk streams live National Rail Darwin Push Port telemetry,
          Network Rail consist formations, and TfL station crowding data.
          On-train load-weigh and passenger-count sensors report exact
          carriage-by-carriage percentages for operators including the Elizabeth
          line and Southeastern, train-wide percentages for Southern, Thameslink,
          Great Northern, Gatwick Express, London Overground, and Chiltern
          Railways, and live formation capacity across Great Britain.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1 font-medium text-[var(--rail-blue)]">
          <Link href="/crowding" className="hover:underline">
            UK Crowding Hub →
          </Link>
          <Link href="/stations" className="hover:underline">
            Stations →
          </Link>
          <Link href="/delay-repay" className="hover:underline">
            Delay Repay →
          </Link>
          <Link href="/reliability" className="hover:underline">
            Operator Reliability →
          </Link>
        </div>
      </section>
    </div>
  );
}
