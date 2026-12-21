import { sql } from "drizzle-orm";
import { db } from "@/db";
import { LIVE_STREAM_KEEPALIVE_MS } from "./live-stream-helpers";
import { parseTripsCookie } from "@/lib/saved-rail";
import {
  computeBatchHash,
  getCorridorLiveOnlyTrips,
  getLiveTripByRidOrUid,
  resolveLiveTripsBatch,
  type CorridorWindowMode,
} from "@/lib/queries/live-trips";

export type LiveTopicSpec =
  | { kind: "trips"; raw: string }
  | { kind: "trip"; ridOrUid: string; fromCode?: string; toCode?: string }
  | {
      kind: "corridor";
      fromCode: string;
      toCode: string;
      mode?: CorridorWindowMode;
    };

export interface LiveTopicPayload {
  hash: string;
  data: unknown;
}

interface Subscriber {
  id: number;
  topicKey: string;
  lastSentHash: string;
  sendEvent: (event: string, data: string) => void;
  sendKeepalive: () => void;
}

interface TopicBucket {
  spec: LiveTopicSpec;
  subscribers: Map<number, Subscriber>;
  lastHash: string | null;
  lastData: unknown;
}

const POLL_INTERVAL_MS = 15_000;
const MAX_SUBSCRIBERS = 250;

export function buildTopicKey(spec: LiveTopicSpec): string {
  if (spec.kind === "trips") {
    const parsed = parseTripsCookie(spec.raw);
    const norm = parsed
      .map((t) => `${t.uid}|${t.fromCode}|${t.toCode}|${t.depTimeHm}`)
      .sort()
      .join(",");
    return `trips:${norm}`;
  }
  if (spec.kind === "trip") {
    return `trip:${spec.ridOrUid}|${(spec.fromCode ?? "").toUpperCase()}|${(spec.toCode ?? "").toUpperCase()}`;
  }
  if (spec.kind === "corridor" && spec.mode === "block") {
    return `corridor-block:${spec.fromCode.toUpperCase()}:${spec.toCode.toUpperCase()}`;
  }
  return `corridor:${spec.fromCode.toUpperCase()}:${spec.toCode.toUpperCase()}`;
}

export async function fetchTopicPayload(
  spec: LiveTopicSpec,
): Promise<LiveTopicPayload> {
  if (spec.kind === "trips") {
    const specs = parseTripsCookie(spec.raw);
    const trips = await resolveLiveTripsBatch(specs);
    return {
      hash: computeBatchHash(trips),
      data: { trips, hash: computeBatchHash(trips), serverNowIso: new Date().toISOString() },
    };
  }
  if (spec.kind === "trip") {
    const trip = await getLiveTripByRidOrUid(spec.ridOrUid, {
      fromCode: spec.fromCode,
      toCode: spec.toCode,
    });
    const hash = trip?.versionHash ?? "missing";
    return {
      hash,
      data: { trip, hash, serverNowIso: new Date().toISOString() },
    };
  }
  const corridor =
    spec.mode === "block"
      ? await getCorridorLiveOnlyTrips({
          fromQuery: spec.fromCode,
          toQuery: spec.toCode,
          windowMode: "block",
          blockAnchor: "center",
        })
      : await getCorridorLiveOnlyTrips({
          fromQuery: spec.fromCode,
          toQuery: spec.toCode,
          limit: 14,
        });
  const hash = corridor?.hash ?? "missing";
  return {
    hash,
    data: { corridor, hash, serverNowIso: new Date().toISOString() },
  };
}

class LiveStreamHub {
  private readonly topics = new Map<string, TopicBucket>();
  private nextSubId = 1;
  private totalSubscribers = 0;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private lastWorkerFlushIso: string | null = null;

  canAccept(): boolean {
    return this.totalSubscribers < MAX_SUBSCRIBERS;
  }

  subscribe(
    spec: LiveTopicSpec,
    initialHash: string,
    sendEvent: (event: string, data: string) => void,
    sendKeepalive: () => void,
  ): () => void {
    const topicKey = buildTopicKey(spec);
    let bucket = this.topics.get(topicKey);
    if (!bucket) {
      bucket = {
        spec,
        subscribers: new Map(),
        lastHash: null,
        lastData: null,
      };
      this.topics.set(topicKey, bucket);
    }

    const id = this.nextSubId++;
    bucket.subscribers.set(id, {
      id,
      topicKey,
      lastSentHash: initialHash,
      sendEvent,
      sendKeepalive,
    });
    this.totalSubscribers += 1;
    this.ensureTimers();

    return () => {
      const b = this.topics.get(topicKey);
      if (!b) return;
      if (b.subscribers.delete(id)) {
        this.totalSubscribers = Math.max(0, this.totalSubscribers - 1);
      }
      if (b.subscribers.size === 0) {
        this.topics.delete(topicKey);
      }
      if (this.totalSubscribers === 0) {
        this.stopTimers();
      }
    };
  }

  private ensureTimers(): void {
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        void this.tick();
      }, POLL_INTERVAL_MS);
    }
    if (!this.keepaliveTimer) {
      this.keepaliveTimer = setInterval(() => {
        for (const bucket of Array.from(this.topics.values())) {
          for (const sub of Array.from(bucket.subscribers.values())) {
            sub.sendKeepalive();
          }
        }
      }, LIVE_STREAM_KEEPALIVE_MS);
    }
  }

  private stopTimers(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
  }

  private async tick(): Promise<void> {
    if (this.polling || this.topics.size === 0) return;
    this.polling = true;
    try {
      // Frugal change-gate: only query active topics if worker flushed new data since last tick
      const hbRes = await db.execute(sql`
        SELECT MAX(last_flush_at) AS ts
        FROM worker_heartbeats
        WHERE feed_name = 'darwin'
      `);
      const tsRaw = (hbRes.rows[0] as { ts?: Date | string | null } | undefined)
        ?.ts;
      const flushIso = tsRaw ? new Date(tsRaw).toISOString() : null;
      if (flushIso && flushIso === this.lastWorkerFlushIso) {
        return;
      }
      if (flushIso) {
        this.lastWorkerFlushIso = flushIso;
      }

      const buckets = Array.from(this.topics.values());
      for (const bucket of buckets) {
        if (bucket.subscribers.size === 0) continue;
        try {
          const payload = await fetchTopicPayload(bucket.spec);
          bucket.lastHash = payload.hash;
          bucket.lastData = payload.data;
          const serialized = JSON.stringify(payload.data);
          for (const sub of bucket.subscribers.values()) {
            if (sub.lastSentHash !== payload.hash) {
              sub.lastSentHash = payload.hash;
              sub.sendEvent("update", serialized);
            }
          }
        } catch {
          // Skip transient topic errors on background tick
        }
      }
    } catch {
      // Ignore transient heartbeat check error
    } finally {
      this.polling = false;
    }
  }
}

type GlobalWithHub = typeof globalThis & {
  __railyLiveHub?: LiveStreamHub;
};

const g = globalThis as GlobalWithHub;

export function getLiveStreamHub(): LiveStreamHub {
  if (!g.__railyLiveHub) {
    g.__railyLiveHub = new LiveStreamHub();
  }
  return g.__railyLiveHub;
}
