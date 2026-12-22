import { NextResponse } from "next/server";
import {
  getCorridorLiveCrowding,
  getStationLiveCrowding,
} from "@/lib/queries/crowding";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from")?.trim() ?? "";
  const to = searchParams.get("to")?.trim() ?? "";
  const date = searchParams.get("date")?.trim() ?? null;
  const atTime = searchParams.get("at")?.trim() ?? null;
  const rawLimit = Number.parseInt(searchParams.get("limit") ?? "8", 10);
  const isFresh = searchParams.get("fresh") === "1";
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(40, rawLimit))
    : 8;

  if (!from) {
    return NextResponse.json(
      { error: "Missing from query parameter" },
      { status: 400 },
    );
  }

  const data = to
    ? await getCorridorLiveCrowding({
        fromQuery: from,
        toQuery: to,
        date,
        atTime,
        limit,
      })
    : await getStationLiveCrowding({
        stationQuery: from,
        date,
        atTime,
        limit,
      });

  if (!data) {
    return NextResponse.json(
      {
        error: to
          ? "Could not resolve one or both stations"
          : "Could not resolve station",
      },
      { status: 404 },
    );
  }

  return NextResponse.json(data, {
    headers: {
      "Cache-Control": isFresh
        ? "no-store, no-cache, must-revalidate"
        : "public, s-maxage=20, stale-while-revalidate=40",
    },
  });
}
