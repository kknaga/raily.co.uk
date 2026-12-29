import type { CoachLoadingEntry, CoachMetaEntry } from "@/db/schema";
import type {
  ParsedConsistAllocation,
  ParsedConsistMessage,
} from "@/lib/feeds/consist-parser";
import {
  parseDarwinTime,
  type DarwinLocationUpdate,
  type DarwinScheduleEvent,
  type DarwinTrainStatusEvent,
  type ParsedDarwinEvents,
} from "@/lib/feeds/darwin-parser";
import { canonicalizeTocCode, computeDelayRepay } from "@/lib/rail/operators";
import {
  isPlausibleCarriageCount,
  isPlausibleFormation,
  isPlausibleSeatCount,
} from "@/lib/rail/consist-validation";

export interface ActiveStopState {
  stopSeq: number;
  tiploc: string;
  stopType: "OR" | "IP" | "DT";
  scheduledArr: Date | null;
  scheduledDep: Date | null;
  actualArr: Date | null;
  actualDep: Date | null;
  delayArrMin: number | null;
  delayDepMin: number | null;
  platform: string | null;
  isCancelled: boolean;
  loadingPct: number | null;
  coachLabels?: string[] | null;
  coachLoadings?: number[] | null;
  loadingCategory?: string | null;
  typicalLoadingPct?: number | null;
}

export interface ActiveServiceState {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
  tocCode: string;
  originTiploc: string;
  destTiploc: string;
  scheduledDeparture: Date | null;
  scheduledArrival: Date | null;
  actualDeparture: Date | null;
  actualArrival: Date | null;
  delayMin: number | null;
  maxDelayMin: number | null;
  isCancelled: boolean;
  isPartCancelled: boolean;
  cancelReasonCode: number | null;
  lateReasonCode: number | null;
  delayRepayTier: string;
  delayRepayEligible: boolean;
  carriageCount: number | null;
  totalSeats: number | null;
  totalLengthMm: number | null;
  fleetId: string | null;
  trainClass: string | null;
  unitNumbers: string[] | null;
  coachMeta?: CoachMetaEntry[] | null;
  defectCount: number;
  liveLoadingPct: number | null;
  liveLoadingCoaches: CoachLoadingEntry[] | null;
  liveLoadingTiploc: string | null;
  liveLoadingSource?: string | null;
  typicalLoadingPct?: number | null;
  liveLoadingUpdatedAt: Date | null;
  status: "scheduled" | "running" | "completed" | "cancelled";
  stops: ActiveStopState[];
  stopsReplaced: boolean;
  deactivated: boolean;
  lastUpdatedAt: Date;
}

export interface DrainedBatch {
  services: ActiveServiceState[];
  consists: ParsedConsistAllocation[];
  deletedRids: string[];
  deletedAllocationKeys: string[];
  deletedTrainKeys: Array<{ serviceDate: string; headcode: string }>;
  dirtyStopSeqsByRid?: Map<string, Set<number> | "all">;
}

export const MAX_PENDING_TS_RIDS = 8_000;
export const MAX_PENDING_TS_EVENTS_PER_RID = 10;
export const PENDING_TS_TTL_MS = 25 * 60_000;

function datesEqual(a: Date | null, b: Date | null): boolean {
  return (a?.getTime() ?? null) === (b?.getTime() ?? null);
}

function stringArraysEqual(
  a: readonly string[] | null | undefined,
  b: readonly string[] | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function numberArraysEqual(
  a: readonly number[] | null | undefined,
  b: readonly number[] | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function coachMetaEqual(
  a: readonly CoachMetaEntry[] | null | undefined,
  b: readonly CoachMetaEntry[] | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ca = a[i];
    const cb = b[i];
    if (
      ca.coachNumber !== cb.coachNumber ||
      ca.coachClass !== cb.coachClass ||
      ca.toiletType !== cb.toiletType ||
      ca.toiletStatus !== cb.toiletStatus
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Computes whole-minute delay by truncating sub-minute residuals toward zero
 * so +0m30s / +4m30s / +9m30s working-timetable offsets do not round upward
 * into false ORR On-Time or PPM failures.
 */
function diffMinutes(actual: Date | null, scheduled: Date | null): number | null {
  if (!actual || !scheduled) return null;
  return Math.trunc((actual.getTime() - scheduled.getTime()) / 60_000);
}

function buildBaseJoinKey(
  serviceDate: string,
  headcode: string | null,
  originTiploc: string,
  destTiploc: string,
): string | null {
  if (!headcode) return null;
  return `${serviceDate}|${headcode.toUpperCase()}|${originTiploc.toUpperCase()}|${destTiploc.toUpperCase()}`;
}

function getBaseKeyFromAllocationKey(allocationKey: string): {
  baseKey: string;
  timeSuffix: string | null;
} {
  const parts = allocationKey.split("|");
  return {
    baseKey: parts.slice(0, 4).join("|"),
    timeSuffix: parts.length >= 5 && parts[4] ? parts[4] : null,
  };
}

function isConsistCompatibleWithService(
  svc: Pick<ActiveServiceState, "tocCode" | "scheduledDeparture">,
  alloc: Pick<ParsedConsistAllocation, "responsibleRu" | "originDateTime">,
): boolean {
  if (alloc.responsibleRu && /^[A-Z]{2}$/i.test(alloc.responsibleRu.trim())) {
    if (
      canonicalizeTocCode(alloc.responsibleRu) !==
      canonicalizeTocCode(svc.tocCode)
    ) {
      return false;
    }
  }
  if (svc.scheduledDeparture && alloc.originDateTime) {
    const diffMs = Math.abs(
      svc.scheduledDeparture.getTime() - alloc.originDateTime.getTime(),
    );
    if (diffMs > 10 * 60_000) {
      return false;
    }
  }
  return true;
}

function findBestPreviousStop(
  prevStops: ActiveStopState[],
  usedIndices: Set<number>,
  tiploc: string,
  stopType: "OR" | "IP" | "DT",
  schedTime: Date | null,
): ActiveStopState | null {
  let bestIdx = -1;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let i = 0; i < prevStops.length; i++) {
    if (usedIndices.has(i)) continue;
    const prev = prevStops[i];
    if (prev.tiploc !== tiploc) continue;

    let score = prev.stopType === stopType ? 0 : 1_000_000;
    const prevTime = prev.scheduledDep ?? prev.scheduledArr;
    if (schedTime && prevTime) {
      score += Math.abs(schedTime.getTime() - prevTime.getTime()) / 1000;
    }
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestIdx >= 0) {
    usedIndices.add(bestIdx);
    return prevStops[bestIdx];
  }
  return null;
}

function findMatchingStop(
  svc: ActiveServiceState,
  loc: DarwinLocationUpdate,
): ActiveStopState | null {
  const candidates = svc.stops.filter((s) => s.tiploc === loc.tiploc);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  const anchor = svc.scheduledDeparture;
  const locSched =
    parseDarwinTime(svc.serviceDate, loc.scheduledDepRaw, anchor) ??
    parseDarwinTime(svc.serviceDate, loc.scheduledArrRaw, anchor) ??
    loc.scheduledDep ??
    loc.scheduledArr;

  if (locSched) {
    let best: ActiveStopState | null = null;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const c of candidates) {
      const cTime = c.scheduledDep ?? c.scheduledArr;
      if (!cTime) continue;
      const diff = Math.abs(cTime.getTime() - locSched.getTime());
      if (diff < bestDiff) {
        bestDiff = diff;
        best = c;
      }
    }
    if (best && bestDiff <= 20 * 60_000) {
      return best;
    }
  }

  // Fallback for circular routes (same TIPLOC at OR and DT) using arr/dep presence
  const hasArr = Boolean(loc.scheduledArrRaw || loc.actualArrRaw || loc.estimatedArrRaw);
  const hasDep = Boolean(loc.scheduledDepRaw || loc.actualDepRaw || loc.estimatedDepRaw);
  if (hasDep && !hasArr) {
    const orStop = candidates.find((c) => c.stopType === "OR");
    if (orStop) return orStop;
  }
  if (hasArr && !hasDep) {
    const dtStop = candidates.find((c) => c.stopType === "DT");
    if (dtStop) return dtStop;
  }

  return candidates[0];
}

function pickRepresentativeLoadingStop(
  svc: ActiveServiceState,
  now: Date,
): ActiveStopState | null {
  const withLoading = svc.stops.filter(
    (s) => !s.isCancelled && s.loadingPct != null,
  );
  if (withLoading.length === 0) return null;

  const actualStops = withLoading.filter(
    (s) => s.actualArr != null || s.actualDep != null,
  );
  if (actualStops.length > 0) {
    return actualStops[actualStops.length - 1];
  }

  const nowMs = now.getTime();
  const pastScheduled = withLoading.filter((s) => {
    const t = s.scheduledDep ?? s.scheduledArr;
    return t != null && t.getTime() <= nowMs;
  });
  if (pastScheduled.length > 0) {
    return pastScheduled[pastScheduled.length - 1];
  }

  return withLoading[0];
}

function findStopForLoading(
  svc: ActiveServiceState,
  tiploc: string,
  scheduledTime: Date | null,
): ActiveStopState | null {
  const candidates = svc.stops.filter((s) => s.tiploc === tiploc);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  if (scheduledTime) {
    let best: ActiveStopState | null = null;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const c of candidates) {
      const cTime = c.scheduledDep ?? c.scheduledArr;
      if (!cTime) continue;
      const diff = Math.abs(cTime.getTime() - scheduledTime.getTime());
      if (diff < bestDiff) {
        bestDiff = diff;
        best = c;
      }
    }
    if (best && bestDiff <= 20 * 60_000) {
      return best;
    }
  }

  return candidates[0];
}

export class TrainStateStore {
  private readonly services = new Map<string, ActiveServiceState>();
  private readonly ridsByJoinKey = new Map<string, Set<string>>();
  private readonly pendingConsistsByJoinKey = new Map<
    string,
    ParsedConsistAllocation[]
  >();
  private readonly pendingTsByRid = new Map<
    string,
    { events: DarwinTrainStatusEvent[]; firstSeenMs: number }
  >();
  private readonly dirtyRids = new Set<string>();
  private readonly dirtyStopsByRid = new Map<string, Set<number> | "all">();
  private readonly dirtyConsists = new Map<string, ParsedConsistAllocation>();
  private readonly deletedRids = new Set<string>();
  private readonly deletedAllocationKeys = new Set<string>();
  private readonly deletedTrainKeys = new Map<
    string,
    { serviceDate: string; headcode: string }
  >();
  private droppedPendingTsRids = 0;

  get activeCount(): number {
    return this.services.size;
  }

  get dirtyCount(): number {
    return (
      this.dirtyRids.size +
      this.dirtyConsists.size +
      this.deletedRids.size +
      this.deletedAllocationKeys.size +
      this.deletedTrainKeys.size
    );
  }

  get pendingTsCount(): number {
    return this.pendingTsByRid.size;
  }

  get droppedTsCount(): number {
    return this.droppedPendingTsRids;
  }

  getService(rid: string): ActiveServiceState | undefined {
    return this.services.get(rid);
  }

  private addRidJoinKey(joinKey: string | null, rid: string): void {
    if (!joinKey) return;
    let set = this.ridsByJoinKey.get(joinKey);
    if (!set) {
      set = new Set<string>();
      this.ridsByJoinKey.set(joinKey, set);
    }
    set.add(rid);
  }

  private removeRidJoinKey(joinKey: string | null, rid: string): void {
    if (!joinKey) return;
    const set = this.ridsByJoinKey.get(joinKey);
    if (!set) return;
    set.delete(rid);
    if (set.size === 0) {
      this.ridsByJoinKey.delete(joinKey);
    }
  }

  private markStopDirty(rid: string, stopSeq: number): void {
    const existing = this.dirtyStopsByRid.get(rid);
    if (existing === "all") return;
    if (existing) {
      existing.add(stopSeq);
    } else {
      this.dirtyStopsByRid.set(rid, new Set([stopSeq]));
    }
  }

  private markAllStopsDirty(rid: string): void {
    this.dirtyStopsByRid.set(rid, "all");
  }

  /**
   * Hydrates an existing service from database storage on worker startup so
   * incoming Darwin TS updates match their schedules immediately after restarts.
   */
  hydrateService(svc: ActiveServiceState): void {
    this.services.set(svc.rid, svc);
    const joinKey = buildBaseJoinKey(
      svc.serviceDate,
      svc.headcode,
      svc.originTiploc,
      svc.destTiploc,
    );
    this.addRidJoinKey(joinKey, svc.rid);
  }

  /**
   * Mirrors SQL-backfilled consist fields back into active memory so later
   * Darwin TS/formation flushes cannot overwrite Consist carriage counts.
   */
  syncBackfilledConsist(
    rid: string,
    fields: {
      carriageCount: number | null;
      totalSeats: number | null;
      totalLengthMm: number | null;
      fleetId: string | null;
      trainClass: string | null;
      unitNumbers: string[] | null;
      defectCount: number;
    },
  ): void {
    const svc = this.services.get(rid);
    if (!svc) return;
    if (fields.carriageCount != null && fields.carriageCount > 0) {
      svc.carriageCount = fields.carriageCount;
    }
    if (fields.totalSeats != null && fields.totalSeats > 0) {
      svc.totalSeats = fields.totalSeats;
    }
    if (fields.totalLengthMm != null && fields.totalLengthMm > 0) {
      svc.totalLengthMm = fields.totalLengthMm;
    }
    svc.fleetId = fields.fleetId ?? svc.fleetId;
    svc.trainClass = fields.trainClass ?? svc.trainClass;
    svc.unitNumbers =
      fields.unitNumbers && fields.unitNumbers.length > 0
        ? fields.unitNumbers
        : svc.unitNumbers;
    svc.defectCount = Math.max(svc.defectCount, fields.defectCount);
  }

  applyDarwinEvents(events: ParsedDarwinEvents): void {
    const now = events.messageTs;

    for (const sched of events.schedules) {
      if (sched.deleted) {
        this.applyDeletedSchedule(sched);
        continue;
      }
      if (!sched.isActive && !this.services.has(sched.rid)) continue;
      if (!sched.isPassenger || sched.stops.length < 2) continue;
      this.applySchedule(sched, now);
    }

    for (const ts of events.trainStatuses) {
      this.applyTrainStatus(ts, now);
    }

    for (const form of events.formations) {
      const svc = this.services.get(form.rid);
      if (!svc) continue;
      let touched = false;
      if (
        form.coaches &&
        form.coaches.length > 0 &&
        !coachMetaEqual(svc.coachMeta, form.coaches)
      ) {
        svc.coachMeta = form.coaches;
        touched = true;
      }
      const hasAuthoritativeConsist = Boolean(
        svc.carriageCount != null &&
          svc.carriageCount > 0 &&
          (svc.trainClass != null ||
            (svc.totalSeats != null && svc.totalSeats > 0)),
      );
      if (
        !hasAuthoritativeConsist &&
        isPlausibleCarriageCount(form.carriageCount, svc.tocCode, svc.trainClass)
      ) {
        if (svc.carriageCount == null || svc.carriageCount < form.carriageCount!) {
          svc.carriageCount = form.carriageCount;
          touched = true;
        }
      }
      if (touched) {
        svc.lastUpdatedAt = now;
        this.dirtyRids.add(svc.rid);
      }
    }

    if (events.typicalLoadings && events.typicalLoadings.length > 0) {
      for (const typ of events.typicalLoadings) {
        const svc = this.services.get(typ.rid);
        if (!svc) continue;
        let touched = false;
        if (
          typ.totalLoadingPct != null &&
          svc.typicalLoadingPct !== typ.totalLoadingPct
        ) {
          svc.typicalLoadingPct = typ.totalLoadingPct;
          touched = true;
        }
        if (typ.tiploc) {
          const stop = findStopForLoading(svc, typ.tiploc, typ.scheduledTime);
          if (stop) {
            let stopTouched = false;
            if (
              typ.totalLoadingPct != null &&
              stop.typicalLoadingPct !== typ.totalLoadingPct
            ) {
              stop.typicalLoadingPct = typ.totalLoadingPct;
              stopTouched = true;
            }
            if (
              typ.loadingCategory &&
              stop.loadingCategory !== typ.loadingCategory
            ) {
              stop.loadingCategory = typ.loadingCategory;
              stopTouched = true;
            }
            if (stopTouched) {
              this.markStopDirty(svc.rid, stop.stopSeq);
              touched = true;
            }
          }
        }
        if (touched) {
          svc.lastUpdatedAt = now;
          this.dirtyRids.add(svc.rid);
        }
      }
    }

    const loadingsByRid = new Map<string, ParsedDarwinEvents["loadings"]>();
    for (const loading of events.loadings) {
      const list = loadingsByRid.get(loading.rid);
      if (list) {
        list.push(loading);
      } else {
        loadingsByRid.set(loading.rid, [loading]);
      }
    }

    for (const [rid, list] of loadingsByRid.entries()) {
      const svc = this.services.get(rid);
      if (!svc) continue;
      if (svc.status === "cancelled" || svc.isCancelled) {
        continue;
      }
      const isCompleted = svc.status === "completed";
      if (isCompleted) {
        // Persist late-arriving stop readings onto completed runs for history &
        // station-by-station progression without restoring svc.liveLoading*.
        let stopTouched = false;
        for (const loading of list) {
          if (
            loading.clear ||
            !loading.tiploc ||
            (loading.totalLoadingPct == null && loading.coaches.length === 0)
          ) {
            continue;
          }
          const stop = findStopForLoading(
            svc,
            loading.tiploc,
            loading.scheduledTime,
          );
          if (!stop || stop.isCancelled) continue;
          let thisStopTouched = false;
          if (
            loading.totalLoadingPct != null &&
            stop.loadingPct !== loading.totalLoadingPct
          ) {
            stop.loadingPct = loading.totalLoadingPct;
            thisStopTouched = true;
          }
          if (loading.coaches.length > 0) {
            const nextLabels = loading.coaches.map((c) => c.coachNumber);
            const nextLoads = loading.coaches.map((c) => c.loadingPct);
            if (!stringArraysEqual(stop.coachLabels, nextLabels)) {
              stop.coachLabels = nextLabels;
              thisStopTouched = true;
            }
            if (!numberArraysEqual(stop.coachLoadings, nextLoads)) {
              stop.coachLoadings = nextLoads;
              thisStopTouched = true;
            }
          }
          if (
            loading.loadingCategory &&
            stop.loadingCategory !== loading.loadingCategory
          ) {
            stop.loadingCategory = loading.loadingCategory;
            thisStopTouched = true;
          }
          if (thisStopTouched) {
            this.markStopDirty(svc.rid, stop.stopSeq);
            stopTouched = true;
          }
        }
        if (stopTouched) {
          svc.lastUpdatedAt = now;
          this.dirtyRids.add(svc.rid);
        }
        continue;
      }
      if (
        svc.status === "scheduled" &&
        svc.scheduledDeparture != null &&
        svc.scheduledDeparture.getTime() > now.getTime() + 15 * 60_000
      ) {
        continue;
      }

      let touched = false;
      for (const loading of list) {
        if (loading.clear) {
          // Preserve stop-level telemetry already recorded at prior stations so
          // commuters and historical rollups see where the train filled/emptied.
          if (!loading.tiploc || loading.tiploc === svc.liveLoadingTiploc) {
            svc.liveLoadingCoaches = null;
            svc.liveLoadingPct = null;
            svc.liveLoadingTiploc = null;
            svc.liveLoadingSource = null;
          }
          touched = true;
          continue;
        }

        if (loading.coaches.length > 0) {
          svc.liveLoadingCoaches = loading.coaches;
          svc.liveLoadingSource = "coaches";
        } else if (loading.totalLoadingPct != null && svc.liveLoadingSource !== "coaches") {
          svc.liveLoadingSource = "train";
        }
        if (loading.tiploc && (loading.totalLoadingPct != null || loading.coaches.length > 0)) {
          const stop = findStopForLoading(
            svc,
            loading.tiploc,
            loading.scheduledTime,
          );
          if (stop) {
            if (loading.totalLoadingPct != null) {
              stop.loadingPct = loading.totalLoadingPct;
            }
            if (loading.coaches.length > 0) {
              stop.coachLabels = loading.coaches.map((c) => c.coachNumber);
              stop.coachLoadings = loading.coaches.map((c) => c.loadingPct);
            }
            if (loading.loadingCategory) {
              stop.loadingCategory = loading.loadingCategory;
            }
            this.markStopDirty(svc.rid, stop.stopSeq);
          }
        }
        touched = true;
      }

      if (!touched) continue;

      const nonClear = list.filter((l) => !l.clear);
      if (nonClear.length === 1) {
        if (nonClear[0].totalLoadingPct != null) {
          svc.liveLoadingPct = nonClear[0].totalLoadingPct;
        }
        svc.liveLoadingTiploc = nonClear[0].tiploc ?? svc.liveLoadingTiploc;
      } else if (nonClear.length > 1) {
        const rep = pickRepresentativeLoadingStop(svc, now);
        if (rep && rep.loadingPct != null) {
          svc.liveLoadingPct = rep.loadingPct;
          svc.liveLoadingTiploc = rep.tiploc;
        } else {
          for (let i = nonClear.length - 1; i >= 0; i--) {
            if (nonClear[i].totalLoadingPct != null) {
              svc.liveLoadingPct = nonClear[i].totalLoadingPct;
              svc.liveLoadingTiploc = nonClear[i].tiploc ?? svc.liveLoadingTiploc;
              break;
            }
          }
        }
      }

      svc.liveLoadingUpdatedAt = now;
      svc.lastUpdatedAt = now;
      this.dirtyRids.add(svc.rid);
    }

    for (const rid of events.deactivatedRids) {
      const svc = this.services.get(rid);
      if (svc) {
        const wasDeactivated = svc.deactivated;
        const prevCancelled = svc.stops.map((s) => s.isCancelled);
        svc.deactivated = true;
        this.recomputeServiceMetrics(svc);
        let stopsChanged = false;
        for (let i = 0; i < svc.stops.length; i++) {
          if (svc.stops[i].isCancelled !== prevCancelled[i]) {
            stopsChanged = true;
            break;
          }
        }
        if (stopsChanged) {
          this.markAllStopsDirty(rid);
        }
        svc.lastUpdatedAt = now;
        if (!wasDeactivated || stopsChanged) {
          this.dirtyRids.add(rid);
        }
      }
    }
  }

  applyConsistMessage(msg: ParsedConsistMessage): void {
    for (const key of msg.deletedAllocationKeys) {
      this.dirtyConsists.delete(key);
      this.deletedAllocationKeys.add(key);

      const { baseKey, timeSuffix } = getBaseKeyFromAllocationKey(key);
      const pendingList = this.pendingConsistsByJoinKey.get(baseKey);
      if (pendingList) {
        const filtered = pendingList.filter((p) => p.allocationKey !== key);
        if (filtered.length > 0) {
          this.pendingConsistsByJoinKey.set(baseKey, filtered);
        } else {
          this.pendingConsistsByJoinKey.delete(baseKey);
        }
      }

      const candidateRids = this.ridsByJoinKey.get(baseKey);
      if (candidateRids) {
        const serviceDate = baseKey.split("|")[0] ?? "";
        const targetTime = timeSuffix
          ? parseDarwinTime(serviceDate, timeSuffix)
          : null;
        for (const rid of candidateRids) {
          const svc = this.services.get(rid);
          if (!svc) continue;
          if (
            targetTime &&
            svc.scheduledDeparture &&
            Math.abs(svc.scheduledDeparture.getTime() - targetTime.getTime()) >
              10 * 60_000
          ) {
            continue;
          }
          this.clearConsistFromService(svc);
          this.dirtyRids.add(svc.rid);
        }
      }
    }

    for (const trainKey of msg.deletedTrainKeys) {
      const tk = `${trainKey.serviceDate}|${trainKey.headcode}`;
      this.deletedTrainKeys.set(tk, trainKey);

      for (const [allocKey] of this.dirtyConsists) {
        if (allocKey.startsWith(`${tk}|`)) {
          this.dirtyConsists.delete(allocKey);
        }
      }
      for (const [joinKey] of this.pendingConsistsByJoinKey) {
        if (joinKey === tk || joinKey.startsWith(`${tk}|`)) {
          this.pendingConsistsByJoinKey.delete(joinKey);
        }
      }
      for (const svc of this.services.values()) {
        if (
          svc.serviceDate === trainKey.serviceDate &&
          svc.headcode?.toUpperCase() === trainKey.headcode
        ) {
          this.clearConsistFromService(svc);
          this.dirtyRids.add(svc.rid);
        }
      }
    }

    this.applyConsistAllocations(msg.allocations);
  }

  applyConsistAllocations(allocs: ParsedConsistAllocation[]): void {
    for (const alloc of allocs) {
      this.deletedAllocationKeys.delete(alloc.allocationKey);
      this.dirtyConsists.set(alloc.allocationKey, alloc);

      const baseKey = buildBaseJoinKey(
        alloc.serviceDate,
        alloc.headcode,
        alloc.originTiploc,
        alloc.destTiploc,
      );
      if (!baseKey) continue;

      const candidateRids = this.ridsByJoinKey.get(baseKey);
      let matchedSvc: ActiveServiceState | null = null;
      if (candidateRids && candidateRids.size > 0) {
        let bestDiff = Number.POSITIVE_INFINITY;
        for (const rid of candidateRids) {
          const svc = this.services.get(rid);
          if (!svc || !isConsistCompatibleWithService(svc, alloc)) continue;
          const diff =
            svc.scheduledDeparture && alloc.originDateTime
              ? Math.abs(
                  svc.scheduledDeparture.getTime() -
                    alloc.originDateTime.getTime(),
                )
              : 0;
          if (diff < bestDiff) {
            bestDiff = diff;
            matchedSvc = svc;
          }
        }
      }

      if (matchedSvc) {
        this.mergeConsistIntoService(matchedSvc, alloc);
        this.dirtyRids.add(matchedSvc.rid);
        continue;
      }

      const existingPending = this.pendingConsistsByJoinKey.get(baseKey) ?? [];
      const nextPending = existingPending.filter(
        (p) => p.allocationKey !== alloc.allocationKey,
      );
      nextPending.push(alloc);
      this.pendingConsistsByJoinKey.set(baseKey, nextPending);
    }
  }

  private clearConsistFromService(svc: ActiveServiceState): void {
    svc.carriageCount = null;
    svc.totalSeats = null;
    svc.totalLengthMm = null;
    svc.fleetId = null;
    svc.trainClass = null;
    svc.unitNumbers = null;
    svc.defectCount = 0;
  }

  private mergeConsistIntoService(
    svc: ActiveServiceState,
    alloc: ParsedConsistAllocation,
  ): void {
    const effectiveClass = alloc.trainClass ?? svc.trainClass;
    const plausible = isPlausibleFormation({
      carriageCount: alloc.carriageCount,
      totalSeats: alloc.totalSeats,
      totalLengthMm: alloc.totalLengthMm,
      tocCode: svc.tocCode,
      trainClass: effectiveClass,
    });
    const seatsPlausible =
      plausible &&
      isPlausibleSeatCount({
        carriageCount: alloc.carriageCount,
        totalSeats: alloc.totalSeats,
        tocCode: svc.tocCode,
        trainClass: effectiveClass,
      });
    if (plausible) {
      if (alloc.carriageCount > 0) {
        svc.carriageCount = alloc.carriageCount;
      }
      svc.totalSeats = seatsPlausible ? alloc.totalSeats : null;
      if (alloc.totalLengthMm > 0) {
        svc.totalLengthMm = alloc.totalLengthMm;
      }
    }
    svc.fleetId = alloc.fleetId ?? svc.fleetId;
    svc.trainClass = effectiveClass;
    svc.unitNumbers =
      alloc.unitNumbers.length > 0 ? alloc.unitNumbers : svc.unitNumbers;
    svc.defectCount = alloc.defectCount;
  }

  /**
   * Per RDG RSPS5051 P75301004 §3.3.1, a schedule with deleted="true" was
   * removed from public display and must be treated as if it does not exist,
   * NOT counted as a passenger cancellation.
   */
  private applyDeletedSchedule(sched: DarwinScheduleEvent): void {
    const svc = this.services.get(sched.rid);
    if (svc) {
      const joinKey = buildBaseJoinKey(
        svc.serviceDate,
        svc.headcode,
        svc.originTiploc,
        svc.destTiploc,
      );
      this.removeRidJoinKey(joinKey, svc.rid);
      this.services.delete(sched.rid);
    }
    this.pendingTsByRid.delete(sched.rid);
    this.dirtyRids.delete(sched.rid);
    this.dirtyStopsByRid.delete(sched.rid);
    this.deletedRids.add(sched.rid);
  }

  private applySchedule(sched: DarwinScheduleEvent, now: Date): void {
    const first = sched.stops[0];
    const last = sched.stops[sched.stops.length - 1];
    const originTiploc = first.tiploc;
    const destTiploc = last.tiploc;

    // A circular route must have at least 3 calling points (e.g. OR -> IP -> DT)
    if (originTiploc === destTiploc && sched.stops.length < 3) {
      return;
    }

    this.deletedRids.delete(sched.rid);

    const existing = this.services.get(sched.rid);
    const prevStops = existing?.stops ?? [];
    const usedPrevIndices = new Set<number>();

    const nextStops: ActiveStopState[] = sched.stops.map((s) => {
      const prev = findBestPreviousStop(
        prevStops,
        usedPrevIndices,
        s.tiploc,
        s.stopType,
        s.scheduledDep ?? s.scheduledArr,
      );
      const actualArr = s.isCancelled ? null : (prev?.actualArr ?? null);
      const actualDep = s.isCancelled ? null : (prev?.actualDep ?? null);
      return {
        stopSeq: s.stopSeq,
        tiploc: s.tiploc,
        stopType: s.stopType,
        scheduledArr: s.scheduledArr,
        scheduledDep: s.scheduledDep,
        actualArr,
        actualDep,
        delayArrMin: diffMinutes(actualArr, s.scheduledArr ?? s.scheduledDep),
        delayDepMin: diffMinutes(actualDep, s.scheduledDep ?? s.scheduledArr),
        platform: s.isCancelled ? null : (prev?.platform ?? null),
        isCancelled: s.isCancelled,
        loadingPct: s.isCancelled ? null : (s.loadingPct ?? prev?.loadingPct ?? null),
        coachLabels: s.isCancelled ? null : (prev?.coachLabels ?? null),
        coachLoadings: s.isCancelled ? null : (prev?.coachLoadings ?? null),
        loadingCategory: s.isCancelled ? null : (prev?.loadingCategory ?? null),
        typicalLoadingPct: s.isCancelled ? null : (prev?.typicalLoadingPct ?? null),
      };
    });

    // Preserve dropped planned endpoint stops when a replacement schedule curtails
    // origin or destination so the train stays on its true planned route.
    let retainedCurtailment = false;
    if (existing && prevStops.length > sched.stops.length && usedPrevIndices.size > 0) {
      const existingTiplocSet = new Set(prevStops.map((s) => s.tiploc));
      const isSubset = sched.stops.every((s) => existingTiplocSet.has(s.tiploc));
      const droppedOrigin = first.tiploc !== existing.originTiploc;
      const droppedDest = last.tiploc !== existing.destTiploc;

      if (isSubset && (droppedOrigin || droppedDest)) {
        const minUsedIdx = Math.min(...usedPrevIndices);
        const maxUsedIdx = Math.max(...usedPrevIndices);
        for (let i = 0; i < prevStops.length; i++) {
          if (usedPrevIndices.has(i)) continue;
          const isOutsideTail =
            (droppedOrigin && i < minUsedIdx) || (droppedDest && i > maxUsedIdx);
          if (!isOutsideTail) continue;
          const prev = prevStops[i];
          nextStops.push({
            stopSeq: prev.stopSeq,
            tiploc: prev.tiploc,
            stopType: prev.stopType,
            scheduledArr: prev.scheduledArr,
            scheduledDep: prev.scheduledDep,
            actualArr: null,
            actualDep: null,
            delayArrMin: null,
            delayDepMin: null,
            platform: null,
            isCancelled: true,
            loadingPct: null,
          });
          retainedCurtailment = true;
        }
        if (retainedCurtailment) {
          const rank = (t: "OR" | "IP" | "DT") =>
            t === "OR" ? 0 : t === "IP" ? 1 : 2;
          nextStops.sort((a, b) => {
            const ta = (a.scheduledArr ?? a.scheduledDep)?.getTime() ?? null;
            const tb = (b.scheduledArr ?? b.scheduledDep)?.getTime() ?? null;
            if (ta != null && tb != null && ta !== tb) return ta - tb;
            const rd = rank(a.stopType) - rank(b.stopType);
            return rd !== 0 ? rd : a.stopSeq - b.stopSeq;
          });
          nextStops.forEach((s, idx) => {
            s.stopSeq = idx;
            s.stopType =
              idx === 0 ? "OR" : idx === nextStops.length - 1 ? "DT" : "IP";
          });
        }
      }
    }

    const effectiveFirst = nextStops[0];
    const effectiveLast = nextStops[nextStops.length - 1];
    const effectiveOriginTiploc = effectiveFirst.tiploc;
    const effectiveDestTiploc = effectiveLast.tiploc;

    const allCancelled = nextStops.every((s) => s.isCancelled);
    const anyCancelled = nextStops.some((s) => s.isCancelled);

    const svc: ActiveServiceState = existing ?? {
      rid: sched.rid,
      uid: sched.uid,
      headcode: sched.headcode,
      serviceDate: sched.ssd,
      tocCode: sched.tocCode,
      originTiploc: effectiveOriginTiploc,
      destTiploc: effectiveDestTiploc,
      scheduledDeparture:
        effectiveFirst.scheduledDep ?? effectiveFirst.scheduledArr,
      scheduledArrival: effectiveLast.scheduledArr ?? effectiveLast.scheduledDep,
      actualDeparture: null,
      actualArrival: null,
      delayMin: null,
      maxDelayMin: null,
      isCancelled: allCancelled,
      isPartCancelled: !allCancelled && anyCancelled,
      cancelReasonCode: sched.cancelReasonCode,
      lateReasonCode: null,
      delayRepayTier: "none",
      delayRepayEligible: false,
      carriageCount: null,
      totalSeats: null,
      totalLengthMm: null,
      fleetId: null,
      trainClass: null,
      unitNumbers: null,
      defectCount: 0,
      liveLoadingPct: null,
      liveLoadingCoaches: null,
      liveLoadingTiploc: null,
      liveLoadingUpdatedAt: null,
      status: allCancelled ? "cancelled" : "scheduled",
      stops: nextStops,
      stopsReplaced: true,
      deactivated: false,
      lastUpdatedAt: now,
    };

    const oldJoinKey = existing
      ? buildBaseJoinKey(
          existing.serviceDate,
          existing.headcode,
          existing.originTiploc,
          existing.destTiploc,
        )
      : null;

    svc.uid = sched.uid;
    svc.headcode = sched.headcode ?? svc.headcode;
    svc.tocCode = sched.tocCode !== "UNK" ? sched.tocCode : svc.tocCode;
    svc.originTiploc = effectiveOriginTiploc;
    svc.destTiploc = effectiveDestTiploc;
    svc.scheduledDeparture =
      effectiveFirst.scheduledDep ??
      effectiveFirst.scheduledArr ??
      svc.scheduledDeparture;
    svc.scheduledArrival =
      effectiveLast.scheduledArr ??
      effectiveLast.scheduledDep ??
      svc.scheduledArrival;
    svc.cancelReasonCode =
      sched.cancelReasonCode ??
      (allCancelled || anyCancelled ? svc.cancelReasonCode : null);
    svc.stops = nextStops;
    svc.stopsReplaced = true;

    this.recomputeServiceMetrics(svc);
    svc.lastUpdatedAt = now;

    this.services.set(svc.rid, svc);

    const newJoinKey = buildBaseJoinKey(
      svc.serviceDate,
      svc.headcode,
      svc.originTiploc,
      svc.destTiploc,
    );
    if (oldJoinKey && oldJoinKey !== newJoinKey) {
      this.removeRidJoinKey(oldJoinKey, svc.rid);
    }
    if (newJoinKey) {
      this.addRidJoinKey(newJoinKey, svc.rid);
      const pendingList = this.pendingConsistsByJoinKey.get(newJoinKey);
      if (pendingList && pendingList.length > 0) {
        let bestIdx = -1;
        let bestDiff = Number.POSITIVE_INFINITY;
        for (let i = 0; i < pendingList.length; i++) {
          const candidate = pendingList[i];
          if (!isConsistCompatibleWithService(svc, candidate)) continue;
          const diff =
            svc.scheduledDeparture && candidate.originDateTime
              ? Math.abs(
                  svc.scheduledDeparture.getTime() -
                    candidate.originDateTime.getTime(),
                )
              : 0;
          if (diff < bestDiff) {
            bestDiff = diff;
            bestIdx = i;
          }
        }
        if (bestIdx >= 0) {
          this.mergeConsistIntoService(svc, pendingList[bestIdx]);
          pendingList.splice(bestIdx, 1);
          if (pendingList.length === 0) {
            this.pendingConsistsByJoinKey.delete(newJoinKey);
          }
        }
      }
    }

    // Replay any TS updates that arrived before this schedule
    const pendingTs = this.pendingTsByRid.get(svc.rid);
    if (pendingTs) {
      this.pendingTsByRid.delete(svc.rid);
      for (const bufferedTs of pendingTs.events) {
        this.applyTrainStatus(bufferedTs, now);
      }
    }

    this.dirtyRids.add(svc.rid);
    this.markAllStopsDirty(svc.rid);
  }

  private applyTrainStatus(ts: DarwinTrainStatusEvent, now: Date): void {
    const svc = this.services.get(ts.rid);
    if (!svc) {
      if (
        ts.locations.length > 0 ||
        ts.lateReasonCode != null ||
        ts.cancelReasonCode != null
      ) {
        const existingBuf = this.pendingTsByRid.get(ts.rid);
        if (existingBuf) {
          if (existingBuf.events.length < MAX_PENDING_TS_EVENTS_PER_RID) {
            existingBuf.events.push(ts);
          }
        } else if (this.pendingTsByRid.size < MAX_PENDING_TS_RIDS) {
          this.pendingTsByRid.set(ts.rid, {
            events: [ts],
            firstSeenMs: now.getTime(),
          });
        } else {
          this.droppedPendingTsRids += 1;
        }
      }
      return;
    }

    let changed = false;

    if (ts.lateReasonCode != null && ts.lateReasonCode !== svc.lateReasonCode) {
      svc.lateReasonCode = ts.lateReasonCode;
      changed = true;
    }
    if (
      ts.cancelReasonCode != null &&
      ts.cancelReasonCode !== svc.cancelReasonCode
    ) {
      svc.cancelReasonCode = ts.cancelReasonCode;
      changed = true;
    }
    const hasAuthoritativeConsist = Boolean(
      svc.carriageCount != null &&
        svc.carriageCount > 0 &&
        (svc.trainClass != null || (svc.totalSeats != null && svc.totalSeats > 0)),
    );
    if (
      !hasAuthoritativeConsist &&
      ts.maxLength != null &&
      isPlausibleCarriageCount(ts.maxLength, svc.tocCode, svc.trainClass)
    ) {
      if (svc.carriageCount == null || svc.carriageCount < ts.maxLength) {
        svc.carriageCount = ts.maxLength;
        changed = true;
      }
    }

    for (const loc of ts.locations) {
      if (
        !hasAuthoritativeConsist &&
        loc.length != null &&
        isPlausibleCarriageCount(loc.length, svc.tocCode, svc.trainClass)
      ) {
        if (svc.carriageCount == null || svc.carriageCount < loc.length) {
          svc.carriageCount = loc.length;
          changed = true;
        }
      }

      const stop = findMatchingStop(svc, loc);
      if (!stop) {
        continue;
      }

      let stopChanged = false;
      const stopAnchor =
        stop.scheduledDep ?? stop.scheduledArr ?? svc.scheduledDeparture;

      if (stop.stopType !== "OR") {
        if (loc.scheduledArrRaw && (loc.hasPublicArr || !stop.scheduledArr)) {
          const parsedSchedArr = parseDarwinTime(
            svc.serviceDate,
            loc.scheduledArrRaw,
            stopAnchor,
          );
          if (
            parsedSchedArr &&
            (!stop.scheduledArr ||
              Math.abs(parsedSchedArr.getTime() - stop.scheduledArr.getTime()) <=
                2 * 3600_000)
          ) {
            if (!datesEqual(stop.scheduledArr, parsedSchedArr)) {
              stop.scheduledArr = parsedSchedArr;
              stopChanged = true;
            }
            if (stop.actualArr != null) {
              const nextDelay = diffMinutes(stop.actualArr, stop.scheduledArr);
              if (nextDelay !== stop.delayArrMin) {
                stop.delayArrMin = nextDelay;
                stopChanged = true;
              }
            }
          }
        }
      }
      if (stop.stopType !== "DT") {
        if (loc.scheduledDepRaw && (loc.hasPublicDep || !stop.scheduledDep)) {
          const parsedSchedDep = parseDarwinTime(
            svc.serviceDate,
            loc.scheduledDepRaw,
            stopAnchor,
          );
          if (
            parsedSchedDep &&
            (!stop.scheduledDep ||
              Math.abs(parsedSchedDep.getTime() - stop.scheduledDep.getTime()) <=
                2 * 3600_000)
          ) {
            if (!datesEqual(stop.scheduledDep, parsedSchedDep)) {
              stop.scheduledDep = parsedSchedDep;
              stopChanged = true;
            }
            if (stop.actualDep != null) {
              const nextDelay = diffMinutes(stop.actualDep, stop.scheduledDep);
              if (nextDelay !== stop.delayDepMin) {
                stop.delayDepMin = nextDelay;
                stopChanged = true;
              }
            }
          }
        }
      }

      if (stop.stopType !== "OR") {
        if (loc.arrAtRemoved) {
          if (stop.actualArr !== null || stop.delayArrMin !== null) {
            stop.actualArr = null;
            stop.delayArrMin = null;
            stopChanged = true;
          }
        } else if (loc.isArrActual) {
          const actualArr = loc.actualArrRaw
            ? parseDarwinTime(svc.serviceDate, loc.actualArrRaw, stopAnchor)
            : loc.actualArr;
          if (actualArr) {
            const nextDelay = diffMinutes(
              actualArr,
              stop.scheduledArr ?? stop.scheduledDep,
            );
            if (
              !datesEqual(stop.actualArr, actualArr) ||
              stop.delayArrMin !== nextDelay
            ) {
              stop.actualArr = actualArr;
              stop.delayArrMin = nextDelay;
              stopChanged = true;
            }
          }
        }
      }

      if (stop.stopType !== "DT") {
        if (loc.depAtRemoved) {
          if (stop.actualDep !== null || stop.delayDepMin !== null) {
            stop.actualDep = null;
            stop.delayDepMin = null;
            stopChanged = true;
          }
        } else if (loc.isDepActual) {
          const actualDep = loc.actualDepRaw
            ? parseDarwinTime(svc.serviceDate, loc.actualDepRaw, stopAnchor)
            : loc.actualDep;
          if (actualDep) {
            const nextDelay = diffMinutes(
              actualDep,
              stop.scheduledDep ?? stop.scheduledArr,
            );
            if (
              !datesEqual(stop.actualDep, actualDep) ||
              stop.delayDepMin !== nextDelay
            ) {
              stop.actualDep = actualDep;
              stop.delayDepMin = nextDelay;
              stopChanged = true;
            }
          }
        }
      }

      if (loc.suppressed) {
        if (stop.platform !== null) {
          stop.platform = null;
          stopChanged = true;
        }
      } else if (loc.platform) {
        if (stop.platform !== loc.platform) {
          stop.platform = loc.platform;
          stopChanged = true;
        }
      }
      if (loc.isCancelled) {
        if (
          !stop.isCancelled ||
          stop.actualArr !== null ||
          stop.actualDep !== null ||
          stop.delayArrMin !== null ||
          stop.delayDepMin !== null
        ) {
          stop.isCancelled = true;
          stop.actualArr = null;
          stop.actualDep = null;
          stop.delayArrMin = null;
          stop.delayDepMin = null;
          stopChanged = true;
        }
      } else if (
        (loc.isArrActual && stop.actualArr != null) ||
        (loc.isDepActual && stop.actualDep != null)
      ) {
        if (stop.isCancelled) {
          stop.isCancelled = false;
          stopChanged = true;
        }
      }

      if (stopChanged) {
        changed = true;
        this.markStopDirty(svc.rid, stop.stopSeq);
      }
    }

    svc.lastUpdatedAt = now;
    if (!changed) return;

    this.recomputeServiceMetrics(svc);
    this.dirtyRids.add(svc.rid);
  }

  recomputeServiceMetrics(svc: ActiveServiceState): void {
    if (svc.stops.length === 0) return;

    const first = svc.stops[0];
    const last = svc.stops[svc.stops.length - 1];

    svc.scheduledDeparture =
      first.scheduledDep ?? first.scheduledArr ?? svc.scheduledDeparture;
    svc.scheduledArrival =
      last.scheduledArr ?? last.scheduledDep ?? svc.scheduledArrival;

    const hasAnyActual = svc.stops.some(
      (s) => s.actualArr != null || s.actualDep != null,
    );

    if (svc.deactivated && !hasAnyActual && svc.cancelReasonCode != null) {
      for (const stop of svc.stops) {
        stop.isCancelled = true;
      }
      svc.isCancelled = true;
      svc.isPartCancelled = false;
    } else {
      const allCancelled = svc.stops.every((s) => s.isCancelled);
      const anyCancelled = svc.stops.some((s) => s.isCancelled);
      const nonCancelledCount = svc.stops.filter((s) => !s.isCancelled).length;
      // ORR Cancellations Score rule: running <50% of planned journey length = Full Cancellation
      const lessThanHalfRan =
        anyCancelled && nonCancelledCount < svc.stops.length / 2;

      svc.isCancelled = allCancelled || lessThanHalfRan;
      svc.isPartCancelled = !svc.isCancelled && anyCancelled;
    }

    svc.actualDeparture = !first.isCancelled
      ? (first.actualDep ?? first.actualArr)
      : null;
    svc.actualArrival = !last.isCancelled
      ? (last.actualArr ?? last.actualDep)
      : null;

    if (!svc.isCancelled && !last.isCancelled && svc.actualArrival != null) {
      const rawDelayMin = diffMinutes(
        svc.actualArrival,
        last.scheduledArr ?? last.scheduledDep,
      );
      svc.delayMin =
        rawDelayMin != null && svc.tocCode !== "CS" && rawDelayMin < -45
          ? null
          : rawDelayMin;
    } else {
      svc.delayMin = null;
    }

    let maxStopDelay: number | null = null;
    for (const s of svc.stops) {
      if (s.isCancelled) continue;
      for (const d of [s.delayArrMin, s.delayDepMin]) {
        if (d != null && (maxStopDelay == null || d > maxStopDelay)) {
          maxStopDelay = d;
        }
      }
    }
    svc.maxDelayMin = maxStopDelay;

    if (svc.isCancelled) {
      svc.status = "cancelled";
    } else if (svc.actualArrival != null) {
      svc.status = "completed";
    } else if (hasAnyActual) {
      svc.status = "running";
    } else {
      svc.status = "scheduled";
    }

    if (svc.status === "completed" || svc.status === "cancelled") {
      svc.liveLoadingPct = null;
      svc.liveLoadingCoaches = null;
      svc.liveLoadingTiploc = null;
      svc.liveLoadingUpdatedAt = null;
    }

    const dr = computeDelayRepay(
      svc.delayMin,
      svc.isCancelled || last.isCancelled,
      svc.tocCode,
    );
    svc.delayRepayTier = dr.tier;
    svc.delayRepayEligible = dr.eligible;
  }

  drainDirtyBatch(): DrainedBatch {
    const services: ActiveServiceState[] = [];
    const dirtyStopSeqsByRid = new Map<string, Set<number> | "all">();
    for (const rid of this.dirtyRids) {
      const svc = this.services.get(rid);
      if (svc) {
        services.push(svc);
        const dirtyStops = this.dirtyStopsByRid.get(rid);
        if (dirtyStops === "all") {
          dirtyStopSeqsByRid.set(rid, "all");
        } else if (dirtyStops && dirtyStops.size > 0) {
          dirtyStopSeqsByRid.set(rid, new Set(dirtyStops));
        }
      }
    }
    this.dirtyRids.clear();
    this.dirtyStopsByRid.clear();

    const consists = Array.from(this.dirtyConsists.values());
    this.dirtyConsists.clear();

    const deletedRids = Array.from(this.deletedRids);
    this.deletedRids.clear();

    const deletedAllocationKeys = Array.from(this.deletedAllocationKeys);
    this.deletedAllocationKeys.clear();

    const deletedTrainKeys = Array.from(this.deletedTrainKeys.values());
    this.deletedTrainKeys.clear();

    return {
      services,
      consists,
      deletedRids,
      deletedAllocationKeys,
      deletedTrainKeys,
      dirtyStopSeqsByRid,
    };
  }

  evictStale(nowMs = Date.now()): number {
    const ninetyMinutesMs = 90 * 60 * 1000;
    const twelveHoursMs = 12 * 3600 * 1000;
    let evicted = 0;

    for (const [rid, svc] of this.services.entries()) {
      const refMs =
        svc.scheduledArrival?.getTime() ??
        svc.scheduledDeparture?.getTime() ??
        svc.lastUpdatedAt.getTime();
      const ageMs = nowMs - refMs;

      const isTerminal =
        svc.status === "completed" || svc.status === "cancelled";
      if ((isTerminal && ageMs > ninetyMinutesMs) || ageMs > twelveHoursMs) {
        this.services.delete(rid);
        const joinKey = buildBaseJoinKey(
          svc.serviceDate,
          svc.headcode,
          svc.originTiploc,
          svc.destTiploc,
        );
        this.removeRidJoinKey(joinKey, rid);
        evicted += 1;
      }
    }

    for (const [key, list] of this.pendingConsistsByJoinKey.entries()) {
      const kept = list.filter((pending) => {
        const refMs =
          pending.originDateTime?.getTime() ?? pending.destDateTime?.getTime();
        return refMs == null || nowMs - refMs <= twelveHoursMs;
      });
      if (kept.length === 0) {
        this.pendingConsistsByJoinKey.delete(key);
      } else if (kept.length !== list.length) {
        this.pendingConsistsByJoinKey.set(key, kept);
      }
    }

    for (const [rid, buf] of this.pendingTsByRid.entries()) {
      if (nowMs - buf.firstSeenMs > PENDING_TS_TTL_MS) {
        this.pendingTsByRid.delete(rid);
        this.droppedPendingTsRids += 1;
      }
    }

    return evicted;
  }
}
