import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { crowdingColorVars } from "@/components/CarriageStrip";
import { RouteLeaderboardTable } from "@/components/LeaderboardTables";
import { MetricCard } from "@/components/MetricCard";
import { PinButton } from "@/components/PinButton";
import { StationBoardExplorer } from "@/components/StationBoardExplorer";
import { TechnicalDetails } from "@/components/TechnicalDetails";
import { TimetableDateBar } from "@/components/TimetableDateBar";
import { WindowTabs } from "@/components/WindowTabs";
import { getStationBoard, type BoardType } from "@/lib/queries/board";
import { getStationCrowdingSummary } from "@/lib/queries/crowding";
import { getArchiveCoverage, parseTimeWindow } from "@/lib/queries/leaderboards";
import { getStationProfile } from "@/lib/queries/profiles";
import { parseDateParam } from "@/lib/rail/cadence";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ type?: string; date?: string; window?: string }>;
}): Promise<Metadata> {
  const [{ code }, { type, date, window: rawWindow }] = await Promise.all([
    params,
    searchParams,
  ]);
  const profile = await getStationProfile(code, "30d");
  if (!profile) return { title: "Station Not Found" };

  const codeLabel = profile.station.crs ?? profile.station.tiploc;
  const title = `${profile.station.name} (${codeLabel}) Live Departures & Delays`;
  const description = `${profile.station.name} live departures, platforms, formations, ${profile.summary.avgCallsPerDay} trains/day, and ${profile.summary.avgDelayMin}m mean delay.`;
  const canonical = `/station/${codeLabel}`;
  const shouldNoindex =
    Boolean(type || date || rawWindow) ||
    !profile.station.crs ||
    profile.summary.totalCalls === 0;

  return {
    title,
    description,
    ...(shouldNoindex ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical },
    ...buildSocialMetadata({ title, description, url: canonical }),
  };
}

export default async function StationProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ type?: string; date?: string; window?: string }>;
}) {
  const [{ code }, { type, date: rawDate, window: rawWindow }] = await Promise.all([
    params,
    searchParams,
  ]);

  const boardType: BoardType = type === "arrivals" ? "arrivals" : "departures";
  const validDate = parseDateParam(rawDate);
  const window = parseTimeWindow(rawWindow);

  const [board, profile, archiveCoverage, stationCrowding] = await Promise.all([
    getStationBoard({ stationCode: code, date: validDate, boardType }),
    getStationProfile(code, window),
    getArchiveCoverage(),
    getStationCrowdingSummary(code),
  ]);

  if (!board || !profile) notFound();

  const { station, summary, routes } = profile;
  const basePath = `/station/${encodeURIComponent(station.code)}`;

  const buildTypeHref = (nextType: BoardType) => {
    const sp = new URLSearchParams();
    sp.set("type", nextType);
    if (validDate) sp.set("date", validDate);
    if (rawWindow) sp.set("window", window);
    return `${basePath}?${sp.toString()}`;
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
              {station.name}
            </h1>
            {station.crs ? (
              <span className="crs-plate">{station.crs}</span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <PinButton
            item={{
              kind: "station",
              code: station.code,
              name: station.name,
            }}
          />

          <div
            role="group"
            aria-label="Board direction"
            className="inline-flex rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            <Link
              rel="nofollow"
              href={buildTypeHref("departures")}
              aria-current={boardType === "departures" ? "page" : undefined}
              className={
                boardType === "departures"
                  ? "inline-flex min-h-9 items-center rounded-[2px] bg-[var(--rail-blue)] px-3 text-xs font-semibold text-[var(--on-rail-blue)] sm:min-h-7"
                  : "inline-flex min-h-9 items-center rounded-[2px] px-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:min-h-7"
              }
            >
              Departures
            </Link>
            <Link
              rel="nofollow"
              href={buildTypeHref("arrivals")}
              aria-current={boardType === "arrivals" ? "page" : undefined}
              className={
                boardType === "arrivals"
                  ? "inline-flex min-h-9 items-center rounded-[2px] bg-[var(--rail-blue)] px-3 text-xs font-semibold text-[var(--on-rail-blue)] sm:min-h-7"
                  : "inline-flex min-h-9 items-center rounded-[2px] px-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:min-h-7"
              }
            >
              Arrivals
            </Link>
          </div>
        </div>
      </div>

      {/* Station Crowding (TfL Live / NUMBAT 2025 / Observed) */}
      {stationCrowding.livePct != null || stationCrowding.hourlyCurve.length > 0 ? (
        <section
          aria-label="Station crowding"
          className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
                {station.name} Station Crowding
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {stationCrowding.livePct != null
                  ? `Live station busyness: ${stationCrowding.livePct}% of baseline${
                      stationCrowding.liveUpdatedLabel
                        ? ` (${stationCrowding.liveUpdatedLabel})`
                        : ""
                    }`
                  : stationCrowding.typicalNowPct != null
                    ? `Typical busyness now: ${stationCrowding.typicalNowPct}%`
                    : "Typical hourly busyness"}
                {stationCrowding.amPeakBand
                  ? ` · AM peak ${stationCrowding.amPeakBand}`
                  : ""}
                {stationCrowding.pmPeakBand
                  ? ` · PM peak ${stationCrowding.pmPeakBand}`
                  : ""}
              </p>
            </div>
            {stationCrowding.livePct != null ? (
              <span
                className={`rounded-[2px] border px-2.5 py-1 font-mono text-xs font-semibold tabular-nums ${
                  crowdingColorVars(stationCrowding.livePct).tint
                } ${crowdingColorVars(stationCrowding.livePct).text}`}
              >
                {stationCrowding.livePct}% live
              </span>
            ) : null}
          </div>

          {stationCrowding.hourlyCurve.length > 0 ? (
            <div className="no-scrollbar flex items-end gap-1 overflow-x-auto rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-3">
              {stationCrowding.hourlyCurve.map((pt) => {
                const tone = crowdingColorVars(pt.pct);
                return (
                  <div
                    key={pt.hour}
                    className="flex min-w-[24px] flex-1 flex-col items-center"
                    title={`${pt.label}: ${pt.pct}%`}
                  >
                    <span className="font-mono text-[9px] tabular-nums text-[var(--text-muted)]">
                      {pt.pct}%
                    </span>
                    <div className="mt-1 flex h-12 w-3 items-end overflow-hidden rounded-[1px] bg-[var(--bg-subtle)]">
                      <div
                        className={`w-full ${tone.bar}`}
                        style={{ height: `${Math.max(4, pt.pct)}%` }}
                      />
                    </div>
                    <span className="mt-1 font-mono text-[9px] text-[var(--text-muted)]">
                      {pt.label.slice(0, 2)}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Section 1: Live Departure / Arrival Board */}
      <section aria-label={`Station ${boardType}`} className="space-y-4">
        <TimetableDateBar
          basePath={basePath}
          selectedDate={board.selectedDate}
          todayUk={board.todayUk}
          preservedParams={{
            type: boardType,
            window: rawWindow ? window : undefined,
          }}
        />
        <StationBoardExplorer
          key={`${board.station.code}-${board.boardType}-${board.selectedDate}`}
          board={board}
        />
      </section>

      {/* Section 2: Station Summary KPIs */}
      <section aria-label="Station summary" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-xl font-semibold tracking-tight">
            Station Summary
          </h2>
          <WindowTabs
            basePath={basePath}
            current={window}
            archiveCoverage={archiveCoverage}
          />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <MetricCard
            label="Trains / day"
            value={summary.avgCallsPerDay.toLocaleString()}
            subtext={`${summary.totalCalls.toLocaleString()} calls in window`}
          />
          <MetricCard
            label="Starting / terminating"
            value={`${summary.originCount.toLocaleString()} / ${summary.destCount.toLocaleString()}`}
            subtext="Origin starts / destination arrivals"
          />
          <MetricCard
            label="Mean delay"
            value={`${summary.avgDelayMin.toFixed(1)} min`}
            tone={summary.avgDelayMin >= 5 ? "warn" : "default"}
            subtext="Measured across calling services"
          />
          <MetricCard
            label="Cancelled"
            value={`${summary.cancelRatePct.toFixed(1)}%`}
            tone={summary.cancelRatePct >= 5 ? "bad" : "default"}
            barPct={summary.cancelRatePct}
            subtext={`${summary.cancelledCalls.toLocaleString()} cancelled calls`}
          />
        </div>
      </section>

      <AdSlot id="station-mid" placement="mid" />

      {/* Section 3: Direct Routes & Technical Details */}
      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Direct Routes
        </h2>
        <RouteLeaderboardTable
          caption={`Direct routes serving ${station.name}`}
          rows={routes}
          mode="delays"
        />
      </section>

      <TechnicalDetails
        title="Station reference codes"
        items={[
          { label: "National Rail CRS", value: station.crs ?? "-", mono: true },
          {
            label: "Operational TIPLOC(s)",
            value: station.tiplocs.join(", "),
            mono: true,
          },
        ]}
      />
    </div>
  );
}
