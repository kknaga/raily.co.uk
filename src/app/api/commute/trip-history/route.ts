import { NextResponse } from "next/server";
import { getTripCrowdingHistory } from "@/lib/queries/trip-history";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const uid = searchParams.get("uid")?.trim() ?? "";
  const from = searchParams.get("from")?.trim() || null;
  const to = searchParams.get("to")?.trim() || null;
  const dep = searchParams.get("dep")?.trim() || null;
  const dow = searchParams.get("dow")?.trim() || "all";
  const year = searchParams.get("year")?.trim() || "all";

  if (!uid) {
    return NextResponse.json(
      { error: "Missing uid query parameter" },
      { status: 400 },
    );
  }

  const data = await getTripCrowdingHistory({
    uid,
    fromCode: from,
    toCode: to,
    depTimeHm: dep,
    dow,
    year,
  });

  if (!data) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }

  return NextResponse.json(data, {
    headers: {
      "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300",
    },
  });
}
