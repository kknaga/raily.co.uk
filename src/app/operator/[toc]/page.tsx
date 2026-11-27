import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TocBadge } from "@/components/Badges";
import { RouteLeaderboardTable } from "@/components/LeaderboardTables";
import { MetricCard } from "@/components/MetricCard";
import { WindowTabs } from "@/components/WindowTabs";
import { parseTimeWindow } from "@/lib/queries/leaderboards";
import { getOperatorProfile } from "@/lib/queries/profiles";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ toc: string }>;
}): Promise<Metadata> {
  const { toc } = await params;
  const profile = await getOperatorProfile(toc, "30d");
  if (!profile) return { title: "Operator Not Found" };

  return {
    title: `${profile.operator.name} (${profile.operator.code}) Punctuality & Delays`,
    description: `${profile.operator.name} performance summary: ${profile.summary.onTime3mPct}% on time, ${profile.summary.avgDelayMin}m average delay, ${profile.summary.cancelRatePct}% cancellation rate, and Delay Repay ${profile.operator.delayRepayMin}+ min details.`,
  };
}

export default async function OperatorProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ toc: string }>;
  searchParams: Promise<{ window?: string }>;
}) {
  const [{ toc }, { window: rawWindow }] = await Promise.all([
    params,
    searchParams,
  ]);
  const window = parseTimeWindow(rawWindow);
  const profile = await getOperatorProfile(toc, window);
  if (!profile) notFound();

  const { operator, summary, topDelayedRoutes, topPunctualRoutes, reasons } =
    profile;

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <TocBadge code={operator.code} label={`Delay Repay ${operator.delayRepayMin}+ min`} />
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {operator.name}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Operator performance metrics from Darwin PushPort &amp; Consist
            feeds.{" "}
            <a
              href={operator.claimUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-[#003875] hover:underline dark:text-[#60A5FA]"
            >
              Official Delay Repay portal →
            </a>
          </p>
        </div>

        <WindowTabs basePath={`/operator/${operator.code}`} current={window} />
      </div>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Tracked Services"
          value={summary.totalRuns.toLocaleString()}
          subtext={`Max observed delay: +${summary.maxDelayMin}m`}
        />
        <MetricCard
          label="On Time (≤3m)"
          value={`${summary.onTime3mPct.toFixed(1)}%`}
          subtext={`Within 5m (PPM): ${summary.onTime5mPct.toFixed(1)}%`}
        />
        <MetricCard
          label="Avg Delay & Cancellations"
          value={`${summary.avgDelayMin.toFixed(1)} min`}
          subtext={`Cancelled: ${summary.cancelRatePct.toFixed(1)}% (${summary.cancelledRuns})`}
        />
        <MetricCard
          label="Delay Repay Eligible"
          value={summary.drEligibleRuns.toLocaleString()}
          subtext={`15+: ${summary.dr15Runs} · 30+: ${summary.dr30Runs} · 60+: ${summary.dr60Runs}`}
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Most Delayed {operator.shortName} Routes
        </h2>
        <RouteLeaderboardTable
          caption={`Most delayed routes operated by ${operator.name}`}
          rows={topDelayedRoutes}
          mode="delays"
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Most Punctual {operator.shortName} Routes
        </h2>
        <RouteLeaderboardTable
          caption={`Most punctual routes operated by ${operator.name}`}
          rows={topPunctualRoutes}
          mode="punctuality"
        />
      </section>

      {reasons.length > 0 ? (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <h2 className="text-base font-semibold">
            Reported Delay &amp; Cancellation Reasons
          </h2>
          <ul className="mt-4 divide-y divide-[var(--border-subtle)] text-sm">
            {reasons.map((r) => (
              <li
                key={`${r.kind}-${r.code}`}
                className="flex items-center justify-between gap-4 py-2.5"
              >
                <span>
                  {r.description}{" "}
                  <span className="font-mono text-xs text-[var(--text-muted)]">
                    #{r.code} ({r.kind})
                  </span>
                </span>
                <span className="font-semibold tabular-nums">
                  {r.occurrences} ({r.sharePct}%)
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
