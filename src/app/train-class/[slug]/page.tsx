import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RouteLeaderboardTable } from "@/components/LeaderboardTables";
import { MetricCard } from "@/components/MetricCard";
import { OperatorLogo } from "@/components/OperatorLogo";
import { TrainClassRunsTable } from "@/components/ProfileTables";
import { TechnicalDetails } from "@/components/TechnicalDetails";
import { WindowTabs } from "@/components/WindowTabs";
import { getArchiveCoverage, parseTimeWindow } from "@/lib/queries/leaderboards";
import { getTrainClassProfile } from "@/lib/queries/profiles";
import { buildTrainClassEditorial } from "@/lib/rail/editorial";
import {
  formatFormationBreakdown,
  formatFormationHeadline,
} from "@/lib/rail/formations";
import { formatTrainClassSubtitle } from "@/lib/format";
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
  const profile = await getTrainClassProfile(slug, "30d");
  if (!profile) return { title: "Rolling Stock Not Found" };

  const title = `${profile.trainClass} Reliability, Seating & Routes`;
  const description = `${profile.trainClass} performance across UK rail: ${profile.summary.ppmPct}% PPM (${profile.summary.onTime3mPct}% within 3m), ${profile.summary.avgDelayMin}m average delay, carriage capacity, and routes served.`;
  const canonical = `/train-class/${encodeURIComponent(slug)}`;
  return {
    title,
    description,
    ...(rawWindow ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical },
    ...buildSocialMetadata({ title, description, url: canonical }),
  };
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
  const [profile, archiveCoverage] = await Promise.all([
    getTrainClassProfile(slug, window),
    getArchiveCoverage(),
  ]);
  if (!profile) notFound();

  const { trainClass, fleetIds, operators, summary, topRoutes, recentRuns, recentDefects } =
    profile;
  const classSubtitle = formatTrainClassSubtitle(trainClass);
  const uniqueOperators = operators.filter(
    (op, idx, arr) => arr.findIndex((other) => other.name === op.name) === idx,
  );
  const editorialParagraphs = buildTrainClassEditorial(profile, window);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {uniqueOperators.map((op) => (
              <Link
                key={op.code}
                href={`/operator/${op.code}`}
                className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--rail-blue)]"
              >
                <OperatorLogo tocCode={op.code} size="xs" priority />
                <span>{op.shortName}</span>
              </Link>
            ))}
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            {trainClass}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            {classSubtitle ? `${classSubtitle} · ` : ""}
            Rolling stock punctuality, seating capacity, and routes operated.
          </p>
        </div>

        <WindowTabs
          basePath={`/train-class/${profile.slug}`}
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      {window === "24h" ? (
        <p className="rounded-[3px] border border-[var(--signal-amber)]/35 border-l-4 border-l-[var(--signal-amber)] bg-[var(--signal-amber-tint)] px-4 py-2.5 text-xs text-[var(--text-muted)]">
          24h snapshot uses small single-day samples; compare against{" "}
          <Link
            href={`/train-class/${profile.slug}?window=7d`}
            className="font-semibold text-[var(--rail-blue)] hover:underline"
          >
            7d
          </Link>{" "}
          or{" "}
          <Link
            href={`/train-class/${profile.slug}?window=30d`}
            className="font-semibold text-[var(--rail-blue)] hover:underline"
          >
            30d
          </Link>{" "}
          for fleet trends.
        </p>
      ) : null}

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

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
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
