import { NextResponse } from "next/server";
import { getCorridorLiveOnlyTrips } from "@/lib/queries/live-trips";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from")?.trim() ?? "";
  const to = searchParams.get("to")?.trim() ?? "";
  const date = searchParams.get("date")?.trim() || null;
  const atTime = searchParams.get("at")?.trim() || null;
  const rawLimit = Number.parseInt(searchParams.get("limit") ?? "14", 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(40, rawLimit))
    : 14;

  if (!from || !to) {
    return NextResponse.json(
      { error: "Missing from or to query parameter" },
      { status: 400 },
    );
  }

  const corridor = await getCorridorLiveOnlyTrips({
    fromQuery: from,
    toQuery: to,
    date,
    atTime,
    limit,
  });

  if (!corridor) {
    return NextResponse.json(
      { error: "Could not resolve one or both stations" },
      { status: 404 },
    );
  }

  return NextResponse.json(corridor, {
    headers: { "Cache-Control": "no-store" },
  });
}
