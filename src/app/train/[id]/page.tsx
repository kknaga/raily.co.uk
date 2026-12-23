import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { CrowdingLegendPopover } from "@/components/CrowdingLegendPopover";
import { OperatorLogo } from "@/components/OperatorLogo";
import { RecordVisit } from "@/components/RecordVisit";
import { SaveTripButton } from "@/components/SaveTripButton";
import { TechnicalDetails } from "@/components/TechnicalDetails";
import { TripLiveAndHistoryView } from "@/components/TripLiveAndHistoryView";
import { formatLengthMeters, formatTimeHm, trainClassToSlug } from "@/lib/format";
import { getLiveTripByRidOrUid } from "@/lib/queries/live-trips";
import { getTrainProfile } from "@/lib/queries/profiles";
import { getTripCrowdingHistory } from "@/lib/queries/trip-history";
import { formatUkDateShort } from "@/lib/rail/cadence";
import { getTodayUkDateStr, isFutureService } from "@/lib/rail/operators";
import { buildCorridorSlug } from "@/lib/saved-rail";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const TRAIN_PROFILE_TTL_MS = 120_000;
const TRIP_HISTORY_TTL_MS = 300_000;
const MAX_CACHE_ENTRIES = 500;

function getServerNowMs(): number {
  return Date.now();
}

type CacheBox<T> = { value: T; expiresAt: number };
const gTrain = globalThis as unknown as {
  __railyTrainProfileCache?: Map<string, CacheBox<Awaited<ReturnType<typeof getTrainProfile>>>>;
  __railyTripHistoryCache?: Map<string, CacheBox<Awaited<ReturnType<typeof getTripCrowdingHistory>>>>;
};

function pruneMap<T>(map: Map<string, CacheBox<T>>) {
  if (map.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of map) {
    if (v.expiresAt <= now) map.delete(k);
  }
  while (map.size > MAX_CACHE_ENTRIES) {
    const first = map.keys().next().value;
    if (first === undefined) break;
    map.delete(first);
  }
}

async function getCachedTrainProfile(
  id: string,
): Promise<Awaited<ReturnType<typeof getTrainProfile>>> {
  const map = (gTrain.__railyTrainProfileCache ||= new Map());
  const now = Date.now();
  const hit = map.get(id);
  if (hit && hit.expiresAt > now) return hit.value;
  const value = await getTrainProfile(id);
  pruneMap(map);
  map.set(id, { value, expiresAt: now + TRAIN_PROFILE_TTL_MS });
  return value;
}

async function getCachedTripHistory(
  args: Parameters<typeof getTripCrowdingHistory>[0],
): Promise<Awaited<ReturnType<typeof getTripCrowdingHistory>>> {
  const map = (gTrain.__railyTripHistoryCache ||= new Map());
  const key = `${args.uid}|${args.fromCode}|${args.toCode}|${args.depTimeHm}`;
  const now = Date.now();
  const hit = map.get(key);
  if (hit && hit.expiresAt > now) return hit.value;
  const value = await getTripCrowdingHistory(args);
  pruneMap(map);
  map.set(key, { value, expiresAt: now + TRIP_HISTORY_TTL_MS });
  return value;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const profile = await getCachedTrainProfile(id);
  if (!profile) return { title: "Train Service Not Found" };

  const depTime = formatTimeHm(profile.latestRun.scheduledDeparture);
  const label = depTime !== "-" ? `${depTime} ` : "";
  const title = `${label}${profile.originName} to ${profile.destName} Live & History`;
  const description = `${profile.operator.name} service from ${profile.originName} to ${profile.destName}: live carriage crowding, train location, and historical per-carriage trends.`;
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
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string; tab?: string }>;
}) {
  const [{ id }, { from: rawFrom, to: rawTo, tab: rawTab }] = await Promise.all([
    params,
    searchParams,
  ]);

  const profile = await getCachedTrainProfile(id);
  if (!profile) notFound();

  const fromCode = rawFrom?.trim() || profile.originCrs || profile.originTiploc;
  const toCode = rawTo?.trim() || profile.destCrs || profile.destTiploc;

  const [liveTrip, tripHistory] = await Promise.all([
    getLiveTripByRidOrUid(id, { fromCode, toCode }),
    getCachedTripHistory({
      uid: profile.uid,
      fromCode,
      toCode,
      depTimeHm: formatTimeHm(profile.latestRun.scheduledDeparture),
    }),
  ]);

  const { latestRun, operator, consistDefects } = profile;
  const serverNowMs = getServerNowMs();
  const todayUk = getTodayUkDateStr();
  const isToday = latestRun.serviceDate === todayUk;
  const isPastRun = latestRun.serviceDate < todayUk;
  const isFutureLatest = isFutureService(
    latestRun.serviceDate,
    latestRun.scheduledDeparture,
  );

  const displayFrom = liveTrip?.from ??
    tripHistory?.from ?? {
      code: fromCode,
      name: profile.originName,
      crs: profile.originCrs,
    };
  const displayTo = liveTrip?.to ??
    tripHistory?.to ?? {
      code: toCode,
      name: profile.destName,
      crs: profile.destCrs,
    };

  const depTime =
    liveTrip?.depTimeHm && liveTrip.depTimeHm !== "-"
      ? liveTrip.depTimeHm
      : formatTimeHm(latestRun.scheduledDeparture);
  const titlePrefix = depTime !== "-" ? `${depTime} ` : "";
  const corridorSlug = buildCorridorSlug(displayFrom.name, displayTo.name);

  const initialTab: "live" | "history" =
    rawTab === "history" || isPastRun || !liveTrip ? "history" : "live";

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      {displayFrom.code.toUpperCase() !== displayTo.code.toUpperCase() ? (
        <RecordVisit
          item={{
            kind: "journey",
            fromCode: displayFrom.code,
            fromName: displayFrom.name,
            toCode: displayTo.code,
            toName: displayTo.name,
          }}
        />
      ) : null}
      {isPastRun ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] border-l-4 border-l-[var(--signal-amber)] bg-[var(--bg-surface)] px-4 py-3 text-xs">
          <p className="text-[var(--text-primary)]">
            Showing recorded run from{" "}
            <strong>{formatUkDateShort(latestRun.serviceDate, todayUk)}</strong> (
            {latestRun.serviceDate}).
          </p>
          <Link
            href={`/crowding/${corridorSlug}`}
            className="inline-flex min-h-8 items-center rounded-[3px] bg-[var(--train-ink)] px-3 py-1 font-semibold text-[var(--bg-page)] transition-opacity hover:opacity-85"
          >
            See live trains today →
          </Link>
        </div>
      ) : null}

      <header className="space-y-3 border-b border-[var(--border-subtle)] pb-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/operator/${operator.code}`}
              className="inline-flex items-center gap-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)]"
            >
              <OperatorLogo tocCode={operator.code} size="xs" priority />
              <span>{operator.shortName}</span>
            </Link>
            {latestRun.trainClass ? (
              <Link
                href={`/train-class/${trainClassToSlug(latestRun.trainClass)}`}
                className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--train-border)]"
              >
                {latestRun.trainClass}
              </Link>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              href={`/crowding/${corridorSlug}`}
              className="inline-flex items-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)] hover:bg-[var(--bg-page)]"
            >
              Live trains on this route
            </Link>
            <Link
              href={`/crowding/${corridorSlug}/history`}
              className="inline-flex items-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)] hover:bg-[var(--bg-page)]"
            >
              Route history
            </Link>
            <CrowdingLegendPopover />
            {depTime !== "-" ? (
              <SaveTripButton
                trip={{
                  uid: profile.uid,
                  depTimeHm: depTime,
                  fromCode: displayFrom.code,
                  fromName: displayFrom.name,
                  toCode: displayTo.code,
                  toName: displayTo.name,
                  tocCode: operator.code,
                  operatorShortName: operator.shortName,
                  trainOriginName: profile.originName,
                  trainDestName: profile.destName,
                }}
              />
            ) : null}
          </div>
        </div>

        <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          {titlePrefix}
          <Link
            href={`/station/${encodeURIComponent(displayFrom.code)}`}
            className="hover:opacity-75"
          >
            {displayFrom.name}
          </Link>{" "}
          →{" "}
          <Link
            href={`/station/${encodeURIComponent(displayTo.code)}`}
            className="hover:opacity-75"
          >
            {displayTo.name}
          </Link>
        </h1>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
          <span>
            Full service: {profile.originName} → {profile.destName}
          </span>
        </div>
      </header>

      <TripLiveAndHistoryView
        initialLive={liveTrip}
        initialHistory={tripHistory}
        initialTab={initialTab}
        isToday={isToday}
        delayRepayEligible={latestRun.delayRepayEligible && !isFutureLatest}
        delayRepayUrl={operator.claimUrl}
        operatorShortName={operator.shortName}
        initialNowMs={serverNowMs}
      />

      <AdSlot id="train-mid" placement="mid" />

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
