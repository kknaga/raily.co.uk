import { NextResponse } from "next/server";
import { getJourneyLookup } from "@/lib/queries/journey";
import { parseTimeWindow } from "@/lib/queries/leaderboards";
import { parseDateParam } from "@/lib/rail/cadence";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from")?.trim() ?? "";
  const to = searchParams.get("to")?.trim() ?? "";
  const rawDate = searchParams.get("date")?.trim() ?? "";
  const rawWindow = searchParams.get("window")?.trim() ?? "";

  if (!from || !to) {
    return NextResponse.json(
      { error: "Missing from or to query parameter" },
      { status: 400 },
    );
  }

  if (from.toUpperCase() === to.toUpperCase()) {
    return NextResponse.json(
      { error: "Origin and destination must differ" },
      { status: 400 },
    );
  }

  const validDate = parseDateParam(rawDate);
  const isWindowMode = Boolean(rawWindow) && !validDate;
  const window = parseTimeWindow(rawWindow);

  const lookup = await getJourneyLookup({
    fromQuery: from,
    toQuery: to,
    date: validDate ?? undefined,
    window: isWindowMode ? window : undefined,
    mode: isWindowMode ? "window" : "day",
  });

  if (!lookup) {
    return NextResponse.json(
      { error: "Could not resolve station pair" },
      { status: 404 },
    );
  }

  return NextResponse.json(lookup, {
    headers: {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
    },
  });
}
