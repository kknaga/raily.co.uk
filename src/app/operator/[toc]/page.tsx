import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { TocBadge } from "@/components/Badges";
import { RouteLeaderboardTable } from "@/components/LeaderboardTables";
import { MetricCard } from "@/components/MetricCard";
import { OperatorLogo } from "@/components/OperatorLogo";
import { WindowTabs } from "@/components/WindowTabs";
import { getArchiveCoverage, parseTimeWindow } from "@/lib/queries/leaderboards";
import { getOperatorProfile } from "@/lib/queries/profiles";
import { buildOperatorEditorial } from "@/lib/rail/editorial";
import { canonicalizeTocCode } from "@/lib/rail/operators";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ toc: string }>;
  searchParams: Promise<{ window?: string }>;
}): Promise<Metadata> {
  const [{ toc }, { window: rawWindow }] = await Promise.all([
    params,
    searchParams,
  ]);
  const profile = await getOperatorProfile(toc, "7d");
  if (!profile) return { title: "Operator Not Found" };

  const title = `${profile.operator.name} (${profile.operator.code}) Punctuality & Delays`;
  const description = `${profile.operator.name} performance summary: ${profile.summary.ppmPct}% PPM, ${profile.summary.onTime3mPct}% within 3m, ${profile.summary.avgDelayMin}m average delay, ${profile.summary.cancelRatePct}% cancellation rate, and Delay Repay ${profile.operator.delayRepayMin}+ min details.`;
  const canonical = `/operator/${profile.operator.code}`;
  return {
    title,
    description,
    ...(rawWindow ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical },
    ...buildSocialMetadata({ title, description, url: canonical }),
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
  const rawCode = toc.trim().toUpperCase();
  const canonicalCode = canonicalizeTocCode(rawCode);
  if (rawCode !== canonicalCode) {
    const qs = rawWindow ? `?window=${encodeURIComponent(rawWindow)}` : "";
    redirect(`/operator/${canonicalCode}${qs}`);
  }
  const window = parseTimeWindow(rawWindow);
  const [profile, archiveCoverage] = await Promise.all([
    getOperatorProfile(canonicalCode, window),
    getArchiveCoverage(),
  ]);
  if (!profile) notFound();

  const { operator, summary, topDelayedRoutes, topPunctualRoutes, reasons } =
    profile;
  const editorialParagraphs = buildOperatorEditorial(profile, window);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-4">
          <OperatorLogo tocCode={operator.code} size="lg" priority />
          <div className="min-w-0 space-y-2">
            <TocBadge
              code={operator.code}
              label={`${operator.compensationScheme} ${operator.delayRepayMin}+ min`}
            />
            <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
              {operator.name}
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              <a
                href={operator.claimUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[var(--rail-blue)] hover:underline"
              >
                {operator.compensationScheme} portal →
              </a>
            </p>
          </div>
        </div>

        <WindowTabs
          basePath={`/operator/${operator.code}`}
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      {operator.code === "XR" ? (
        <div className="rounded-[3px] border border-[var(--signal-amber)]/35 border-l-4 border-l-[var(--signal-amber)] bg-[var(--signal-amber-tint)] px-4 py-3 text-xs text-[var(--text-muted)]">
          <strong className="text-[var(--text-primary)]">Coverage note:</strong>{" "}
          Core-only Paddington–Abbey Wood shuttles on TfL CBTC have partial Darwin PushPort publication compared with ORR totals.
        </div>
      ) : null}

      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <MetricCard
          label="Concluded Services"
          value={summary.evaluatedRuns.toLocaleString("en-GB")}
          subtext={`${summary.totalRuns.toLocaleString("en-GB")} scheduled · Max delay +${summary.maxDelayMin}m`}
        />
        <MetricCard
          label={`PPM (<${operator.ppmThresholdMin}m)`}
          value={`${summary.ppmPct.toFixed(1)}%`}
          tone={summary.ppmPct >= 85 ? "good" : "default"}
          barPct={summary.ppmPct}
          subtext={`Within 3m: ${summary.onTime3mPct.toFixed(1)}% · Within 1m: ${summary.onTime1mPct.toFixed(1)}%`}
        />
        <MetricCard
          label="Avg Delay & Cancellations"
          value={`${summary.avgDelayMin.toFixed(1)} min`}
          tone={summary.avgDelayMin >= 5 ? "warn" : "default"}
          subtext={`Cancelled: ${summary.cancelRatePct.toFixed(1)}% (${summary.cancelledRuns} full${summary.partCancelledRuns > 0 ? `, ${summary.partCancelledRuns} part` : ""})`}
        />
        <MetricCard
          label={operator.participatesInDelayRepay ? "Delay Repay Eligible" : "Compensation Eligible"}
          value={summary.drEligibleRuns.toLocaleString("en-GB")}
          subtext={`15+: ${summary.dr15Runs} · 30+: ${summary.dr30Runs} · 60+: ${summary.dr60Runs}${summary.cancelledRuns > 0 ? ` · Canc: ${summary.cancelledRuns}` : ""}${summary.partCancelledRuns > 0 ? ` · Part: ${summary.partCancelledRuns}` : ""}`}
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Most Delayed {operator.shortName} Routes
        </h2>
        <RouteLeaderboardTable
          caption={`Most delayed routes operated by ${operator.name}`}
          rows={topDelayedRoutes}
          mode="delays"
          hideOperatorLogo
        />
      </section>

      <AdSlot id="operator-mid" placement="mid" />

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="font-serif text-lg font-semibold">
          {operator.name} Performance Summary
        </h2>
        <div className="max-w-[75ch] space-y-2.5 text-sm leading-relaxed text-[var(--text-muted)]">
          {editorialParagraphs.map((paragraph, idx) => (
            <p key={idx}>{paragraph}</p>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Most Punctual {operator.shortName} Routes
        </h2>
        <RouteLeaderboardTable
          caption={`Most punctual routes operated by ${operator.name}`}
          rows={topPunctualRoutes}
          mode="punctuality"
          hideOperatorLogo
        />
      </section>

      {reasons.length > 0 ? (
        <section className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-6">
          <h2 className="font-serif text-lg font-semibold">
            Top Delay &amp; Cancellation Causes
          </h2>
          <ul className="mt-4 divide-y divide-[var(--border-subtle)] text-sm">
            {reasons.map((r) => (
              <li
                key={`${r.kind}-${r.code}`}
                className="flex items-center justify-between gap-4 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <span className="block truncate">{r.description}</span>
                  <div className="h-1 w-full overflow-hidden bg-[var(--bg-subtle)]">
                    <div
                      className={`h-full ${
                        r.kind === "cancel"
                          ? "bg-[var(--signal-crimson)]"
                          : "bg-[var(--signal-amber)]"
                      }`}
                      style={{ width: `${Math.min(100, r.sharePct)}%` }}
                    />
                  </div>
                </div>
                <span className="shrink-0 font-semibold tabular-nums">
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
