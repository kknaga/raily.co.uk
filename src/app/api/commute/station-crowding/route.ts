import { NextResponse } from "next/server";
import { getStationCrowdingDetail } from "@/lib/queries/crowding";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code")?.trim() ?? "";
  const dow = searchParams.get("dow")?.trim() ?? "all";
  const timeBand = searchParams.get("timeBand")?.trim() ?? "all";
  const month = searchParams.get("month")?.trim() ?? "all";

  if (!code) {
    return NextResponse.json(
      { error: "Missing code query parameter" },
      { status: 400 },
    );
  }

  const data = await getStationCrowdingDetail({
    stationQuery: code,
    dow,
    timeBand,
    month,
  });

  if (!data) {
    return NextResponse.json(
      { error: "Could not resolve station" },
      { status: 404 },
    );
  }

  return NextResponse.json(data, {
    headers: {
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
    },
  });
}
