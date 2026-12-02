import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { getFeedHeartbeats } from "@/lib/queries/leaderboards";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
    const heartbeats = await getFeedHeartbeats();
    return NextResponse.json(
      {
        ok: true,
        database: "connected",
        feeds: heartbeats,
        timestamp: new Date().toISOString(),
      },
      { headers: NO_CACHE_HEADERS },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        database: "error",
        error: err instanceof Error ? err.message : "Database unavailable",
      },
      { status: 503, headers: NO_CACHE_HEADERS },
    );
  }
}
