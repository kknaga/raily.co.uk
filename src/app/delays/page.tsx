import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import { DelaysExplorer } from "@/components/SectionExplorers";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getArchiveCoverage,
  getMostDelayedServices,
  getRouteLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const DELAYS_TITLE = "Most Delayed UK Rail Routes & Trains";
const DELAYS_DESCRIPTION =
  "Live UK railway delay leaderboards: most delayed routes by frequency and total minutes late, plus the latest delayed individual train services.";

export const metadata: Metadata = {
  title: DELAYS_TITLE,
  description: DELAYS_DESCRIPTION,
  alternates: { canonical: "/delays" },
  ...buildSocialMetadata({
    title: DELAYS_TITLE,
    description: DELAYS_DESCRIPTION,
    url: "/delays",
  }),
};

export default async function DelaysPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [routes, services, archiveCoverage] = await Promise.all([
    getRouteLeaderboard(window, "delayed_count", 50),
    getMostDelayedServices(window, 30),
    getArchiveCoverage(),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            Most Delayed Routes &amp; Services
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Routes ranked by delayed train count and total minutes late,
            measured at final destination.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/journey"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--rail-blue)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-8"
          >
            <span>Check a specific journey</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <WindowTabs
            basePath="/delays"
            current={window}
            archiveCoverage={archiveCoverage}
          />
        </div>
      </div>

      <DelaysExplorer
        routes={routes}
        services={services}
        midSlot={<AdSlot id="delays-mid" placement="mid" />}
      />
    </div>
  );
}
