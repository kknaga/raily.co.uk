import type { Metadata } from "next";
import { JourneyFinderForm } from "@/components/HomeFinderHero";
import { DelayRepayExplorer } from "@/components/SectionExplorers";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getArchiveCoverage,
  getOperatorLeaderboard,
  getRouteLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const DELAY_REPAY_TITLE = "Most Claimable Delay Repay Routes in the UK";
const DELAY_REPAY_DESCRIPTION =
  "UK rail routes generating the most Delay Repay 15+, 30+, and 60+ minute compensation claims based on each operator's official threshold.";

export const metadata: Metadata = {
  title: DELAY_REPAY_TITLE,
  description: DELAY_REPAY_DESCRIPTION,
  alternates: { canonical: "/delay-repay" },
  ...buildSocialMetadata({
    title: DELAY_REPAY_TITLE,
    description: DELAY_REPAY_DESCRIPTION,
    url: "/delay-repay",
  }),
};

export default async function DelayRepayPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [routes, operators, archiveCoverage] = await Promise.all([
    getRouteLeaderboard(window, "delay_repay", 50),
    getOperatorLeaderboard(window, "delay_repay"),
    getArchiveCoverage(),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            Most Claimable Delay Repay Routes
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Tracks 15+, 30+, and 60+ minute delays alongside operator-specific
            Delay Repay eligibility thresholds (DR15, DR30, or DR60).
          </p>
        </div>
        <WindowTabs
          basePath="/delay-repay"
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      <JourneyFinderForm
        variant="compact"
        initialDelayRepayOnly
        heading="Check if your train qualifies for Delay Repay"
        subtitle="Enter your departure and arrival stations (and optional travel date) to check arrival delays and operator claim links."
        submitLabel="Find Delay Repay eligible trains"
      />

      <DelayRepayExplorer routes={routes} operators={operators} />
    </div>
  );
}
