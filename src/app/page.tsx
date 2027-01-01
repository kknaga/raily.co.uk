import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { CommuterHomeDashboard } from "@/components/CommuterHomeDashboard";
import { HomeReturningSkeleton } from "@/components/PageSkeletons";
import { inferEveningReturnPref } from "@/lib/commuter-cues";
import { getHomeLivePreviewTrains, type HomeLivePreviewTrain } from "@/lib/queries/crowding";
import {
  computeBatchHash,
  getCorridorLiveOnlyTrips,
  resolveLiveTripsBatch,
  type CorridorLiveTripsResult,
  type LiveTripSnapshot,
} from "@/lib/queries/live-trips";
import { getServerSiteCityId } from "@/lib/rail/city-cookie";
import {
  COMMUTE_COOKIE_NAME,
  FRECENCY_COOKIE_NAME,
  parseFrecencyCookie,
  parseHomeCommuteCookie,
  parseSelectedCorridorCookie,
  parseSelectedCorridorSlots,
  parseTripsCookie,
  rankHomeCorridors,
  resolveSelectedCorridorPrefForSlot,
  resolveSelectedHomeCorridor,
  SELECTED_CORRIDOR_COOKIE_NAME,
  SELECTED_CORRIDOR_SLOTS_COOKIE_NAME,
  TRIPS_COOKIE_NAME,
  type HomeCorridorEntry,
  type SavedRailItem,
  type SavedTripSpec,
  type VisitedRailEntry,
} from "@/lib/saved-rail";
import { resolveStationFromQuery } from "@/lib/rail/stations";
import { SITE_URL, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UK Train & Carriage Crowding | raily.co.uk",
  description:
    "Live UK train and per-carriage crowding for your exact daily trips, real-time train location, and historical carriage analytics.",
  alternates: { canonical: "/" },
};

function resolveName(code: string): string {
  return resolveStationFromQuery(code)?.name ?? code.toUpperCase();
}

function buildInitialHomeState({
  initialSpecs,
  frecencyEntries,
  commuteCookie,
}: {
  initialSpecs: SavedTripSpec[];
  frecencyEntries: ReturnType<typeof parseFrecencyCookie>;
  commuteCookie: ReturnType<typeof parseHomeCommuteCookie>;
}): {
  serverNowMs: number;
  initialCorridors: HomeCorridorEntry[];
  visited: VisitedRailEntry[];
} {
  const serverNowMs = Date.now();
  const saved: SavedRailItem[] = [];
  const visited: VisitedRailEntry[] = [];

  for (const entry of frecencyEntries) {
    const fromName = resolveName(entry.fromCode);
    const toName = resolveName(entry.toCode);
    const journeyItem: SavedRailItem = {
      kind: "journey",
      fromCode: entry.fromCode,
      fromName,
      toCode: entry.toCode,
      toName,
      ...(entry.flags === 2 ? { isDefault: true } : {}),
    };
    if (entry.flags === 1 || entry.flags === 2) {
      saved.push(journeyItem);
    }
    if (entry.visits > 0 && entry.lastVisitedAt > 0) {
      visited.push({
        item: {
          kind: "journey",
          fromCode: entry.fromCode,
          fromName,
          toCode: entry.toCode,
          toName,
        },
        visits: entry.visits,
        lastVisitedAt: entry.lastVisitedAt,
        score: entry.score > 0 ? entry.score : entry.visits,
        ...(entry.slotCounts ? { slotCounts: entry.slotCounts } : {}),
      });
    }
  }

  if (frecencyEntries.length === 0 && commuteCookie?.kind === "corridor") {
    visited.push({
      item: {
        kind: "journey",
        fromCode: commuteCookie.fromCode,
        fromName: resolveName(commuteCookie.fromCode),
        toCode: commuteCookie.toCode,
        toName: resolveName(commuteCookie.toCode),
      },
      visits: 1,
      lastVisitedAt: serverNowMs,
      score: 1,
    });
  }

  const initialSpecsMapped = initialSpecs.map((s) => ({
    fromCode: s.fromCode,
    fromName: resolveName(s.fromCode),
    toCode: s.toCode,
    toName: resolveName(s.toCode),
    savedAt: serverNowMs,
  }));

  const initialCorridors = rankHomeCorridors({
    saved,
    savedTrips: initialSpecsMapped,
    visited,
    maxCorridors: 6,
    nowMs: serverNowMs,
  });

  return { serverNowMs, initialCorridors, visited };
}

async function HomeDashboardAsync({
  initialSpecs,
  initialCorridors,
  initialCorridorSpec,
  initialSelectedCorridorKey,
  initialSelectedCorridorReversed,
  initialAutoReversed,
  serverNowMs,
  initialCityId,
}: {
  initialSpecs: SavedTripSpec[];
  initialCorridors: HomeCorridorEntry[];
  initialCorridorSpec: HomeCorridorEntry | null;
  initialSelectedCorridorKey: string | null;
  initialSelectedCorridorReversed: boolean;
  initialAutoReversed: boolean;
  serverNowMs: number;
  initialCityId: string;
}) {
  const effectiveFromCode = initialCorridorSpec
    ? initialSelectedCorridorReversed
      ? initialCorridorSpec.toCode
      : initialCorridorSpec.fromCode
    : null;
  const effectiveToCode = initialCorridorSpec
    ? initialSelectedCorridorReversed
      ? initialCorridorSpec.fromCode
      : initialCorridorSpec.toCode
    : null;

  const [initialTrips, initialCorridor]: [
    LiveTripSnapshot[],
    CorridorLiveTripsResult | null,
  ] = await Promise.all([
    initialSpecs.length > 0
      ? resolveLiveTripsBatch(initialSpecs)
      : Promise.resolve([]),
    effectiveFromCode && effectiveToCode
      ? getCorridorLiveOnlyTrips({
          fromQuery: effectiveFromCode,
          toQuery: effectiveToCode,
          limit: 6,
        })
      : Promise.resolve(null),
  ]);
  const initialHash = computeBatchHash(initialTrips);

  return (
    <CommuterHomeDashboard
      initialSpecs={initialSpecs}
      initialTrips={initialTrips}
      initialHash={initialHash}
      initialCorridor={initialCorridor}
      initialCorridors={initialCorridors}
      initialSelectedCorridorKey={initialSelectedCorridorKey}
      initialSelectedCorridorReversed={initialSelectedCorridorReversed}
      initialAutoReversed={initialAutoReversed}
      initialNowMs={serverNowMs}
      initialCityId={initialCityId}
    />
  );
}

export default async function HomePage() {
  const [cookieStore, initialCityId] = await Promise.all([
    cookies(),
    getServerSiteCityId(),
  ]);
  const initialSpecs: SavedTripSpec[] = parseTripsCookie(
    cookieStore.get(TRIPS_COOKIE_NAME)?.value,
  );
  const frecencyEntries = parseFrecencyCookie(
    cookieStore.get(FRECENCY_COOKIE_NAME)?.value,
  );
  const commuteCookie = parseHomeCommuteCookie(
    cookieStore.get(COMMUTE_COOKIE_NAME)?.value,
  );
  const legacySelectedCorridorKey = parseSelectedCorridorCookie(
    cookieStore.get(SELECTED_CORRIDOR_COOKIE_NAME)?.value,
  );
  const selectedCorridorSlots = parseSelectedCorridorSlots(
    cookieStore.get(SELECTED_CORRIDOR_SLOTS_COOKIE_NAME)?.value,
  );
  const { serverNowMs, initialCorridors, visited: initialVisited } =
    buildInitialHomeState({
      initialSpecs,
      frecencyEntries,
      commuteCookie,
    });

  const selectedPref = resolveSelectedCorridorPrefForSlot(
    selectedCorridorSlots,
    legacySelectedCorridorKey,
    serverNowMs,
  );
  const initialSelectedCorridorKey = selectedPref?.key ?? null;
  const initialCorridorSpec = resolveSelectedHomeCorridor(
    initialCorridors,
    initialSelectedCorridorKey,
  );
  const explicitReversed = Boolean(
    selectedPref?.reversed &&
      initialCorridorSpec &&
      initialCorridorSpec.key.toUpperCase() === selectedPref.key.toUpperCase(),
  );
  const initialAutoReversed = explicitReversed
    ? false
    : inferEveningReturnPref({
        slots: selectedCorridorSlots,
        baseCorridor: initialCorridorSpec,
        visited: initialVisited,
        nowMs: serverNowMs,
      }).autoReversed;
  const initialSelectedCorridorReversed = explicitReversed || initialAutoReversed;

  const websiteLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "raily.co.uk",
    url: SITE_URL,
    description:
      "Live UK train and per-carriage crowding for your exact daily trips, real-time train location, and historical carriage analytics.",
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_URL}/station/{search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };

  const hasSavedState = initialSpecs.length > 0 || Boolean(initialCorridorSpec);
  let initialPreviewTrains: HomeLivePreviewTrain[] = [];
  if (!hasSavedState) {
    try {
      initialPreviewTrains = await getHomeLivePreviewTrains(initialCityId, 4);
    } catch {
      initialPreviewTrains = [];
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 pb-12 pt-4 sm:px-6 sm:pt-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(websiteLd) }}
      />
      {hasSavedState ? (
        <Suspense
          fallback={
            <HomeReturningSkeleton
              corridors={initialCorridors}
              selectedKey={initialSelectedCorridorKey}
              reversed={initialSelectedCorridorReversed}
            />
          }
        >
          <HomeDashboardAsync
            initialSpecs={initialSpecs}
            initialCorridors={initialCorridors}
            initialCorridorSpec={initialCorridorSpec}
            initialSelectedCorridorKey={initialSelectedCorridorKey}
            initialSelectedCorridorReversed={initialSelectedCorridorReversed}
            initialAutoReversed={initialAutoReversed}
            serverNowMs={serverNowMs}
            initialCityId={initialCityId}
          />
        </Suspense>
      ) : (
        <CommuterHomeDashboard
          initialSpecs={[]}
          initialTrips={[]}
          initialHash={computeBatchHash([])}
          initialCorridor={null}
          initialCorridors={initialCorridors}
          initialSelectedCorridorKey={initialSelectedCorridorKey}
          initialSelectedCorridorReversed={initialSelectedCorridorReversed}
          initialAutoReversed={initialAutoReversed}
          initialNowMs={serverNowMs}
          initialCityId={initialCityId}
          initialPreviewTrains={initialPreviewTrains}
        />
      )}
    </div>
  );
}
