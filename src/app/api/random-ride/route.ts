import { NextResponse } from "next/server";
import { getRandomRidePool } from "@/lib/queries/random-ride";
import { parseRandomRideParams } from "@/lib/rail/random-ride-engine";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = parseRandomRideParams({
    mode: searchParams.get("mode") ?? undefined,
    from: searchParams.get("from") ?? undefined,
    duration: searchParams.get("duration") ?? undefined,
    sector: searchParams.get("sector") ?? undefined,
    conn: searchParams.get("conn") ?? undefined,
    live: searchParams.get("live") ?? undefined,
  });
  const toc = searchParams.get("toc")?.trim() || null;

  const pool = await getRandomRidePool({
    mode: parsed.mode,
    fromQuery: parsed.from,
    duration: parsed.duration,
    sector: parsed.sector,
    toc,
    liveOnly: parsed.liveOnly,
    connections: parsed.connections,
  });

  return NextResponse.json(pool);
}
