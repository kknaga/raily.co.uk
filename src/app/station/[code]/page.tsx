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
import { absoluteUrl, buildSocialMetadata, serializeJsonLd } from "@/lib/seo";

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
  const title = `${profile.station.name} (${codeLabel}) Station Crowding & Departures`;
  const description = `${profile.station.name} station busyness by time of day, day of week, and season, plus upcoming departures.`;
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

async function StationCrowdingSection({
  code,
  validDate,
  rawAt,
}: {
  code: string;
  validDate: string | null;
  rawAt: string | null;
}) {
  const [stationLive, stationDetail] = await Promise.all([
    getStationLiveCrowding({
      stationQuery: code,
      date: validDate,
      atTime: rawAt,
      limit: 12,
    }),
    getStationCrowdingDetail({ stationQuery: code }),
  ]);

  if (!stationLive) return null;

  return (
    <StationCrowdingView
      stationLive={stationLive}
      stationDetail={stationDetail}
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
  }>;
}) {
  const [{ code }, { type, date: rawDate, at: rawAt, window: rawWindow }] =
    await Promise.all([params, searchParams]);

  const resolved = resolveStationByCode(code);
  if (!resolved) notFound();

  const boardType: BoardType = type === "arrivals" ? "arrivals" : "departures";
  const validDate = parseDateParam(rawDate);
  const window = parseTimeWindow(rawWindow);
  const needsBoardSsr = Boolean(type || validDate);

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
        />
      </Suspense>
    </div>
  );
}
