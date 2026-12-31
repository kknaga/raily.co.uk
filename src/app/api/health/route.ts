import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { getFeedHeartbeats } from "@/lib/queries/leaderboards";

export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

function sanitizeFeedError(raw: string | null): string | null {
  if (!raw) return null;
  if (raw.startsWith("No messages received")) {
    return raw;
  }
  return "Feed error";
}

export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
    const heartbeats = await getFeedHeartbeats();
    return NextResponse.json(
      {
        ok: true,
        database: "connected",
        feeds: heartbeats.map((h) => ({
          feedName: h.feedName,
          status: h.status,
          lastMessageAt: h.lastMessageAt,
          lastFlushAt: h.lastFlushAt,
          messagesProcessed: h.messagesProcessed,
          activeInMemory: h.activeInMemory,
          lastError: sanitizeFeedError(h.lastError),
        })),
        timestamp: new Date().toISOString(),
      },
      { headers: NO_CACHE_HEADERS },
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        database: "error",
        error: "Database unavailable",
      },
      { status: 503, headers: NO_CACHE_HEADERS },
    );
  }
}
