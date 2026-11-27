import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  DelayRepayBadge,
  LoadingBar,
  StatusBadge,
  TocBadge,
} from "@/components/Badges";
import { MetricCard } from "@/components/MetricCard";
import { TrainStopsTable } from "@/components/ProfileTables";
import { formatDuration, formatLengthMeters, formatTimeHm } from "@/lib/format";
import { getTrainProfile } from "@/lib/queries/profiles";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const profile = await getTrainProfile(id);
  if (!profile) return { title: "Train Service Not Found" };

  const code = profile.headcode ?? profile.uid;
  return {
    title: `${code} (${profile.originName} to ${profile.destName}) Service History`,
    description: `${profile.operator.name} service ${code} (${profile.uid}): ${profile.historySummary.onTime3mPct}% on-time across ${profile.historySummary.totalRuns} tracked runs, consist formation, and stop timings.`,
  };
}

export default async function TrainProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const profile = await getTrainProfile(id);
  if (!profile) notFound();

  const { latestRun, operator, stops, consistDefects, history, historySummary } =
    profile;

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <TocBadge code={operator.code} label={operator.name} />
          <span className="font-mono text-xs text-[var(--text-muted)]">
            UID {profile.uid}
          </span>
          <span className="font-mono text-xs text-[var(--text-muted)]">
            RID {latestRun.rid}
          </span>
        </div>

        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {profile.headcode ? `${profile.headcode} · ` : ""}
          {profile.originName} → {profile.destName}
        </h1>

        <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--text-muted)]">
          <span>
            Run date <strong className="text-[var(--text-primary)]">{latestRun.serviceDate}</strong>
          </span>
          <span>·</span>
          <span>
            Dep {formatTimeHm(latestRun.scheduledDeparture)} → Arr{" "}
            {formatTimeHm(latestRun.scheduledArrival)}
          </span>
          <StatusBadge
            delayMin={latestRun.delayMin}
            isCancelled={latestRun.isCancelled}
          />
          <DelayRepayBadge
            tier={latestRun.delayRepayTier}
            eligible={latestRun.delayRepayEligible}
            thresholdMin={operator.delayRepayMin}
          />
          {profile.routeSlug ? (
            <Link
              href={`/route/${profile.routeSlug}`}
              className="text-xs font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
            >
              View route profile →
            </Link>
          ) : null}
        </div>
        {latestRun.reasonText ? (
          <p className="text-sm text-[#C8102E] dark:text-[#F87171]">
            Reported reason: {latestRun.reasonText}
          </p>
        ) : null}
      </div>

      {/* KPIs */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Service Reliability"
          value={`${historySummary.onTime3mPct.toFixed(1)}%`}
          subtext={`${historySummary.totalRuns} tracked runs · ${historySummary.cancelledRuns} cancelled`}
        />
        <MetricCard
          label="Average Delay (UID)"
          value={`${historySummary.avgDelayMin.toFixed(1)} min`}
          subtext={`Latest duration: ${formatDuration(latestRun.actualDurationMin ?? latestRun.scheduledDurationMin)}`}
        />
        <MetricCard
          label="Rolling Stock & Capacity"
          value={latestRun.trainClass ?? "-"}
          subtext={
            latestRun.carriageCount
              ? `${latestRun.carriageCount} cars${latestRun.totalSeats ? ` · ${latestRun.totalSeats} seats` : ""} · ${formatLengthMeters(latestRun.totalLengthMm)}`
              : "Awaiting consist allocation"
          }
        />
        <MetricCard
          label="Units & Defects"
          value={
            latestRun.unitNumbers.length > 0
              ? latestRun.unitNumbers.join(" + ")
              : "-"
          }
          subtext={
            latestRun.defectCount > 0
              ? `${latestRun.defectCount} consist defect(s) logged`
              : "No logged consist defects"
          }
        />
      </section>

      {/* Live Loading if reported */}
      {latestRun.liveLoadingPct != null ? (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">
                Darwin Passenger Loading Telemetry
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Reported directly by {operator.name} via Darwin PushPort
              </p>
            </div>
            <LoadingBar pct={latestRun.liveLoadingPct} />
          </div>
          {latestRun.liveLoadingCoaches.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 lg:grid-cols-10">
              {latestRun.liveLoadingCoaches.map((c) => (
                <div
                  key={c.coachNumber}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5 text-center"
                >
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">
                    Coach {c.coachNumber}
                  </p>
                  <p className="mt-1 text-sm font-semibold tabular-nums">
                    {c.loadingPct}%
                  </p>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Consist defects if any */}
      {consistDefects.length > 0 ? (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 space-y-3">
          <h2 className="text-base font-semibold">
            Consist Allocation Defects
          </h2>
          <ul className="space-y-2 text-sm">
            {consistDefects.map((d, idx) => (
              <li
                key={idx}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-subtle)] px-4 py-2.5"
              >
                <span>
                  {d.code ? (
                    <span className="mr-2 font-mono text-xs font-semibold">
                      {d.code}
                    </span>
                  ) : null}
                  {d.description ?? "Logged vehicle defect"}
                </span>
                {d.status ? (
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    {d.status}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Calling points */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Calling Points &amp; Timings ({latestRun.serviceDate})
        </h2>
        <TrainStopsTable stops={stops} />
      </section>

      {/* Multi-day UID history */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Recent Run History (UID {profile.uid})
        </h2>
        <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <ul className="divide-y divide-[var(--border-subtle)]">
            {history.map((h) => (
              <li
                key={h.rid}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-sm"
              >
                <div className="flex items-center gap-3">
                  <Link
                    href={`/train/${encodeURIComponent(h.rid)}`}
                    className="font-mono text-xs font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
                  >
                    {h.serviceDate}
                  </Link>
                  <span className="text-xs text-[var(--text-muted)]">
                    {h.trainClass ?? "-"}
                    {h.carriageCount ? ` · ${h.carriageCount} cars` : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <StatusBadge
                    delayMin={h.delayMin}
                    isCancelled={h.isCancelled}
                  />
                  <DelayRepayBadge
                    tier={h.delayRepayTier}
                    eligible={h.delayRepayEligible}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
