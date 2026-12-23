import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { CrowdingLegendPopover } from "@/components/CrowdingLegendPopover";
import { LazyStationTimetable } from "@/components/LazyStationTimetable";
import { PinButton } from "@/components/PinButton";
import { RecordVisit } from "@/components/RecordVisit";
import { StationCrowdingView } from "@/components/StationCrowdingView";
import { getStationBoard, type BoardType } from "@/lib/queries/board";
import {
  getStationCrowdingDetail,
  getStationLiveCrowding,
} from "@/lib/queries/crowding";
import { parseTimeWindow } from "@/lib/queries/leaderboards";
import { getStationProfile } from "@/lib/queries/profiles";
import { parseDateParam } from "@/lib/rail/cadence";
import { getTodayUkDateStr } from "@/lib/rail/operators";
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

  const boardType: BoardType = type === "arrivals" ? "arrivals" : "departures";
  const validDate = parseDateParam(rawDate);
  const window = parseTimeWindow(rawWindow);
  const needsBoardSsr = Boolean(type || validDate);

  const [stationLive, stationDetail, board, profile] = await Promise.all([
    getStationLiveCrowding({
      stationQuery: code,
      date: validDate ?? null,
      atTime: rawAt ?? null,
      limit: 12,
    }),
    getStationCrowdingDetail({ stationQuery: code }),
    needsBoardSsr
      ? getStationBoard({ stationCode: code, date: validDate, boardType })
      : Promise.resolve(null),
    getStationProfile(code, window),
  ]);

  if (!profile) notFound();

  const { station, summary } = profile;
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
        name: station.name,
        item: absoluteUrl(`/station/${station.code}`),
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
          code: station.code,
          name: station.name,
        }}
      />

      <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="flex items-center gap-2.5">
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {station.name}
          </h1>
          {station.crs ? <span className="crs-plate">{station.crs}</span> : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <CrowdingLegendPopover />
          <PinButton
            item={{
              kind: "station",
              code: station.code,
              name: station.name,
            }}
          />
        </div>
      </div>

      {/* Station-Only Aggregate Busyness & Clean Departures */}
      {stationLive ? (
        <StationCrowdingView
          stationLive={stationLive}
          stationDetail={stationDetail}
        />
      ) : null}

      <AdSlot id="station-mid" placement="mid" />

      {/* Progressive Disclosure: Truly Lazy-Loaded Full Timetable Board & Reliability Stats */}
      <LazyStationTimetable
        stationCode={station.code}
        boardType={boardType}
        selectedDate={effectiveDate}
        todayUk={todayUk}
        windowParam={rawWindow ? window : undefined}
        initialBoard={board}
        initialProfile={needsBoardSsr ? profile : null}
        defaultOpen={needsBoardSsr}
        summaryText={`Full departures, arrivals & reliability (${summary.avgCallsPerDay} trains/day · ${summary.avgDelayMin.toFixed(1)}m mean delay)`}
      />
    </div>
  );
}
