import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RouteLeaderboardTable } from "@/components/LeaderboardTables";
import { MetricCard } from "@/components/MetricCard";
import { OperatorLogo } from "@/components/OperatorLogo";
import { TrainClassBodySkeleton } from "@/components/PageSkeletons";
import { TrainClassRunsTable } from "@/components/ProfileTables";
import { TechnicalDetails } from "@/components/TechnicalDetails";
import { formatArchiveCoverageNote, WindowTabs } from "@/components/WindowTabs";
import { formatTrainClassSubtitle } from "@/lib/format";
import {
  getArchiveCoverage,
  parseTimeWindow,
  type TimeWindow,
} from "@/lib/queries/leaderboards";
import {
  getTrainClassMetadataSummary,
  getTrainClassProfile,
  resolveTrainClassSlug,
} from "@/lib/queries/profiles";
import { buildTrainClassEditorial } from "@/lib/rail/editorial";
import {
  formatFormationBreakdown,
  formatFormationHeadline,
} from "@/lib/rail/formations";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ window?: string }>;
}): Promise<Metadata> {
  const [{ slug }, { window: rawWindow }] = await Promise.all([
    params,
    searchParams,
  ]);
  const summary = await getTrainClassMetadataSummary(slug);
  if (!summary) return { title: "Rolling Stock Not Found" };

  const title = `${summary.trainClass} Reliability, Seating & Routes`;
  const description = `${summary.trainClass} performance across UK rail: ${summary.ppmPct}% PPM (${summary.onTime3mPct}% within 3m), ${summary.avgDelayMin}m average delay, carriage capacity, and routes served.`;
  const canonical = `/train-class/${encodeURIComponent(slug)}`;
  return {
    title,
    description,
    ...(rawWindow ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical },
    ...buildSocialMetadata({ title, description, url: canonical }),
  };
}

async function TrainClassBodySection({
  slug,
  window,
}: {
  slug: string;
  window: TimeWindow;
}) {
  const [profile, archiveCoverage] = await Promise.all([
    getTrainClassProfile(slug, window),
    getArchiveCoverage(),
  ]);
  if (!profile) notFound();

  const {
    trainClass,
    fleetIds,
    operators,
    summary,
    topRoutes,
    recentRuns,
    recentDefects,
  } = profile;
  const uniqueOperators = operators.filter(
    (op, idx, arr) => arr.findIndex((other) => other.name === op.name) === idx,
  );
  const editorialParagraphs = buildTrainClassEditorial(profile, window);
  const coverageNote = formatArchiveCoverageNote(window, archiveCoverage);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {uniqueOperators.map((op) => (
            <Link
              key={op.code}
              href={`/operator/${op.code}`}
              className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)]"
            >
              <OperatorLogo tocCode={op.code} size="xs" priority />
              <span>{op.shortName}</span>
            </Link>
          ))}
        </div>
        {coverageNote ? (
          <p className="font-mono text-[11px] text-[var(--text-muted)]">
            {coverageNote}
          </p>
        ) : null}
      </div>

      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <MetricCard
          label="PPM Punctuality"
          value={
            summary.evaluatedRuns > 0 ? `${summary.ppmPct.toFixed(1)}%` : "-"
          }
          tone={
            summary.evaluatedRuns > 0 && summary.ppmPct >= 85 ? "good" : "default"
          }
          barPct={summary.evaluatedRuns > 0 ? summary.ppmPct : undefined}
          subtext={`${summary.onTime3mPct.toFixed(1)}% within 3m · ${summary.evaluatedRuns.toLocaleString("en-GB")} concluded`}
        />
        <MetricCard
          label="Average Delay"
          value={
            summary.evaluatedRuns > 0
              ? `${summary.avgDelayMin.toFixed(1)} min`
              : "-"
          }
          tone={
            summary.evaluatedRuns > 0 && summary.avgDelayMin >= 5
              ? "warn"
              : "default"
          }
          subtext={`Cancelled: ${summary.cancelRatePct.toFixed(1)}% (${summary.cancelledRuns} full${summary.partCancelledRuns > 0 ? `, ${summary.partCancelledRuns} part` : ""})`}
        />
        <MetricCard
          label="Observed Formations"
          value={formatFormationHeadline(summary.formations)}
          subtext={
            formatFormationBreakdown(summary.formations) ??
            (summary.avgSeats
              ? `Avg ${summary.avgSeats} seats (max ${summary.maxSeats ?? summary.avgSeats})`
              : summary.formations.length > 0
                ? "Seating figures not published"
                : "Seating data pending")
          }
        />
        <MetricCard
          label="WebGemini Log Entries"
          value={summary.totalDefects.toLocaleString("en-GB")}
          tone={summary.totalDefects > 0 ? "warn" : "good"}
          subtext={`Peak daily unique WebGemini entries across ${summary.runsWithDefects.toLocaleString("en-GB")} runs (raw TOC backlog; operators vary on closing historical items)`}
        />
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">
          {trainClass} Performance &amp; Fleet Overview
        </h2>
        <div className="max-w-[75ch] space-y-2.5 text-sm leading-relaxed text-[var(--text-muted)]">
          {editorialParagraphs.map((paragraph, idx) => (
            <p key={idx}>{paragraph}</p>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Main Routes Operated by {trainClass}
        </h2>
        <RouteLeaderboardTable
          caption={`Routes served by ${trainClass}`}
          rows={topRoutes}
          mode="delays"
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Recent Services
        </h2>
        <TrainClassRunsTable runs={recentRuns} />
      </section>

      <TechnicalDetails
        title="Fleet sub-classes & logged vehicle defects"
        badge={
          recentDefects.length > 0
            ? `${recentDefects.length} recent defect log(s)`
            : undefined
        }
        items={[
          {
            label: "Fleet IDs",
            value: fleetIds.length > 0 ? fleetIds.join(", ") : "-",
            mono: true,
          },
          {
            label: "Observed Formations",
            value: formatFormationBreakdown(summary.formations) ?? "-",
          },
          {
            label: "Max Carriages Observed",
            value: summary.maxCarriages ? `${summary.maxCarriages}` : "-",
          },
          {
            label: "Max Seating Observed",
            value: summary.maxSeats ? `${summary.maxSeats}` : "-",
          },
        ]}
      >
        {recentDefects.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Recent WebGemini Defect Logs
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Open fleet defect entries come directly from Network Rail Consist /
              WebGemini (operators vary on closing historical backlog items;
              capped per run below).
            </p>
            <ul className="space-y-2 text-xs">
              {recentDefects.slice(0, 15).map((entry, idx) => {
                const visibleDefects = entry.defects.slice(0, 10);
                const extraCount = entry.defects.length - visibleDefects.length;
                return (
                  <li
                    key={`${entry.serviceDate}-${entry.headcode}-${idx}`}
                    className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                      <span>
                        {entry.serviceDate} · {entry.headcode}
                        {entry.unitNumbers.length > 0
                          ? ` (Unit ${entry.unitNumbers.join(" + ")})`
                          : ""}
                      </span>
                    </div>
                    <ul className="mt-1 space-y-0.5 text-[var(--text-muted)]">
                      {visibleDefects.map((d, di) => (
                        <li key={di}>
                          {d.code ? `${d.code}: ` : ""}
                          {d.description ?? "Logged defect"}
                          {d.status ? ` (${d.status})` : ""}
                        </li>
                      ))}
                      {extraCount > 0 ? (
                        <li className="italic">
                          …plus {extraCount.toLocaleString("en-GB")} more logged
                          entries on this run
                        </li>
                      ) : null}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </TechnicalDetails>
    </div>
  );
}

export default async function TrainClassPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ window?: string }>;
}) {
  const [{ slug }, { window: rawWindow }] = await Promise.all([
    params,
    searchParams,
  ]);
  const window = parseTimeWindow(rawWindow);
  const matched = await resolveTrainClassSlug(slug);
  if (!matched) notFound();

  const classSubtitle = formatTrainClassSubtitle(matched.trainClass);

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="space-y-2">
          <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
            {matched.trainClass}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {classSubtitle ? `${classSubtitle} · ` : ""}
            Rolling stock punctuality, seating capacity, and routes operated.
          </p>
        </div>

        <WindowTabs
          basePath={`/train-class/${matched.slug}`}
          current={window}
        />
      </div>

      {window === "24h" ? (
        <p className="border-b border-[var(--border-subtle)] pb-4 text-xs text-[var(--text-muted)]">
          24h snapshot uses small single-day samples; compare against{" "}
          <Link
            href={`/train-class/${matched.slug}?window=7d`}
            className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-75"
          >
            7d
          </Link>{" "}
          or{" "}
          <Link
            href={`/train-class/${matched.slug}?window=30d`}
            className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-75"
          >
            30d
          </Link>{" "}
          for fleet trends.
        </p>
      ) : null}

      <Suspense
        key={`${slug}:${window}`}
        fallback={<TrainClassBodySkeleton />}
      >
        <TrainClassBodySection slug={slug} window={window} />
      </Suspense>
    </div>
  );
}
