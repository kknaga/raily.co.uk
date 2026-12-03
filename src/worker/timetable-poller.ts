import type {
  LandingZoneClient,
  LandingZoneObject,
} from "@/lib/gcs/landing-zone";

export const DEFAULT_GCS_POLL_INTERVAL_MS = 60 * 60 * 1000;
export const MIN_GCS_POLL_INTERVAL_MS = 15 * 60 * 1000;
const DEFAULT_STARTUP_DELAY_MS = 10_000;

export function clampPollIntervalMs(rawMs: number | undefined): number {
  if (rawMs == null || !Number.isFinite(rawMs) || rawMs <= 0) {
    return DEFAULT_GCS_POLL_INTERVAL_MS;
  }
  return Math.max(MIN_GCS_POLL_INTERVAL_MS, Math.round(rawMs));
}

export interface TimetableLandingPollerOptions {
  client: Pick<LandingZoneClient, "listObjects">;
  intervalMs?: number;
  startupDelayMs?: number;
  onDiscovered?: (obj: LandingZoneObject) => Promise<void> | void;
  runCycle?: () => Promise<void>;
  logger?: Pick<Console, "log" | "warn" | "error">;
}

/**
 * Low-frequency read-only poller for the GCS timetable landing zone.
 * Tracks seen (name, generation) pairs in memory or runs a custom ingestion cycle.
 */
export class TimetableLandingPoller {
  readonly intervalMs: number;
  private readonly startupDelayMs: number;
  private readonly client: Pick<LandingZoneClient, "listObjects">;
  private readonly onDiscovered: (obj: LandingZoneObject) => Promise<void> | void;
  private readonly runCycle?: () => Promise<void>;
  private readonly logger: Pick<Console, "log" | "warn" | "error">;
  private readonly seenKeys = new Set<string>();
  private polling = false;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: TimetableLandingPollerOptions) {
    this.client = options.client;
    this.intervalMs = clampPollIntervalMs(options.intervalMs);
    this.startupDelayMs =
      options.startupDelayMs != null && options.startupDelayMs >= 0
        ? options.startupDelayMs
        : DEFAULT_STARTUP_DELAY_MS;
    this.logger = options.logger ?? console;
    this.runCycle = options.runCycle;
    this.onDiscovered =
      options.onDiscovered ??
      ((obj) => {
        this.logger.log(
          `[worker:gcs] Discovered ${obj.sourceKind}: ${obj.name} (${obj.sizeBytes} bytes)`,
        );
      });
  }

  get seenCount(): number {
    return this.seenKeys.size;
  }

  async pollOnce(): Promise<{
    totalListed: number;
    newlyDiscovered: LandingZoneObject[];
  }> {
    if (this.polling) {
      return { totalListed: 0, newlyDiscovered: [] };
    }
    this.polling = true;
    try {
      if (this.runCycle) {
        await this.runCycle();
        return { totalListed: 0, newlyDiscovered: [] };
      }
      const objects = await this.client.listObjects();
      const newlyDiscovered: LandingZoneObject[] = [];
      for (const obj of objects) {
        const key = `${obj.name}#${obj.generation}`;
        if (this.seenKeys.has(key)) continue;
        this.seenKeys.add(key);
        newlyDiscovered.push(obj);
        await this.onDiscovered(obj);
      }
      return {
        totalListed: objects.length,
        newlyDiscovered,
      };
    } catch (err) {
      this.logger.error("[worker:gcs] Poll error:", err);
      return { totalListed: 0, newlyDiscovered: [] };
    } finally {
      this.polling = false;
    }
  }

  start(): void {
    if (this.intervalTimer || this.startupTimer) return;
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.pollOnce();
    }, this.startupDelayMs);
    this.intervalTimer = setInterval(() => {
      void this.pollOnce();
    }, this.intervalMs);
  }

  stop(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }
}
