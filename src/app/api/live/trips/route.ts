import { NextResponse } from "next/server";
import { parseTripsCookie } from "@/lib/saved-rail";
import {
  computeBatchHash,
  resolveLiveTripsBatch,
} from "@/lib/queries/live-trips";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const raw = searchParams.get("trips")?.trim() ?? "";
  const specs = parseTripsCookie(raw);

  if (specs.length === 0) {
    return NextResponse.json(
      { trips: [], hash: "empty", serverNowIso: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const trips = await resolveLiveTripsBatch(specs);
  return NextResponse.json(
    {
      trips,
      hash: computeBatchHash(trips),
      serverNowIso: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
