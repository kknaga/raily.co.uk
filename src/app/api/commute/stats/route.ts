import { NextResponse } from "next/server";
import { getNetworkCrowdingStats } from "@/lib/queries/stats";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const toc = searchParams.get("toc")?.trim() || "all";
  const dow = searchParams.get("dow")?.trim() || "all";
  const timeBand = searchParams.get("timeBand")?.trim() || "all";
  const year = searchParams.get("year")?.trim() || "all";
  const city = searchParams.get("city")?.trim() || "all";

  const data = await getNetworkCrowdingStats({ toc, dow, timeBand, year, city });
  return NextResponse.json(data, {
    headers: {
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
    },
  });
}
