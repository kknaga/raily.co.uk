import type { Metadata } from "next";
import { CancellationsExplorer } from "@/components/SectionExplorers";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getArchiveCoverage,
  getOperatorLeaderboard,
  getReasonBreakdown,
  getRouteLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const CANCELLATIONS_TITLE = "Most Cancelled UK Rail Routes & Operators";
const CANCELLATIONS_DESCRIPTION =
  "UK train cancellation rates by route and train operating company, including National Rail Darwin cancellation and delay reason codes.";

export const metadata: Metadata = {
  title: CANCELLATIONS_TITLE,
  description: CANCELLATIONS_DESCRIPTION,
  alternates: { canonical: "/cancellations" },
  ...buildSocialMetadata({
    title: CANCELLATIONS_TITLE,
    description: CANCELLATIONS_DESCRIPTION,
    url: "/cancellations",
  }),
};

export default async function CancellationsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [routes, operators, cancelReasons, lateReasons, archiveCoverage] =
    await Promise.all([
      getRouteLeaderboard(window, "cancelled", 40),
      getOperatorLeaderboard(window, "cancelled"),
      getReasonBreakdown(window, "cancel", 10),
      getReasonBreakdown(window, "late", 10),
      getArchiveCoverage(),
    ]);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            Most Cancelled Routes &amp; Operators
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Full and part cancellations across UK routes and operators,
            alongside the main reported disruption causes.
          </p>
        </div>
        <WindowTabs
          basePath="/cancellations"
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      <CancellationsExplorer operators={operators} routes={routes} />

      <section className="grid gap-6 md:grid-cols-2">
        <div className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-6">
          <h2 className="font-serif text-lg font-semibold">Top Cancellation Reasons</h2>
          <ul className="mt-4 divide-y divide-[var(--border-subtle)] text-sm">
            {cancelReasons.length === 0 ? (
              <li className="py-4 text-[var(--text-muted)]">
                No cancellation reasons recorded yet.
              </li>
            ) : (
              cancelReasons.map((r) => (
                <li
                  key={r.code}
                  className="flex items-center justify-between gap-4 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="block truncate">{r.description}</span>
                    <div className="h-1 w-full overflow-hidden bg-[var(--bg-subtle)]">
                      <div
                        className="h-full bg-[var(--signal-crimson)]"
                        style={{ width: `${Math.min(100, r.sharePct)}%` }}
                      />
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {r.occurrences} ({r.sharePct}%)
                  </span>
                </li>
              ))
            )}
          </ul>
        </div>

        <div className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-6">
          <h2 className="font-serif text-lg font-semibold">Top Delay Reasons</h2>
          <ul className="mt-4 divide-y divide-[var(--border-subtle)] text-sm">
            {lateReasons.length === 0 ? (
              <li className="py-4 text-[var(--text-muted)]">
                No delay reasons recorded yet.
              </li>
            ) : (
              lateReasons.map((r) => (
                <li
                  key={r.code}
                  className="flex items-center justify-between gap-4 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="block truncate">{r.description}</span>
                    <div className="h-1 w-full overflow-hidden bg-[var(--bg-subtle)]">
                      <div
                        className="h-full bg-[var(--signal-amber)]"
                        style={{ width: `${Math.min(100, r.sharePct)}%` }}
                      />
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {r.occurrences} ({r.sharePct}%)
                  </span>
                </li>
              ))
            )}
          </ul>
        </div>
      </section>
    </div>
  );
}
