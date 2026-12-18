import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { CorridorCrowdingExplorer } from "@/components/CorridorCrowdingExplorer";
import { RouteLeaderboardTable } from "@/components/LeaderboardTables";
import { MetricCard } from "@/components/MetricCard";
import { PinButton } from "@/components/PinButton";
import { RecordVisit } from "@/components/RecordVisit";
import { StationBoardExplorer } from "@/components/StationBoardExplorer";
import { TechnicalDetails } from "@/components/TechnicalDetails";
import { TimetableDateBar } from "@/components/TimetableDateBar";
import { WindowTabs } from "@/components/WindowTabs";
import { getStationBoard, type BoardType } from "@/lib/queries/board";
import { getStationLiveCrowding } from "@/lib/queries/crowding";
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
  const title = `${profile.station.name} (${codeLabel}) Train Crowding & Departures`;
  const description = `${profile.station.name} live train and carriage crowding, hourly station busyness, and departures.`;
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

  const [stationLive, board, profile, archiveCoverage] = await Promise.all([
    getStationLiveCrowding({ stationQuery: code, limit: 18 }),
    getStationBoard({ stationCode: code, date: validDate, boardType }),
    getStationProfile(code, window),
    getArchiveCoverage(),
  ]);

  if (!board || !profile) notFound();

  const { station, summary, routes } = profile;
  const stationCrowding = stationLive?.stationCrowding ?? null;
  const basePath = `/station/${encodeURIComponent(station.code)}`;

  const buildTypeHref = (nextType: BoardType) => {
    const sp = new URLSearchParams();
    sp.set("type", nextType);
    if (validDate) sp.set("date", validDate);
    if (rawWindow) sp.set("window", window);
    return `${basePath}?${sp.toString()}`;
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <RecordVisit
        item={{
          kind: "station",
          code: station.code,
          name: station.name,
        }}
      />

      <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          {station.name}
        </h1>

        <PinButton
          item={{
            kind: "station",
            code: station.code,
            name: station.name,
          }}
        />
      </div>

      {/* Live & Upcoming Departures with Monochrome Train Silhouettes */}
      {stationLive ? (
        <CorridorCrowdingExplorer
          initialLive={stationLive}
          initialHistory={null}
          showDestination
        />
      ) : null}

      {/* Station Hourly Crowding Curve (monochrome, progressive disclosure clean) */}
      {stationCrowding && stationCrowding.hourlyCurve.length > 0 ? (
        <section
          aria-label="Station crowding by hour"
          className="space-y-3 border-t border-[var(--border-subtle)] pt-8"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-medium text-[var(--text-primary)]">
              Station crowding by hour
            </h2>
            {stationCrowding.livePct != null ? (
              <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                {stationCrowding.livePct}% live
              </span>
            ) : null}
          </div>

          <div className="no-scrollbar flex items-end gap-1 overflow-x-auto pb-1">
            {stationCrowding.hourlyCurve.map((pt) => (
              <div
                key={pt.hour}
                className="flex min-w-[20px] flex-1 flex-col items-center"
                title={`${pt.label}: ${pt.pct}%`}
              >
                <span className="font-mono text-[9px] tabular-nums text-[var(--text-muted)]">
                  {pt.pct}
                </span>
                <div className="mt-1 flex h-14 w-2.5 items-end overflow-hidden rounded-[1px] bg-[var(--train-track)]">
                  <div
                    className="w-full bg-[var(--train-ink)]"
                    style={{
                      height: pt.pct === 0 ? "0%" : `${Math.max(4, pt.pct)}%`,
                    }}
                  />
                </div>
                <span className="mt-1 font-mono text-[9px] text-[var(--text-muted)]">
                  {pt.hour % 3 === 0 ? pt.hour : ""}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <AdSlot id="station-mid" placement="mid" />

      {/* Progressive Disclosure: Full Timetable Board & Reliability Stats */}
      <details className="border-t border-[var(--border-subtle)] pt-5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2 text-xs font-medium text-[var(--text-muted)] select-none hover:text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
          <span>
            Full departures, arrivals &amp; reliability ({summary.avgCallsPerDay} trains/day · {summary.avgDelayMin.toFixed(1)}m mean delay)
          </span>
          <span>Show ▾</span>
        </summary>

        <div className="mt-6 space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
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
                    ? "inline-flex min-h-9 items-center rounded-[2px] bg-[var(--train-ink)] px-3 text-xs font-semibold text-[var(--bg-page)] sm:min-h-7"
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
                    ? "inline-flex min-h-9 items-center rounded-[2px] bg-[var(--train-ink)] px-3 text-xs font-semibold text-[var(--bg-page)] sm:min-h-7"
                    : "inline-flex min-h-9 items-center rounded-[2px] px-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:min-h-7"
                }
              >
                Arrivals
              </Link>
            </div>

            <WindowTabs
              basePath={basePath}
              current={window}
              archiveCoverage={archiveCoverage}
            />
          </div>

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

          <section className="space-y-4">
            <h2 className="font-serif text-lg font-semibold tracking-tight">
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
      </details>
    </div>
  );
}
