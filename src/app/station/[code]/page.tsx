import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { CrowdingLegendPopover } from "@/components/CrowdingLegendPopover";
import { LazyStationTimetable } from "@/components/LazyStationTimetable";
import {
  StationCrowdingBodySkeleton,
  StationTimetableToggleSkeleton,
} from "@/components/PageSkeletons";
import { PinButton } from "@/components/PinButton";
import { RecordVisit } from "@/components/RecordVisit";
import { StationCrowdingView } from "@/components/StationCrowdingView";
import { getStationBoard, type BoardType } from "@/lib/queries/board";
import {
  getStationCrowdingDetail,
  getStationLiveCrowding,
} from "@/lib/queries/crowding";
import { parseTimeWindow, type TimeWindow } from "@/lib/queries/leaderboards";
import { getStationProfile } from "@/lib/queries/profiles";
import { parseDateParam } from "@/lib/rail/cadence";
import { getTodayUkDateStr } from "@/lib/rail/operators";
import { resolveStationByCode } from "@/lib/rail/stations";
import {
  absoluteUrl,
  buildSocialMetadata,
  formatStationSeoTitle,
  serializeJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{
    type?: string;
    date?: string;
    window?: string;
    view?: string;
    wm?: string;
    day?: string;
    cmp?: string;
    dow?: string;
    timeBand?: string;
    year?: string;
    bf?: string;
    bq?: string;
  }>;
}): Promise<Metadata> {
  const [
    { code },
    {
      type,
      date,
      window: rawWindow,
      view,
      wm,
      day,
      cmp,
      dow,
      timeBand,
      year,
      bf,
      bq,
    },
  ] = await Promise.all([params, searchParams]);
  const profile = await getStationProfile(code, "30d");
  if (!profile) return { title: "Station Not Found" };

  const codeLabel = profile.station.crs ?? profile.station.tiploc;
  const title = formatStationSeoTitle(profile.station.name, codeLabel);
  const description = `${profile.station.name} station busyness by time of day, day of week, and season, plus upcoming departures.`;
  const canonical = `/station/${codeLabel}`;
  const shouldNoindex =
    Boolean(
      type ||
        date ||
        rawWindow ||
        view ||
        wm ||
        day ||
        cmp ||
        dow ||
        timeBand ||
        year ||
        bf ||
        bq?.trim(),
    ) ||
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

function parseDowInt(raw?: string): number | null {
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n >= 0 && n <= 6 ? n : null;
}

async function StationCrowdingSection({
  code,
  validDate,
  rawAt,
  initialView,
  initialWeekMode,
  initialDayDow,
  initialCompareDow,
  initialDow,
  initialTimeBand,
  initialYear,
}: {
  code: string;
  validDate: string | null;
  rawAt: string | null;
  initialView?: "day" | "week" | "year";
  initialWeekMode?: "bars" | "overlay" | "panels";
  initialDayDow?: number | null;
  initialCompareDow?: number | null;
  initialDow?: string;
  initialTimeBand?: string;
  initialYear?: string;
}) {
  const [stationLive, stationDetail] = await Promise.all([
    getStationLiveCrowding({
      stationQuery: code,
      date: validDate,
      atTime: rawAt,
      limit: 12,
    }),
    getStationCrowdingDetail({
      stationQuery: code,
      dow: initialDow || "all",
      timeBand: initialTimeBand || "all",
      month: initialYear || "all",
    }),
  ]);

  if (!stationLive) return null;

  return (
    <StationCrowdingView
      stationLive={stationLive}
      stationDetail={stationDetail}
      initialView={initialView}
      initialWeekMode={initialWeekMode}
      initialDayDow={initialDayDow}
      initialCompareDow={initialCompareDow}
      initialDow={initialDow}
      initialTimeBand={initialTimeBand}
      initialYear={initialYear}
    />
  );
}

async function StationTimetableSection({
  code,
  stationCode,
  boardType,
  validDate,
  effectiveDate,
  todayUk,
  window,
  rawWindow,
  needsBoardSsr,
  initialBoardFilter,
  initialBoardQuery,
}: {
  code: string;
  stationCode: string;
  boardType: BoardType;
  validDate: string | null;
  effectiveDate: string;
  todayUk: string;
  window: TimeWindow;
  rawWindow?: string;
  needsBoardSsr: boolean;
  initialBoardFilter?: string;
  initialBoardQuery?: string;
}) {
  const [board, profile] = await Promise.all([
    needsBoardSsr
      ? getStationBoard({ stationCode: code, date: validDate, boardType })
      : Promise.resolve(null),
    getStationProfile(code, window),
  ]);

  if (!profile) return null;

  const { station, summary } = profile;

  return (
    <LazyStationTimetable
      stationCode={station.code ?? stationCode}
      boardType={boardType}
      selectedDate={effectiveDate}
      todayUk={todayUk}
      windowParam={rawWindow ? window : undefined}
      initialBoard={board}
      initialProfile={needsBoardSsr ? profile : null}
      defaultOpen={needsBoardSsr}
      initialBoardFilter={initialBoardFilter}
      initialBoardQuery={initialBoardQuery}
      summaryText={`Full departures, arrivals & reliability (${summary.avgCallsPerDay} trains/day · ${summary.avgDelayMin.toFixed(1)}m mean delay)`}
    />
  );
}

export default async function StationProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{
    type?: string;
    date?: string;
    at?: string;
    window?: string;
    view?: string;
    wm?: string;
    day?: string;
    cmp?: string;
    dow?: string;
    timeBand?: string;
    year?: string;
    bf?: string;
    bq?: string;
  }>;
}) {
  const [
    { code },
    {
      type,
      date: rawDate,
      at: rawAt,
      window: rawWindow,
      view: rawView,
      wm: rawWm,
      day: rawDay,
      cmp: rawCmp,
      dow: rawDow,
      timeBand: rawTimeBand,
      year: rawYear,
      bf: rawBf,
      bq: rawBq,
    },
  ] = await Promise.all([params, searchParams]);

  const resolved = resolveStationByCode(code);
  if (!resolved) notFound();

  const boardType: BoardType = type === "arrivals" ? "arrivals" : "departures";
  const validDate = parseDateParam(rawDate);
  const window = parseTimeWindow(rawWindow);
  const initialBoardFilter = rawBf?.trim() || undefined;
  const initialBoardQuery = rawBq?.trim() || "";
  const needsBoardSsr = Boolean(
    type || validDate || initialBoardFilter || initialBoardQuery,
  );

  const initialView: "day" | "week" | "year" =
    rawView === "week" || rawView === "year" ? rawView : "day";
  const initialWeekMode: "bars" | "overlay" | "panels" =
    rawWm === "overlay" || rawWm === "panels" ? rawWm : "bars";
  const initialDayDow = parseDowInt(rawDay);
  const initialCompareDow = parseDowInt(rawCmp);
  const initialDow = rawDow?.trim() || "all";
  const initialTimeBand = rawTimeBand?.trim() || "all";
  const initialYear = rawYear?.trim() || "all";

  if (!resolved.known) {
    const profileCheck = await getStationProfile(code, window);
    if (!profileCheck) notFound();
  }

  const stationCode = resolved.crs ?? resolved.tiploc;
  const stationName = resolved.name;
  const todayUk = getTodayUkDateStr();
  const effectiveDate = validDate ?? todayUk;

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "raily.co.uk",
        item: absoluteUrl("/"),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Stations",
        item: absoluteUrl("/reliability?tab=stations"),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: stationName,
        item: absoluteUrl(`/station/${stationCode}`),
      },
    ],
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbLd) }}
      />
      <RecordVisit
        item={{
          kind: "station",
          code: stationCode,
          name: stationName,
        }}
      />

      <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="flex items-center gap-2.5">
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {stationName}
          </h1>
          {resolved.crs ? <span className="crs-plate">{resolved.crs}</span> : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <CrowdingLegendPopover />
          <PinButton
            item={{
              kind: "station",
              code: stationCode,
              name: stationName,
            }}
          />
        </div>
      </div>

      {/* Station-Only Aggregate Busyness & Clean Departures */}
      <Suspense
        key={`crowding:${code}:${validDate ?? ""}:${rawAt ?? ""}`}
        fallback={<StationCrowdingBodySkeleton />}
      >
        <StationCrowdingSection
          code={code}
          validDate={validDate ?? null}
          rawAt={rawAt ?? null}
          initialView={initialView}
          initialWeekMode={initialWeekMode}
          initialDayDow={initialDayDow}
          initialCompareDow={initialCompareDow}
          initialDow={initialDow}
          initialTimeBand={initialTimeBand}
          initialYear={initialYear}
        />
      </Suspense>

      <AdSlot id="station-mid" placement="mid" />

      {/* Progressive Disclosure: Truly Lazy-Loaded Full Timetable Board & Reliability Stats */}
      <Suspense
        key={`timetable:${code}:${boardType}:${effectiveDate}:${window}`}
        fallback={<StationTimetableToggleSkeleton />}
      >
        <StationTimetableSection
          code={code}
          stationCode={stationCode}
          boardType={boardType}
          validDate={validDate ?? null}
          effectiveDate={effectiveDate}
          todayUk={todayUk}
          window={window}
          rawWindow={rawWindow}
          needsBoardSsr={needsBoardSsr}
          initialBoardFilter={initialBoardFilter}
          initialBoardQuery={initialBoardQuery}
        />
      </Suspense>
    </div>
  );
}
