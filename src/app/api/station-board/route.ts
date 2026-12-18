import { NextResponse } from "next/server";
import { getStationBoard, type BoardType } from "@/lib/queries/board";
import { parseDateParam } from "@/lib/rail/cadence";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code")?.trim() ?? "";
  const rawType = searchParams.get("type")?.trim() ?? "departures";
  const boardType: BoardType = rawType === "arrivals" ? "arrivals" : "departures";
  const validDate = parseDateParam(searchParams.get("date") ?? undefined);

  if (!code) {
    return NextResponse.json(
      { error: "Missing code query parameter" },
      { status: 400 },
    );
  }

  const board = await getStationBoard({
    stationCode: code,
    date: validDate,
    boardType,
  });

  if (!board) {
    return NextResponse.json(
      { error: "Could not resolve station" },
      { status: 404 },
    );
  }

  return NextResponse.json(board, {
    headers: {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
    },
  });
}
