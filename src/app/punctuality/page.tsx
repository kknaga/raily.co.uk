import type { Metadata } from "next";
import { PunctualityExplorer } from "@/components/SectionExplorers";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getArchiveCoverage,
  getOperatorLeaderboard,
  getRouteLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const PUNCTUALITY_TITLE = "Most Punctual UK Rail Routes & Operators";
const PUNCTUALITY_DESCRIPTION =
  "Best-performing UK railway routes and train operators ranked by the Public Performance Measure (within 5 minutes regional/commuter, within 10 minutes long-distance) and within 3 minutes.";

export const metadata: Metadata = {
  title: PUNCTUALITY_TITLE,
  description: PUNCTUALITY_DESCRIPTION,
  alternates: { canonical: "/punctuality" },
  ...buildSocialMetadata({
    title: PUNCTUALITY_TITLE,
    description: PUNCTUALITY_DESCRIPTION,
    url: "/punctuality",
  }),
};

export default async function PunctualityPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [operators, routes, archiveCoverage] = await Promise.all([
    getOperatorLeaderboard(window, "punctual"),
    getRouteLeaderboard(window, "punctual", 50),
    getArchiveCoverage(),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            Most Punctual Routes &amp; Operators
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Ranked by the Public Performance Measure (under 5 minutes for
            regional and London &amp; South East operators, under 10 minutes for
            long-distance operators, with cancellations counted as failures) and
            arrivals within 3 minutes.
          </p>
        </div>
        <WindowTabs
          basePath="/punctuality"
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      <PunctualityExplorer operators={operators} routes={routes} />
    </div>
  );
}
