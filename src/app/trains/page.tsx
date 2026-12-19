import type { Metadata } from "next";
import Link from "next/link";
import { TrainsExplorer } from "@/components/SectionExplorers";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getArchiveCoverage,
  getFleetReliabilityLeaderboard,
  getTrainSizeLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { getSiteCityById } from "@/lib/rail/cities";
import { getServerSiteCityId } from "@/lib/rail/city-cookie";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const TRAINS_TITLE = "Train Size, Seating Capacity & Rolling Stock Reliability";
const TRAINS_DESCRIPTION =
  "Biggest and smallest UK passenger trains by carriage count and seating capacity, plus rolling stock class reliability and defect telemetry from Network Rail Consist.";

export const metadata: Metadata = {
  title: TRAINS_TITLE,
  description: TRAINS_DESCRIPTION,
  alternates: { canonical: "/trains" },
  ...buildSocialMetadata({
    title: TRAINS_TITLE,
    description: TRAINS_DESCRIPTION,
    url: "/trains",
  }),
};

export default async function TrainsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);
  const cityId = await getServerSiteCityId();
  const activeCity = getSiteCityById(cityId);

  const [biggest, smallest, fleet, archiveCoverage] = await Promise.all([
    getTrainSizeLeaderboard(window, "biggest", 20, cityId),
    getTrainSizeLeaderboard(window, "smallest", 20, cityId),
    getFleetReliabilityLeaderboard(window, cityId),
    getArchiveCoverage(),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="space-y-1.5">
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            {activeCity
              ? `${activeCity.label} Rolling Stock & Formations`
              : "Rolling Stock & Formations"}
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Carriage counts, seating capacity, logged faults, and class reliability.
          </p>
        </div>
        <WindowTabs
          basePath="/trains"
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      {window === "24h" ? (
        <p className="rounded-[3px] border border-[var(--signal-amber)]/35 border-l-4 border-l-[var(--signal-amber)] bg-[var(--signal-amber-tint)] px-4 py-2.5 text-xs text-[var(--text-muted)]">
          24h snapshot uses small single-day samples; compare against{" "}
          <Link
            href="/trains?window=7d"
            className="font-semibold text-[var(--rail-blue)] hover:underline"
          >
            7d
          </Link>{" "}
          or{" "}
          <Link
            href="/trains?window=30d"
            className="font-semibold text-[var(--rail-blue)] hover:underline"
          >
            30d
          </Link>{" "}
          for fleet trends.
        </p>
      ) : null}

      <TrainsExplorer fleet={fleet} biggest={biggest} smallest={smallest} />
    </div>
  );
}
