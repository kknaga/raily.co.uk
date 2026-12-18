import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import {
  DelayRepayBadge,
  StatusBadge,
} from "@/components/Badges";
import { TrainSilhouette } from "@/components/CarriageStrip";
import { TrainStopProgression } from "@/components/TrainStopProgression";
import { MetricCard } from "@/components/MetricCard";
import { OperatorLogo } from "@/components/OperatorLogo";
import { TrainStopsTable } from "@/components/ProfileTables";
import { TechnicalDetails } from "@/components/TechnicalDetails";
import {
  formatDuration,
  formatLengthMeters,
  formatTimeHm,
  trainClassToSlug,
} from "@/lib/format";
import { getUidEnrichmentMap } from "@/lib/queries/board";
import { getTrainProfile } from "@/lib/queries/profiles";
import { formatMinutesUntil, formatUkDateShort } from "@/lib/rail/cadence";
import { classifyFormationDelta } from "@/lib/rail/intelligence";
import { getTodayUkDateStr, isFutureService } from "@/lib/rail/operators";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const profile = await getTrainProfile(id);
  if (!profile) return { title: "Train Service Not Found" };

  const depTime = formatTimeHm(profile.latestRun.scheduledDeparture);
  const label = depTime !== "-" ? `${depTime} ` : "";
  const title = `${label}${profile.originName} to ${profile.destName} Train History`;
  const description = `${profile.operator.name} service from ${profile.originName} to ${profile.destName}: ${profile.historySummary.ppmPct}% PPM (${profile.historySummary.onTime3mPct}% within 3m) across ${profile.historySummary.evaluatedRuns} concluded runs, train formation, and calling points.`;
  const canonical = `/train/${encodeURIComponent(id)}`;
  return {
    title,
    description,
    robots: { index: false, follow: true },
    alternates: { canonical },
    ...buildSocialMetadata({ title, description, url: canonical, type: "article" }),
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

  const {
    latestRun,
    operator,
    stops,
    consistDefects,
    history,
    historySummary,
    routeTimetable,
  } = profile;

  const uidMap = await getUidEnrichmentMap({
    uids: [profile.uid],
    beforeDate: latestRun.serviceDate,
  });
  const uidInfo = uidMap.get(profile.uid);
  const formationDelta = classifyFormationDelta(
    latestRun.carriageCount,
    uidInfo?.usualCarriages ?? null,
    uidInfo?.carriageSamples ?? 0,
  );

  const todayUk = routeTimetable?.todayUk ?? getTodayUkDateStr();
  const isPastRun = latestRun.serviceDate < todayUk;

  const fullRouteTimetableHref = profile.routeSlug
    ? `/route/${profile.routeSlug}?date=${encodeURIComponent(latestRun.serviceDate)}`
    : `/journey?from=${encodeURIComponent(profile.originCrs ?? profile.originTiploc)}&to=${encodeURIComponent(profile.destCrs ?? profile.destTiploc)}&date=${encodeURIComponent(latestRun.serviceDate)}`;
  const todayRouteTimetableHref = profile.routeSlug
    ? `/route/${profile.routeSlug}?date=${encodeURIComponent(todayUk)}`
    : `/journey?from=${encodeURIComponent(profile.originCrs ?? profile.originTiploc)}&to=${encodeURIComponent(profile.destCrs ?? profile.destTiploc)}&date=${encodeURIComponent(todayUk)}`;

  const depTime = formatTimeHm(latestRun.scheduledDeparture);
  const titlePrefix = depTime !== "-" ? `${depTime} ` : "";
  const isFutureLatest = isFutureService(
    latestRun.serviceDate,
    latestRun.scheduledDeparture,
  );
  const isCancelledLatest =
    latestRun.isCancelled || latestRun.isPartCancelled;
  const isRunningLatest = latestRun.status === "running";

  let latestStopDelay: number | null = null;
  for (let i = stops.length - 1; i >= 0; i--) {
    const s = stops[i];
    if (s.isCancelled) continue;
    const stopDelay = s.delayArrMin ?? s.delayDepMin;
    if (stopDelay != null) {
      latestStopDelay = stopDelay;
      break;
    }
  }

  let partCancelledElapsedMin: number | null = null;
  if (
    latestRun.actualDurationMin == null &&
    latestRun.isPartCancelled &&
    latestRun.actualDeparture &&
    latestRun.actualArrival
  ) {
    const mins = Math.round(
      (Date.parse(latestRun.actualArrival) -
        Date.parse(latestRun.actualDeparture)) /
        60_000,
    );
    if (Number.isFinite(mins) && mins > 0 && mins <= 1440) {
      partCancelledElapsedMin = mins;
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      {isPastRun ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] border-l-4 border-l-[var(--signal-amber)] bg-[var(--bg-surface)] px-4 py-3 text-xs">
          <p className="text-[var(--text-primary)]">
            Showing a single past run from{" "}
            <strong>{formatUkDateShort(latestRun.serviceDate, todayUk)}</strong>{" "}
            ({latestRun.serviceDate}).
          </p>
          <Link
            href={todayRouteTimetableHref}
            className="inline-flex min-h-8 items-center rounded-[3px] bg-[var(--rail-blue)] px-3 py-1 font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90"
          >
            See today&apos;s upcoming trains &amp; route timetable →
          </Link>
        </div>
      ) : null}

      <div className="space-y-3 border-b border-[var(--border-subtle)] pb-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={`/operator/${operator.code}`}
            className="inline-flex items-center gap-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--rail-blue)]"
          >
            <OperatorLogo tocCode={operator.code} size="sm" priority />
            <span>{operator.name}</span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              ({operator.code})
            </span>
          </Link>
          {latestRun.trainClass ? (
            <Link
              href={`/train-class/${trainClassToSlug(latestRun.trainClass)}`}
              className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--rail-blue)]"
            >
              {latestRun.trainClass}
            </Link>
          ) : null}
        </div>

        <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
          {titlePrefix}
          {profile.originName} → {profile.destName}
        </h1>

        <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--text-muted)]">
          <span>
            <strong className="text-[var(--text-primary)]">
              {latestRun.serviceDate}
            </strong>
          </span>
          <span>·</span>
          <span>
            Scheduled {formatTimeHm(latestRun.scheduledDeparture)} to{" "}
            {formatTimeHm(latestRun.scheduledArrival)}
          </span>
          <StatusBadge
            delayMin={latestRun.delayMin}
            isCancelled={latestRun.isCancelled}
            isPartCancelled={latestRun.isPartCancelled}
            status={latestRun.status}
            latestDelayMin={latestStopDelay}
          />
          <DelayRepayBadge
            tier={latestRun.delayRepayTier}
            eligible={latestRun.delayRepayEligible}
            thresholdMin={operator.delayRepayMin}
            isCancelled={
              latestRun.isCancelled || latestRun.delayRepayTier === "cancelled"
            }
            isFuture={isFutureLatest}
            isRunning={isRunningLatest}
            isUnconfirmed={latestRun.status === "unconfirmed"}
          />
          {latestRun.delayRepayEligible && !isFutureLatest ? (
            <a
              href={operator.claimUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-[3px] bg-[var(--rail-blue)] px-3 py-0.5 text-xs font-semibold text-[var(--on-rail-blue)] hover:opacity-90"
            >
              Claim Delay Repay →
            </a>
          ) : null}
          {profile.routeSlug ? (
            <Link
              href={`/route/${profile.routeSlug}`}
              className="text-xs font-semibold text-[var(--rail-blue)] hover:underline"
            >
              View route stats →
            </Link>
          ) : null}
        </div>
        {isFutureLatest && isCancelledLatest ? (
          <p className="text-xs text-[var(--text-muted)]">
            Pre-cancelled ahead of departure: Delay Repay is claimed after
            travel, while advance timetable cancellations follow operator refund
            or rebooking rules.
          </p>
        ) : null}
        {latestRun.reasonText ? (
          <p className="text-sm text-[var(--signal-crimson)]">
            Reported cause: {latestRun.reasonText}
          </p>
        ) : null}
      </div>

      {/* Route Cadence & Peer Departures */}
      {routeTimetable ? (
        <section
          aria-label="Other trips and cadence on this route"
          className="space-y-4 rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--rail-blue)] bg-[var(--bg-surface)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
                {profile.originName} → {profile.destName} ·{" "}
                {routeTimetable.cadence.cadenceLabel}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {formatUkDateShort(routeTimetable.date, routeTimetable.todayUk)} ({routeTimetable.date}) ·{" "}
                {routeTimetable.totalOnDay}{" "}
                {routeTimetable.totalOnDay === 1 ? "service" : "services"}
                {routeTimetable.cadence.spanLabel
                  ? ` · ${routeTimetable.cadence.spanLabel}`
                  : ""}
                {routeTimetable.cadence.trainsPerHour != null
                  ? ` · ~${routeTimetable.cadence.trainsPerHour}/hr`
                  : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!routeTimetable.isToday ? (
                <Link
                  href={todayRouteTimetableHref}
                  className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--rail-blue)]"
                >
                  Today&apos;s departures →
                </Link>
              ) : null}
              <Link
                href={fullRouteTimetableHref}
                className="inline-flex min-h-9 items-center rounded-[3px] bg-[var(--rail-blue)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90"
              >
                All trips &amp; change date →
              </Link>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {routeTimetable.upcoming.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {routeTimetable.isToday ? "Upcoming from now" : "Scheduled departures"}
                </p>
                <ul className="divide-y divide-[var(--border-subtle)] rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)]">
                  {routeTimetable.upcoming.map((p) => {
                    const isCurrent = p.rid === routeTimetable.currentRid;
                    const until = routeTimetable.isToday
                      ? formatMinutesUntil(
                          p.scheduledDeparture,
                          new Date(routeTimetable.nowIso),
                        )
                      : null;
                    return (
                      <li
                        key={p.rid}
                        className={`flex items-center justify-between gap-3 px-3 py-2 text-xs ${
                          isCurrent ? "bg-[var(--rail-blue-tint)]" : ""
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Link
                            href={`/train/${encodeURIComponent(p.rid)}`}
                            className="font-mono font-semibold text-[var(--rail-blue)] hover:underline"
                          >
                            {formatTimeHm(p.scheduledDeparture)}
                          </Link>
                          <span className="truncate text-[var(--text-muted)]">
                            {p.operatorShortName}
                            {p.headcode ? ` · ${p.headcode}` : ""}
                            {until ? ` · ${until}` : ""}
                          </span>
                          {isCurrent ? (
                            <span className="rounded-[2px] border border-[var(--rail-blue)]/40 bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--rail-blue)]">
                              This train
                            </span>
                          ) : null}
                        </div>
                        <StatusBadge
                          delayMin={p.delayMin}
                          isCancelled={p.isCancelled}
                          isPartCancelled={p.isPartCancelled}
                          status={p.status}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            {routeTimetable.previous.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {routeTimetable.isToday
                    ? "Earlier today"
                    : `Services on ${routeTimetable.date}`}
                </p>
                <ul className="divide-y divide-[var(--border-subtle)] rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)]">
                  {routeTimetable.previous.map((p) => {
                    const isCurrent = p.rid === routeTimetable.currentRid;
                    return (
                      <li
                        key={p.rid}
                        className={`flex items-center justify-between gap-3 px-3 py-2 text-xs ${
                          isCurrent ? "bg-[var(--rail-blue-tint)]" : ""
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Link
                            href={`/train/${encodeURIComponent(p.rid)}`}
                            className="font-mono font-semibold text-[var(--rail-blue)] hover:underline"
                          >
                            {formatTimeHm(p.scheduledDeparture)}
                          </Link>
                          <span className="truncate text-[var(--text-muted)]">
                            {p.operatorShortName}
                            {p.headcode ? ` · ${p.headcode}` : ""}
                          </span>
                          {isCurrent ? (
                            <span className="rounded-[2px] border border-[var(--rail-blue)]/40 bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--rail-blue)]">
                              This train
                            </span>
                          ) : null}
                        </div>
                        <StatusBadge
                          delayMin={p.delayMin}
                          isCancelled={p.isCancelled}
                          isPartCancelled={p.isPartCancelled}
                          status={p.status}
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Summary KPIs */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <MetricCard
          label="PPM Reliability"
          value={`${historySummary.ppmPct.toFixed(1)}%`}
          tone={historySummary.ppmPct >= 85 ? "good" : "default"}
          barPct={historySummary.ppmPct}
          subtext={`${historySummary.onTime3mPct.toFixed(1)}% within 3m · ${historySummary.evaluatedRuns} concluded (${historySummary.cancelledRuns} full${historySummary.partCancelledRuns > 0 ? `, ${historySummary.partCancelledRuns} part` : ""})`}
        />
        <MetricCard
          label="Average Delay"
          value={`${historySummary.avgDelayMin.toFixed(1)} min`}
          tone={historySummary.avgDelayMin >= 5 ? "warn" : "default"}
          subtext={`Across recent runs of this timetable service`}
        />
        <MetricCard
          label="Journey Duration"
          value={formatDuration(
            latestRun.actualDurationMin ??
              partCancelledElapsedMin ??
              latestRun.scheduledDurationMin,
          )}
          subtext={
            latestRun.actualDurationMin == null && latestRun.isPartCancelled
              ? latestRun.scheduledDurationMin != null
                ? partCancelledElapsedMin != null
                  ? `Scheduled: ${formatDuration(latestRun.scheduledDurationMin)} (part-cancelled)`
                  : "Scheduled duration (part-cancelled)"
                : "Part-cancelled"
              : latestRun.scheduledDurationMin != null
                ? `Scheduled: ${formatDuration(latestRun.scheduledDurationMin)}`
                : undefined
          }
        />
        <MetricCard
          label="Train & Capacity"
          value={
            latestRun.carriageCount
              ? `${latestRun.carriageCount} carriages`
              : latestRun.trainClass ?? "-"
          }
          tone={formationDelta?.status === "short" ? "warn" : "default"}
          subtext={[
            formationDelta?.status === "short"
              ? `Short-formed (30d median: ${formationDelta.usualCarriages})`
              : formationDelta?.status === "strengthened"
                ? `Strengthened (30d median: ${formationDelta.usualCarriages})`
                : null,
            latestRun.totalSeats
              ? `${latestRun.totalSeats.toLocaleString()} seats`
              : null,
            latestRun.trainClass,
          ]
            .filter(Boolean)
            .join(" · ") || "Formation details pending"}
        />
      </section>

      {/* Live Loading if reported */}
      {latestRun.liveLoadingPct != null &&
      latestRun.status !== "completed" &&
      !latestRun.isCancelled ? (
        <section className="space-y-4 border-y border-[var(--border-subtle)] py-5">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-serif text-lg font-semibold">
              Live Passenger Crowding
            </h2>
            <span className="font-mono text-sm font-semibold tabular-nums text-[var(--live-ink)]">
              {latestRun.liveLoadingPct}% live
            </span>
          </div>
          <TrainSilhouette
            coaches={latestRun.liveLoadingCoaches}
            overallPct={latestRun.liveLoadingPct}
            carriageCount={latestRun.carriageCount}
          />
        </section>
      ) : null}

      {/* Station-by-station crowding captured across all calling points */}
      {stops.some(
        (s) =>
          s.loadingPct != null ||
          (s.coachLoadings != null && s.coachLoadings.length > 0),
      ) ? (
        <section className="space-y-3 border-b border-[var(--border-subtle)] pb-5">
          <h2 className="font-serif text-lg font-semibold tracking-tight">
            Station-by-station crowding
          </h2>
          <TrainStopProgression
            defaultScope="all"
            stops={stops.map((s, idx) => {
              const coaches =
                s.coachLoadings && s.coachLoadings.length > 0
                  ? s.coachLoadings.map((pct, cIdx) => ({
                      coachNumber: s.coachLabels?.[cIdx] ?? String(cIdx + 1),
                      loadingPct: pct,
                    }))
                  : [];
              return {
                stopSeq: s.stopSeq,
                tiploc: s.tiploc,
                crs: s.crs,
                stationName: s.stationName,
                scheduledTime: s.scheduledDep ?? s.scheduledArr,
                actualTime: s.actualDep ?? s.actualArr,
                isCancelled: s.isCancelled,
                loadingPct: s.loadingPct,
                typicalPct: null,
                coaches,
                typicalCoaches: [],
                isTrainOrigin: idx === 0,
                isTrainDest: idx === stops.length - 1,
                isOrigin: idx === 0,
                isDest: idx === stops.length - 1,
                isLatestLive: false,
                inUserSegment: true,
              };
            })}
          />
        </section>
      ) : null}

      {/* Calling points */}
      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Calling Points &amp; Timings ({latestRun.serviceDate})
        </h2>
        <TrainStopsTable
          stops={stops}
          runStatus={latestRun.status}
          nowIso={routeTimetable?.nowIso ?? new Date().toISOString()}
        />
      </section>

      <AdSlot id="train-mid" placement="mid" />

      {/* Multi-day history */}
      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Recent Run History for This Daily Service
        </h2>
        <div className="overflow-hidden rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)]">
          <ul className="divide-y divide-[var(--border-subtle)]">
            {history.map((h) => (
              <li
                key={h.rid}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-sm"
              >
                <div className="flex items-center gap-3">
                  <Link
                    href={`/train/${encodeURIComponent(h.rid)}`}
                    className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline"
                  >
                    {h.serviceDate}
                  </Link>
                  <span className="text-xs text-[var(--text-muted)]">
                    {h.trainClass ?? "-"}
                    {h.carriageCount ? ` · ${h.carriageCount} carriages` : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <StatusBadge
                    delayMin={h.delayMin}
                    isCancelled={h.isCancelled}
                    isPartCancelled={h.isPartCancelled}
                    status={h.status}
                  />
                  <DelayRepayBadge
                    tier={h.delayRepayTier}
                    eligible={h.delayRepayEligible}
                    isCancelled={
                      h.isCancelled || h.delayRepayTier === "cancelled"
                    }
                    isFuture={isFutureService(h.serviceDate, h.scheduledDeparture)}
                    isRunning={h.status === "running"}
                    isUnconfirmed={h.status === "unconfirmed"}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Progressive Disclosure: Enthusiast & Operational Details */}
      <TechnicalDetails
        title="Operational, unit & fault details"
        badge={
          consistDefects.length > 0
            ? `${consistDefects.length} logged fault(s)`
            : undefined
        }
        items={[
          { label: "Headcode", value: profile.headcode ?? "-", mono: true },
          { label: "Timetable UID", value: profile.uid, mono: true },
          { label: "Run ID (RID)", value: latestRun.rid, mono: true },
          {
            label: "Darwin Reason Code",
            value:
              latestRun.reasonCode != null ? String(latestRun.reasonCode) : "-",
            mono: true,
          },
          { label: "Fleet ID", value: latestRun.fleetId ?? "-", mono: true },
          {
            label: "Unit Number(s)",
            value:
              latestRun.unitNumbers.length > 0
                ? latestRun.unitNumbers.join(" + ")
                : "-",
            mono: true,
          },
          {
            label: "Train Length",
            value: formatLengthMeters(latestRun.totalLengthMm),
          },
          {
            label: "Total Weight",
            value: latestRun.totalWeightTonnes
              ? `${latestRun.totalWeightTonnes} t`
              : "-",
          },
          {
            label: "Max Speed",
            value: latestRun.maxSpeedMph ? `${latestRun.maxSpeedMph} mph` : "-",
          },
        ]}
      >
        {consistDefects.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
              WebGemini Vehicle Defect Log
            </p>
            {consistDefects.length > 30 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Showing 30 of {consistDefects.length.toLocaleString()} open
                WebGemini defect entries (operators vary on closing historical
                backlog items).
              </p>
            ) : null}
            <ul className="space-y-2 text-xs">
              {consistDefects.slice(0, 30).map((d, idx) => (
                <li
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-2.5"
                >
                  <span>
                    {d.code ? (
                      <span className="mr-2 font-mono font-semibold">
                        {d.code}
                      </span>
                    ) : null}
                    {d.description ?? "Logged vehicle defect"}
                  </span>
                  {d.status ? (
                    <span className="font-medium text-[var(--text-muted)]">
                      {d.status}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </TechnicalDetails>
    </div>
  );
}
