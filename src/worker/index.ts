import "dotenv/config";
import fs from "node:fs";
import readline from "node:readline";
import { Kafka, logLevel, type Consumer } from "kafkajs";
import { sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import {
  createLandingZoneClient,
  resolveLandingZoneConfigFromEnv,
} from "@/lib/gcs/landing-zone";
import { parseConsistMessage } from "@/lib/feeds/consist-parser";
import { parseDarwinMessage } from "@/lib/feeds/darwin-parser";
import {
  getRecentDates,
  pruneOldStopsAndConsists,
  refreshCrowdingRollups,
  refreshDailyRollups,
} from "./aggregator";
import {
  refreshCrowdingProfileTables,
  refreshNetworkCrowdingStats,
} from "@/lib/queries/stats-builder";
import { TflCrowdingPoller } from "./tfl-crowding-poller";
import {
  backfillStoredStationNames,
  flushBatchToDb,
  hydrateActiveServicesFromDb,
  updateHeartbeat,
} from "./flusher";
import { TrainStateStore } from "./state-store";
import { ingestLandingZoneTimetables } from "./timetable-ingestor";
import { TimetableLandingPoller } from "./timetable-poller";

const FLUSH_INTERVAL_MS = Number.parseInt(
  process.env.WORKER_FLUSH_INTERVAL_MS ?? "15000",
  10,
);
const AGGREGATE_INTERVAL_MS = Number.parseInt(
  process.env.WORKER_AGGREGATE_INTERVAL_MS ?? "300000",
  10,
);
const STOP_RETENTION_DAYS = Number.parseInt(
  process.env.STOP_RETENTION_DAYS ?? "90",
  10,
);
const PRUNE_INTERVAL_MS = 6 * 3600 * 1000;
const DARWIN_STALE_MS = 5 * 60_000;
const CONSIST_STALE_MS = 15 * 60_000;

function computeFeedStatus(
  lastMessageAt: Date | null,
  lastErr: string | null,
  flushTime: Date,
  staleMs: number,
  workerStartedAt: Date,
): { status: string; lastError: string | null } {
  if (lastErr) {
    return { status: "degraded", lastError: lastErr };
  }
  const silentMs = flushTime.getTime() - (lastMessageAt ?? workerStartedAt).getTime();
  if (silentMs > staleMs) {
    return {
      status: "stale",
      lastError: `No messages received in the last ${Math.round(silentMs / 60_000)}m`,
    };
  }
  return { status: "healthy", lastError: null };
}

let shuttingDown = false;

const TRANSIENT_DB_CODES = new Set([
  "57P01",
  "57P02",
  "57P03",
  "ECONNREFUSED",
  "53300",
  "08006",
  "08003",
]);

function isTransientDbError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const candidate = err as { code?: unknown; cause?: unknown };
  if (typeof candidate.code === "string" && TRANSIENT_DB_CODES.has(candidate.code)) {
    return true;
  }
  if (candidate.cause && typeof candidate.cause === "object") {
    const cause = candidate.cause as { code?: unknown };
    if (typeof cause.code === "string" && TRANSIENT_DB_CODES.has(cause.code)) {
      return true;
    }
  }
  return false;
}

async function withStartupDbRetry(
  label: string,
  fn: () => Promise<void>,
  maxAttempts = 5,
  delayMs = 2000,
): Promise<void> {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await fn();
      return;
    } catch (err) {
      if (!isTransientDbError(err)) {
        throw err;
      }
      if (attempt < maxAttempts) {
        console.warn(
          `[worker] Transient DB error during ${label} (attempt ${attempt}/${maxAttempts}), retrying in ${delayMs}ms...`,
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      } else {
        console.warn(
          `[worker] ${label} skipped after ${maxAttempts} transient DB errors; will retry on flush.`,
          err,
        );
      }
    }
  }
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

async function hydrateFromOptionalSnapshot(
  store: TrainStateStore,
): Promise<number> {
  const snapshotPath = process.env.DARWIN_SNAPSHOT_PATH?.trim();
  if (!snapshotPath || !fs.existsSync(snapshotPath)) {
    return 0;
  }

  let applied = 0;
  const stream = fs.createReadStream(snapshotPath, { encoding: "utf8" });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parsed = parseDarwinMessage(trimmed);
    if (!parsed) continue;
    if (parsed.schedules.length > 0 || parsed.deactivatedRids.length > 0) {
      store.applyDarwinEvents({
        ...parsed,
        trainStatuses: [],
        loadings: [],
      });
      applied += parsed.schedules.length;
    }
  }
  return applied;
}

async function run(): Promise<void> {
  const brokers = requireEnv("KAFKA_BOOTSTRAP_SERVERS")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const username = requireEnv("KAFKA_SASL_USERNAME");
  const password = requireEnv("KAFKA_SASL_PASSWORD");
  const darwinTopic = requireEnv("DARWIN_KAFKA_TOPIC");
  const darwinGroup = requireEnv("DARWIN_KAFKA_GROUP_ID");
  const consistTopic = requireEnv("CONSIST_KAFKA_TOPIC");
  const consistGroup = requireEnv("CONSIST_KAFKA_GROUP_ID");

  console.log("[worker] Starting raily.co.uk Kafka consumer worker...");
  console.log(`[worker] Darwin topic: ${darwinTopic} (group: ${darwinGroup})`);
  console.log(
    `[worker] Consist topic: ${consistTopic} (group: ${consistGroup})`,
  );

  const kafka = new Kafka({
    clientId: "raily-worker",
    brokers,
    ssl: true,
    sasl: {
      mechanism: "plain",
      username,
      password,
    },
    logLevel: logLevel.WARN,
  });

  const store = new TrainStateStore();
  try {
    const hydratedCount = await hydrateActiveServicesFromDb(store);
    console.log(
      `[worker] Hydrated ${hydratedCount} active/recent services from PostgreSQL.`,
    );
  } catch (err) {
    console.warn("[worker] Startup hydration skipped:", err);
  }
  try {
    const snapshotCount = await hydrateFromOptionalSnapshot(store);
    if (snapshotCount > 0) {
      console.log(
        `[worker] Hydrated ${snapshotCount} schedules from DARWIN_SNAPSHOT_PATH.`,
      );
    }
  } catch (err) {
    console.warn("[worker] Snapshot hydration skipped:", err);
  }
  const workerStartedAt = new Date();
  let darwinMessages = 0;
  let consistMessages = 0;
  let lastDarwinAt: Date | null = null;
  let lastConsistAt: Date | null = null;
  let lastDarwinErr: string | null = null;
  let lastConsistErr: string | null = null;

  const darwinConsumer: Consumer = kafka.consumer({
    groupId: darwinGroup,
    sessionTimeout: 60_000,
    heartbeatInterval: 5_000,
  });

  const consistConsumer: Consumer = kafka.consumer({
    groupId: consistGroup,
    sessionTimeout: 60_000,
    heartbeatInterval: 5_000,
  });

  await darwinConsumer.connect();
  await darwinConsumer.subscribe({
    topic: darwinTopic,
    fromBeginning: process.env.DARWIN_FROM_BEGINNING !== "false",
  });

  await consistConsumer.connect();
  await consistConsumer.subscribe({
    topic: consistTopic,
    fromBeginning: false,
  });

  await withStartupDbRetry("darwin startup heartbeat", () =>
    updateHeartbeat("darwin", {
      status: "connected",
      lastMessageAt: null,
      messagesProcessed: 0,
      activeInMemory: 0,
      lastError: null,
    }),
  );
  await withStartupDbRetry("consist startup heartbeat", () =>
    updateHeartbeat("consist", {
      status: "connected",
      lastMessageAt: null,
      messagesProcessed: 0,
      activeInMemory: 0,
      lastError: null,
    }),
  );

  void darwinConsumer
    .run({
      eachMessage: async ({ message }) => {
        if (!message.value) return;
        try {
          const parsed = parseDarwinMessage(message.value);
          if (parsed) {
            store.applyDarwinEvents(parsed);
            darwinMessages += 1;
            lastDarwinAt = new Date();
            lastDarwinErr = null;
          }
        } catch (err) {
          lastDarwinErr =
            err instanceof Error ? err.message.slice(0, 300) : "Parse error";
          console.error("[worker:darwin] Message error:", err);
        }
      },
    })
    .catch((err) => {
      lastDarwinErr =
        err instanceof Error ? err.message.slice(0, 300) : "Consumer error";
      console.error("[worker:darwin] Fatal consumer error:", err);
    });

  void consistConsumer
    .run({
      eachMessage: async ({ message }) => {
        if (!message.value) return;
        try {
          const parsedConsist = parseConsistMessage(message.value);
          if (
            parsedConsist.allocations.length > 0 ||
            parsedConsist.deletedAllocationKeys.length > 0 ||
            parsedConsist.deletedTrainKeys.length > 0
          ) {
            store.applyConsistMessage(parsedConsist);
          }
          consistMessages += 1;
          lastConsistAt = new Date();
          lastConsistErr = null;
        } catch (err) {
          lastConsistErr =
            err instanceof Error ? err.message.slice(0, 300) : "XML parse error";
          console.error("[worker:consist] Message error:", err);
        }
      },
    })
    .catch((err) => {
      lastConsistErr =
        err instanceof Error ? err.message.slice(0, 300) : "Consumer error";
      console.error("[worker:consist] Fatal consumer error:", err);
    });

  let flushing = false;
  let inFlightFlush: Promise<void> | null = null;
  const doFlush = (force = false): Promise<void> => {
    if (flushing || (shuttingDown && !force)) {
      return inFlightFlush ?? Promise.resolve();
    }
    flushing = true;
    const task = (async () => {
      try {
        const batch = store.drainDirtyBatch();
        const res = await flushBatchToDb(batch, store);
        const evicted = store.evictStale();
        const flushTime = new Date();

        const darwinHealth = computeFeedStatus(
          lastDarwinAt,
          lastDarwinErr,
          flushTime,
          DARWIN_STALE_MS,
          workerStartedAt,
        );
        const consistHealth = computeFeedStatus(
          lastConsistAt,
          lastConsistErr,
          flushTime,
          CONSIST_STALE_MS,
          workerStartedAt,
        );

        await Promise.all([
          updateHeartbeat("darwin", {
            status: darwinHealth.status,
            lastMessageAt: lastDarwinAt,
            lastFlushAt: flushTime,
            messagesProcessed: darwinMessages,
            activeInMemory: store.activeCount,
            lastError: darwinHealth.lastError,
          }),
          updateHeartbeat("consist", {
            status: consistHealth.status,
            lastMessageAt: lastConsistAt,
            lastFlushAt: flushTime,
            messagesProcessed: consistMessages,
            activeInMemory: store.activeCount,
            lastError: consistHealth.lastError,
          }),
        ]);

        if (
          res.runsFlushed > 0 ||
          res.consistsFlushed > 0 ||
          evicted > 0 ||
          store.droppedTsCount > 0
        ) {
          const droppedPart =
            store.droppedTsCount > 0 ? `, droppedTs=${store.droppedTsCount}` : "";
          console.log(
            `[worker] Flushed ${res.runsFlushed} runs, ${res.stopsFlushed} stops, ${res.consistsFlushed} consists (active=${store.activeCount}, evicted=${evicted}${droppedPart}).`,
          );
        }
      } catch (err) {
        console.error("[worker] Flush error:", err);
      } finally {
        flushing = false;
        inFlightFlush = null;
      }
    })();
    inFlightFlush = task;
    return task;
  };

  let aggregating = false;
  let inFlightAggregate: Promise<void> | null = null;
  const doAggregate = (): Promise<void> => {
    if (aggregating || shuttingDown) return inFlightAggregate ?? Promise.resolve();
    aggregating = true;
    const task = (async () => {
      try {
        await refreshDailyRollups(getRecentDates(2));
        console.log("[worker] Refreshed daily rollup statistics.");
      } catch (err) {
        console.error("[worker] Aggregation error:", err);
      } finally {
        aggregating = false;
        inFlightAggregate = null;
      }
    })();
    inFlightAggregate = task;
    return task;
  };

  let aggregatingCrowding = false;
  let inFlightCrowdingAggregate: Promise<void> | null = null;
  const doCrowdingAggregate = (): Promise<void> => {
    if (aggregatingCrowding || shuttingDown) {
      return inFlightCrowdingAggregate ?? Promise.resolve();
    }
    aggregatingCrowding = true;
    const task = (async () => {
      try {
        await refreshCrowdingRollups(getRecentDates(2), {
          shouldAbort: () => shuttingDown,
        });
        if (!shuttingDown) {
          console.log("[worker] Refreshed crowding rollup statistics.");
        }
      } catch (err) {
        if (!shuttingDown) {
          console.error("[worker] Crowding aggregation error:", err);
        }
      } finally {
        aggregatingCrowding = false;
        inFlightCrowdingAggregate = null;
      }
    })();
    inFlightCrowdingAggregate = task;
    return task;
  };

  let pruning = false;
  let inFlightPrune: Promise<void> | null = null;
  const doPrune = (): Promise<void> => {
    if (pruning || shuttingDown) return inFlightPrune ?? Promise.resolve();
    pruning = true;
    const task = (async () => {
      try {
        const pruned = await pruneOldStopsAndConsists(STOP_RETENTION_DAYS);
        if (pruned.deletedStops > 0 || pruned.deletedConsists > 0) {
          console.log(
            `[worker] Pruned >${STOP_RETENTION_DAYS}d rows: ${pruned.deletedStops} stops, ${pruned.deletedConsists} consists.`,
          );
        }
      } catch (err) {
        if (!shuttingDown) {
          console.error("[worker] Retention prune error:", err);
        }
      }
      if (shuttingDown) return;
      try {
        const freshRes = await db.execute(sql`
          SELECT COUNT(*)::int AS cnt, MIN(updated_at) AS oldest_updated
          FROM crowding_network_snapshots
          WHERE key IN (
            'macro_cube',
            'hourly_cube',
            'route_cube',
            'top_services_cube',
            'reliability_cube',
            'hub_operators'
          )
        `);
        const freshRow = freshRes.rows[0] as
          | { cnt?: number; oldest_updated?: Date | string | null }
          | undefined;
        const cnt = Number(freshRow?.cnt ?? 0);
        const oldestMs = freshRow?.oldest_updated
          ? new Date(freshRow.oldest_updated).getTime()
          : 0;
        const ageMs = oldestMs > 0 ? Date.now() - oldestMs : Infinity;
        if (cnt >= 6 && ageMs < 5 * 60 * 60 * 1000) {
          console.log(
            `[worker] Network crowding snapshots fresh (${Math.round(ageMs / 60_000)}m old); skipping refresh.`,
          );
        } else {
          const statsRes = await refreshNetworkCrowdingStats();
          console.log(
            `[worker] Refreshed network crowding snapshots in ${(statsRes.elapsedMs / 1000).toFixed(1)}s (${statsRes.macroRows} macro rows, ${statsRes.topServiceRows} top services).`,
          );
        }
      } catch (err) {
        if (!shuttingDown) {
          console.error("[worker] Network stats snapshot error:", err);
        }
      }
      if (shuttingDown) return;
      try {
        const profFreshRes = await db.execute(sql`
          SELECT COUNT(*)::int AS cnt, MAX(updated_at) AS last_updated
          FROM crowding_slot_profiles
        `);
        const profRow = profFreshRes.rows[0] as
          | { cnt?: number; last_updated?: Date | string | null }
          | undefined;
        const profCnt = Number(profRow?.cnt ?? 0);
        const profUpdatedMs = profRow?.last_updated
          ? new Date(profRow.last_updated).getTime()
          : 0;
        const profAgeMs =
          profUpdatedMs > 0 ? Date.now() - profUpdatedMs : Infinity;
        if (profCnt > 0 && profAgeMs < 5 * 60 * 60 * 1000) {
          console.log(
            `[worker] Crowding profile tables fresh (${Math.round(profAgeMs / 60_000)}m old); skipping refresh.`,
          );
        } else {
          const profRes = await refreshCrowdingProfileTables();
          console.log(
            `[worker] Refreshed crowding profile tables in ${(profRes.elapsedMs / 1000).toFixed(1)}s (${profRes.slotRows} slot rows, ${profRes.monthRows} month rows).`,
          );
        }
      } catch (err) {
        if (!shuttingDown) {
          console.error("[worker] Crowding profile tables error:", err);
        }
      }
    })().finally(() => {
      pruning = false;
      inFlightPrune = null;
    });
    inFlightPrune = task;
    return task;
  };

  const flushTimer = setInterval(() => void doFlush(), FLUSH_INTERVAL_MS);
  const aggregateTimer = setInterval(
    () => void doAggregate(),
    AGGREGATE_INTERVAL_MS,
  );
  const crowdingAggregateTimer = setInterval(
    () => void doCrowdingAggregate(),
    60 * 60 * 1000,
  );
  const pruneTimer = setInterval(() => void doPrune(), PRUNE_INTERVAL_MS);

  // Run initial backfill, aggregate & prune checks shortly after boot
  void backfillStoredStationNames()
    .then((res) => {
      if (res.routesUpdated > 0 || res.stationsUpdated > 0) {
        console.log(
          `[worker] Backfilled station names: ${res.routesUpdated} routes, ${res.stationsUpdated} stations.`,
        );
      }
    })
    .catch((err) => {
      console.error("[worker] Station backfill error:", err);
    });
  const initAggTimer = setTimeout(() => void doAggregate(), 20_000);
  const initCrowdingTimer = setTimeout(() => void doCrowdingAggregate(), 180_000);
  const initPruneTimer = setTimeout(() => void doPrune(), 30_000);

  let timetablePoller: TimetableLandingPoller | null = null;
  const gcsConfig = resolveLandingZoneConfigFromEnv();
  if (gcsConfig) {
    const rawPollMs = Number.parseInt(
      process.env.GCS_POLL_INTERVAL_MS ?? "",
      10,
    );
    const client = createLandingZoneClient(gcsConfig);
    timetablePoller = new TimetableLandingPoller({
      client,
      intervalMs: Number.isFinite(rawPollMs) ? rawPollMs : undefined,
      runCycle: async () => {
        await ingestLandingZoneTimetables({ client, store });
      },
    });
    timetablePoller.start();
    console.log(
      `[worker:gcs] Timetable landing poller enabled for gs://${gcsConfig.bucket}/${gcsConfig.prefix} (interval=${Math.round(timetablePoller.intervalMs / 60_000)}m).`,
    );
  } else {
    console.log(
      "[worker:gcs] GCS_TIMETABLE_BUCKET not set; timetable landing poller disabled.",
    );
  }

  const tflPoller = new TflCrowdingPoller();
  tflPoller.start();

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[worker] Received ${signal}, shutting down cleanly...`);

    clearInterval(flushTimer);
    clearInterval(aggregateTimer);
    clearInterval(crowdingAggregateTimer);
    clearInterval(pruneTimer);
    clearTimeout(initAggTimer);
    clearTimeout(initCrowdingTimer);
    clearTimeout(initPruneTimer);
    tflPoller.stop();
    timetablePoller?.stop();

    await Promise.allSettled([
      darwinConsumer.disconnect(),
      consistConsumer.disconnect(),
    ]);

    const pendingJobs = [
      inFlightFlush,
      inFlightAggregate,
      inFlightCrowdingAggregate,
      inFlightPrune,
    ].filter((p): p is Promise<void> => p !== null);
    if (pendingJobs.length > 0) {
      await Promise.race([
        Promise.allSettled(pendingJobs),
        new Promise<void>((resolve) => setTimeout(resolve, 6_000)),
      ]);
    }

    await doFlush(true);
    await closeDb();
    console.log("[worker] Stopped cleanly.");
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

run().catch(async (err) => {
  console.error("[worker] Fatal startup error:", err);
  await closeDb();
  process.exit(1);
});
