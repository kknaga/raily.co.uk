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

  const [biggest, smallest, fleet, archiveCoverage] = await Promise.all([
    getTrainSizeLeaderboard(window, "biggest", 20),
    getTrainSizeLeaderboard(window, "smallest", 20),
    getFleetReliabilityLeaderboard(window),
    getArchiveCoverage(),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            Train Size, Rolling Stock &amp; Fleet Reliability
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Carriage counts, seating capacity, train length, logged faults, and
            punctuality across UK passenger rolling stock classes.
          </p>
        </div>
        <WindowTabs
          basePath="/trains"
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      {window === "24h" ? (
        <div className="rounded-[3px] border border-[var(--signal-amber)]/35 border-l-4 border-l-[var(--signal-amber)] bg-[var(--signal-amber-tint)] px-4 py-3 text-xs leading-relaxed text-[var(--text-muted)]">
          <strong className="text-[var(--text-primary)]">
            Today live snapshot:
          </strong>{" "}
          Performance figures reflect today&apos;s concluded services so far from
          raw Darwin and Consist feeds. Single-day class rates can swing sharply
          on small sample sizes compared with audited quarterly{" "}
          <Link
            href="/about"
            className="underline underline-offset-2 hover:text-[var(--text-primary)]"
          >
            ORR figures
          </Link>
          —compare against{" "}
          <Link
            href="/trains?window=7d"
            className="font-semibold text-[var(--rail-blue)] hover:underline"
          >
            7 days
          </Link>{" "}
          or{" "}
          <Link
            href="/trains?window=30d"
            className="font-semibold text-[var(--rail-blue)] hover:underline"
          >
            30 days
          </Link>{" "}
          for steadier fleet trends.
        </div>
      ) : null}

      <TrainsExplorer fleet={fleet} biggest={biggest} smallest={smallest} />
    </div>
  );
}
