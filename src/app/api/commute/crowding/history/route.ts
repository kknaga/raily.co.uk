import { NextResponse } from "next/server";
import { getCorridorCrowdingHistory } from "@/lib/queries/crowding";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from")?.trim() ?? "";
  const to = searchParams.get("to")?.trim() ?? "";
  const dow = searchParams.get("dow")?.trim() ?? "all";
  const timeBand = searchParams.get("timeBand")?.trim() ?? "all";
  const month = searchParams.get("month")?.trim() ?? "all";

  if (!from || !to) {
    return NextResponse.json(
      { error: "Missing from or to query parameter" },
      { status: 400 },
    );
  }

  const data = await getCorridorCrowdingHistory({
    fromQuery: from,
    toQuery: to,
    dow,
    timeBand,
    month,
  });

  if (!data) {
    return NextResponse.json(
      { error: "Could not resolve one or both stations" },
      { status: 404 },
    );
  }

  return NextResponse.json(data, {
    headers: {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
    },
  });
}
