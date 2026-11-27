import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { getFeedHeartbeats } from "@/lib/queries/leaderboards";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
    const heartbeats = await getFeedHeartbeats();
    return NextResponse.json({
      ok: true,
      database: "connected",
      feeds: heartbeats,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        database: "error",
        error: err instanceof Error ? err.message : "Database unavailable",
      },
      { status: 503 },
    );
  }
}
