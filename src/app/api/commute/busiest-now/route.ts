import { NextResponse } from "next/server";
import { getBusiestTrainsNow } from "@/lib/queries/busiest-now";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const city = searchParams.get("city")?.trim() || undefined;

  const data = await getBusiestTrainsNow(city, 6);
  return NextResponse.json(data, {
    headers: {
      "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
    },
  });
}
