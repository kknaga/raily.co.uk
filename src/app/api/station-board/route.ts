import { NextResponse } from "next/server";
import { getStationBoard, type BoardType } from "@/lib/queries/board";
import { parseTimeWindow } from "@/lib/queries/leaderboards";
import { getStationProfile } from "@/lib/queries/profiles";
import { parseDateParam } from "@/lib/rail/cadence";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code")?.trim() ?? "";
  const rawType = searchParams.get("type")?.trim() ?? "departures";
  const boardType: BoardType = rawType === "arrivals" ? "arrivals" : "departures";
  const validDate = parseDateParam(searchParams.get("date") ?? undefined);
  const includeProfile = searchParams.get("includeProfile") === "1";
  const window = parseTimeWindow(searchParams.get("window") ?? undefined);

  if (!code) {
    return NextResponse.json(
      { error: "Missing code query parameter" },
      { status: 400 },
    );
  }

  if (includeProfile) {
    const [board, profile] = await Promise.all([
      getStationBoard({
        stationCode: code,
        date: validDate,
        boardType,
      }),
      getStationProfile(code, window),
    ]);

    if (!board) {
      return NextResponse.json(
        { error: "Could not resolve station" },
        { status: 404 },
      );
    }

    return NextResponse.json(
      { board, profile },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
        },
      },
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
