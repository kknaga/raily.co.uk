import type { Metadata } from "next";
import { cookies } from "next/headers";
import { CommuterHomeDashboard } from "@/components/CommuterHomeDashboard";
import {
  getCorridorLiveCrowding,
  getStationLiveCrowding,
} from "@/lib/queries/crowding";
import {
  COMMUTE_COOKIE_NAME,
  parseHomeCommuteCookie,
  type HomeLineEntry,
} from "@/lib/saved-rail";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UK Train & Carriage Crowding | raily.co.uk",
  description:
    "Live UK train and per-carriage crowding, exact carriage fill percentages, and historical crowding by station and route.",
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const cookieStore = await cookies();
  const savedCookie = parseHomeCommuteCookie(
    cookieStore.get(COMMUTE_COOKIE_NAME)?.value,
  );

  let initialSeedEntry: HomeLineEntry | null = null;
  let initialPayload:
    | { kind: "corridor"; data: NonNullable<Awaited<ReturnType<typeof getCorridorLiveCrowding>>> }
    | { kind: "station"; data: NonNullable<Awaited<ReturnType<typeof getStationLiveCrowding>>> }
    | null = null;

  if (savedCookie?.kind === "corridor") {
    const data = await getCorridorLiveCrowding({
      fromQuery: savedCookie.fromCode,
      toQuery: savedCookie.toCode,
      limit: 8,
    });
    if (data) {
      initialPayload = { kind: "corridor", data };
      initialSeedEntry = {
        item: {
          kind: "journey",
          fromCode: data.from.code,
          fromName: data.from.name,
          toCode: data.to.code,
          toName: data.to.name,
          isDefault: true,
        },
        isPinned: false,
        isDefault: false,
        visits: 1,
      };
    }
  } else if (savedCookie?.kind === "station") {
    const data = await getStationLiveCrowding({
      stationQuery: savedCookie.code,
      limit: 8,
    });
    if (data) {
      initialPayload = { kind: "station", data };
      initialSeedEntry = {
        item: {
          kind: "station",
          code: data.station.code,
          name: data.station.name,
        },
        isPinned: false,
        isDefault: false,
        visits: 1,
      };
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-16 px-4 py-8 sm:px-6 sm:py-14">
      <CommuterHomeDashboard
        initialSeedEntry={initialSeedEntry}
        initialPayload={initialPayload}
      />

      <p className="pt-8 text-xs leading-relaxed text-[var(--text-muted)]">
        Live National Rail per-carriage and whole-train passenger crowding,
        station busyness, and historical commute patterns across Great Britain.
      </p>
    </div>
  );
}
