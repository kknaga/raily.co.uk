import type { CoachLoadingEntry } from "@/db/schema";
import type { ParsedConsistAllocation } from "@/lib/feeds/consist-parser";
import type {
  DarwinScheduleEvent,
  DarwinTrainStatusEvent,
  ParsedDarwinEvents,
} from "@/lib/feeds/darwin-parser";
import { computeDelayRepay } from "@/lib/rail/operators";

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
  defectCount: number;
  liveLoadingPct: number | null;
  liveLoadingCoaches: CoachLoadingEntry[] | null;
  liveLoadingTiploc: string | null;
  liveLoadingUpdatedAt: Date | null;
  status: "scheduled" | "running" | "completed" | "cancelled";
  stops: Map<string, ActiveStopState>;
  deactivated: boolean;
  lastUpdatedAt: Date;
}

export interface DrainedBatch {
  services: ActiveServiceState[];
  consists: ParsedConsistAllocation[];
}

function diffMinutes(actual: Date | null, scheduled: Date | null): number | null {
  if (!actual || !scheduled) return null;
  return Math.round((actual.getTime() - scheduled.getTime()) / 60_000);
}

function buildJoinKey(
  serviceDate: string,
  headcode: string | null,
  originTiploc: string,
  destTiploc: string,
): string | null {
  if (!headcode) return null;
  return `${serviceDate}|${headcode.toUpperCase()}|${originTiploc.toUpperCase()}|${destTiploc.toUpperCase()}`;
}

export class TrainStateStore {
  private readonly services = new Map<string, ActiveServiceState>();
  private readonly ridByJoinKey = new Map<string, string>();
  private readonly pendingConsists = new Map<string, ParsedConsistAllocation>();
  private readonly dirtyRids = new Set<string>();
  private readonly dirtyConsists = new Map<string, ParsedConsistAllocation>();

  get activeCount(): number {
    return this.services.size;
  }

  get dirtyCount(): number {
    return this.dirtyRids.size + this.dirtyConsists.size;
  }

  getService(rid: string): ActiveServiceState | undefined {
    return this.services.get(rid);
  }

  applyDarwinEvents(events: ParsedDarwinEvents): void {
    const now = events.messageTs;

    for (const sched of events.schedules) {
      if (!sched.isPassenger || sched.stops.length === 0) continue;
      this.applySchedule(sched, now);
    }

    for (const ts of events.trainStatuses) {
      this.applyTrainStatus(ts, now);
    }

    for (const form of events.formations) {
      const svc = this.services.get(form.rid);
      if (svc && form.carriageCount != null) {
        if (svc.carriageCount == null || svc.carriageCount < form.carriageCount) {
          svc.carriageCount = form.carriageCount;
        }
        svc.lastUpdatedAt = now;
        this.dirtyRids.add(svc.rid);
      }
    }

    for (const loading of events.loadings) {
      const svc = this.services.get(loading.rid);
      if (!svc) continue;
      if (loading.totalLoadingPct != null) {
        svc.liveLoadingPct = loading.totalLoadingPct;
      }
      if (loading.coaches.length > 0) {
        svc.liveLoadingCoaches = loading.coaches;
      }
      svc.liveLoadingTiploc = loading.tiploc ?? svc.liveLoadingTiploc;
      svc.liveLoadingUpdatedAt = now;

      if (loading.tiploc && loading.totalLoadingPct != null) {
        const stop = svc.stops.get(loading.tiploc);
        if (stop) {
          stop.loadingPct = loading.totalLoadingPct;
        }
      }
      svc.lastUpdatedAt = now;
      this.dirtyRids.add(svc.rid);
    }

    for (const rid of events.deactivatedRids) {
      const svc = this.services.get(rid);
      if (svc) {
        svc.deactivated = true;
        if (svc.status === "running" || svc.status === "scheduled") {
          svc.status = svc.isCancelled ? "cancelled" : "completed";
        }
        svc.lastUpdatedAt = now;
        this.dirtyRids.add(rid);
      }
    }
  }

  applyConsistAllocations(allocs: ParsedConsistAllocation[]): void {
    for (const alloc of allocs) {
      this.dirtyConsists.set(alloc.allocationKey, alloc);

      const matchedRid = this.ridByJoinKey.get(alloc.allocationKey);
      if (matchedRid) {
        const svc = this.services.get(matchedRid);
        if (svc) {
          this.mergeConsistIntoService(svc, alloc);
          this.dirtyRids.add(svc.rid);
          continue;
        }
      }

      this.pendingConsists.set(alloc.allocationKey, alloc);
    }
  }

  private mergeConsistIntoService(
    svc: ActiveServiceState,
    alloc: ParsedConsistAllocation,
  ): void {
    if (alloc.carriageCount > 0) {
      svc.carriageCount = alloc.carriageCount;
    }
    if (alloc.totalSeats > 0) {
      svc.totalSeats = alloc.totalSeats;
    }
    if (alloc.totalLengthMm > 0) {
      svc.totalLengthMm = alloc.totalLengthMm;
    }
    svc.fleetId = alloc.fleetId ?? svc.fleetId;
    svc.trainClass = alloc.trainClass ?? svc.trainClass;
    svc.unitNumbers =
      alloc.unitNumbers.length > 0 ? alloc.unitNumbers : svc.unitNumbers;
    svc.defectCount = alloc.defectCount;
  }

  private applySchedule(sched: DarwinScheduleEvent, now: Date): void {
    const first = sched.stops[0];
    const last = sched.stops[sched.stops.length - 1];
    const originTiploc = first.tiploc;
    const destTiploc = last.tiploc;

    const existing = this.services.get(sched.rid);
    const stops = existing?.stops ?? new Map<string, ActiveStopState>();

    for (const s of sched.stops) {
      const prev = stops.get(s.tiploc);
      stops.set(s.tiploc, {
        stopSeq: s.stopSeq,
        tiploc: s.tiploc,
        stopType: s.stopType,
        scheduledArr: s.scheduledArr,
        scheduledDep: s.scheduledDep,
        actualArr: prev?.actualArr ?? null,
        actualDep: prev?.actualDep ?? null,
        delayArrMin: prev?.delayArrMin ?? null,
        delayDepMin: prev?.delayDepMin ?? null,
        platform: prev?.platform ?? null,
        isCancelled: s.isCancelled || (prev?.isCancelled ?? false),
        loadingPct: prev?.loadingPct ?? null,
      });
    }

    const allCancelled =
      sched.stops.length > 0 && sched.stops.every((s) => s.isCancelled);
    const anyCancelled = sched.stops.some((s) => s.isCancelled);

    const svc: ActiveServiceState = existing ?? {
      rid: sched.rid,
      uid: sched.uid,
      headcode: sched.headcode,
      serviceDate: sched.ssd,
      tocCode: sched.tocCode,
      originTiploc,
      destTiploc,
      scheduledDeparture: first.scheduledDep ?? first.scheduledArr,
      scheduledArrival: last.scheduledArr ?? last.scheduledDep,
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
      stops,
      deactivated: false,
      lastUpdatedAt: now,
    };

    svc.uid = sched.uid;
    svc.headcode = sched.headcode ?? svc.headcode;
    svc.tocCode = sched.tocCode;
    svc.originTiploc = originTiploc;
    svc.destTiploc = destTiploc;
    svc.scheduledDeparture =
      first.scheduledDep ?? first.scheduledArr ?? svc.scheduledDeparture;
    svc.scheduledArrival =
      last.scheduledArr ?? last.scheduledDep ?? svc.scheduledArrival;
    svc.cancelReasonCode = sched.cancelReasonCode ?? svc.cancelReasonCode;
    if (allCancelled) {
      svc.isCancelled = true;
      svc.isPartCancelled = false;
      svc.status = "cancelled";
    } else if (anyCancelled) {
      svc.isPartCancelled = true;
    }

    this.recomputeServiceMetrics(svc);
    svc.lastUpdatedAt = now;

    this.services.set(svc.rid, svc);
    const joinKey = buildJoinKey(
      svc.serviceDate,
      svc.headcode,
      svc.originTiploc,
      svc.destTiploc,
    );
    if (joinKey) {
      this.ridByJoinKey.set(joinKey, svc.rid);
      const pending = this.pendingConsists.get(joinKey);
      if (pending) {
        this.mergeConsistIntoService(svc, pending);
        this.pendingConsists.delete(joinKey);
      }
    }

    this.dirtyRids.add(svc.rid);
  }

  private applyTrainStatus(ts: DarwinTrainStatusEvent, now: Date): void {
    let svc = this.services.get(ts.rid);
    if (!svc && ts.locations.length === 0) return;

    if (!svc) {
      const first = ts.locations[0];
      const last = ts.locations[ts.locations.length - 1];
      const stops = new Map<string, ActiveStopState>();
      ts.locations.forEach((loc, idx) => {
        stops.set(loc.tiploc, {
          stopSeq: idx,
          tiploc: loc.tiploc,
          stopType:
            idx === 0
              ? "OR"
              : idx === ts.locations.length - 1
                ? "DT"
                : "IP",
          scheduledArr: loc.scheduledArr,
          scheduledDep: loc.scheduledDep,
          actualArr: loc.actualArr,
          actualDep: loc.actualDep,
          delayArrMin: diffMinutes(loc.actualArr, loc.scheduledArr),
          delayDepMin: diffMinutes(loc.actualDep, loc.scheduledDep),
          platform: loc.platform,
          isCancelled: loc.isCancelled,
          loadingPct: null,
        });
      });

      svc = {
        rid: ts.rid,
        uid: ts.uid ?? ts.rid,
        headcode: null,
        serviceDate: ts.ssd,
        tocCode: "UNK",
        originTiploc: first.tiploc,
        destTiploc: last.tiploc,
        scheduledDeparture: first.scheduledDep ?? first.scheduledArr,
        scheduledArrival: last.scheduledArr ?? last.scheduledDep,
        actualDeparture: first.actualDep ?? first.actualArr,
        actualArrival: last.actualArr ?? last.actualDep,
        delayMin: null,
        maxDelayMin: null,
        isCancelled: false,
        isPartCancelled: false,
        cancelReasonCode: ts.cancelReasonCode,
        lateReasonCode: ts.lateReasonCode,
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
        status: "running",
        stops,
        deactivated: false,
        lastUpdatedAt: now,
      };
      this.services.set(svc.rid, svc);
    }

    if (ts.lateReasonCode != null) {
      svc.lateReasonCode = ts.lateReasonCode;
    }
    if (ts.cancelReasonCode != null) {
      svc.cancelReasonCode = ts.cancelReasonCode;
    }

    for (const loc of ts.locations) {
      let stop = svc.stops.get(loc.tiploc);
      if (!stop) {
        stop = {
          stopSeq: svc.stops.size,
          tiploc: loc.tiploc,
          stopType: "IP",
          scheduledArr: loc.scheduledArr,
          scheduledDep: loc.scheduledDep,
          actualArr: null,
          actualDep: null,
          delayArrMin: null,
          delayDepMin: null,
          platform: null,
          isCancelled: loc.isCancelled,
          loadingPct: null,
        };
        svc.stops.set(loc.tiploc, stop);
      }

      if (loc.scheduledArr) stop.scheduledArr = loc.scheduledArr;
      if (loc.scheduledDep) stop.scheduledDep = loc.scheduledDep;
      if (loc.actualArr) {
        stop.actualArr = loc.actualArr;
        stop.delayArrMin = diffMinutes(loc.actualArr, stop.scheduledArr);
      }
      if (loc.actualDep) {
        stop.actualDep = loc.actualDep;
        stop.delayDepMin = diffMinutes(loc.actualDep, stop.scheduledDep);
      }
      if (loc.platform) stop.platform = loc.platform;
      if (loc.isCancelled) stop.isCancelled = true;
      if (loc.length != null && loc.length > 0) {
        if (svc.carriageCount == null || svc.carriageCount < loc.length) {
          svc.carriageCount = loc.length;
        }
      }
    }

    this.recomputeServiceMetrics(svc);
    svc.lastUpdatedAt = now;
    this.dirtyRids.add(svc.rid);
  }

  private recomputeServiceMetrics(svc: ActiveServiceState): void {
    const orderedStops = Array.from(svc.stops.values()).sort(
      (a, b) => a.stopSeq - b.stopSeq,
    );
    if (orderedStops.length === 0) return;

    const first = orderedStops[0];
    const last = orderedStops[orderedStops.length - 1];

    svc.actualDeparture = first.actualDep ?? first.actualArr ?? svc.actualDeparture;
    svc.actualArrival = last.actualArr ?? last.actualDep ?? svc.actualArrival;

    const allCancelled = orderedStops.every((s) => s.isCancelled);
    const anyCancelled = orderedStops.some((s) => s.isCancelled);
    svc.isCancelled = allCancelled;
    svc.isPartCancelled = !allCancelled && anyCancelled;

    // Delay at destination, or latest recorded stop delay if still running
    let destDelay = diffMinutes(
      last.actualArr ?? last.actualDep,
      last.scheduledArr ?? last.scheduledDep,
    );

    let maxStopDelay: number | null = null;
    let hasAnyActual = false;
    for (const s of orderedStops) {
      if (s.actualArr || s.actualDep) {
        hasAnyActual = true;
      }
      for (const d of [s.delayArrMin, s.delayDepMin]) {
        if (d != null) {
          if (destDelay == null) destDelay = d;
          if (maxStopDelay == null || d > maxStopDelay) {
            maxStopDelay = d;
          }
        }
      }
    }

    svc.delayMin = destDelay ?? svc.delayMin;
    svc.maxDelayMin = maxStopDelay ?? svc.maxDelayMin;

    if (allCancelled) {
      svc.status = "cancelled";
    } else if (last.actualArr && last.actualArr.getTime() <= Date.now() + 60_000) {
      svc.status = "completed";
    } else if (svc.deactivated) {
      svc.status = "completed";
    } else if (hasAnyActual) {
      svc.status = "running";
    }

    const dr = computeDelayRepay(
      svc.delayMin,
      svc.isCancelled || svc.isPartCancelled,
      svc.tocCode,
    );
    svc.delayRepayTier = dr.tier;
    svc.delayRepayEligible = dr.eligible;
  }

  drainDirtyBatch(): DrainedBatch {
    const services: ActiveServiceState[] = [];
    for (const rid of this.dirtyRids) {
      const svc = this.services.get(rid);
      if (svc) services.push(svc);
    }
    this.dirtyRids.clear();

    const consists = Array.from(this.dirtyConsists.values());
    this.dirtyConsists.clear();

    return { services, consists };
  }

  evictStale(nowMs = Date.now()): number {
    const fourHoursMs = 4 * 3600 * 1000;
    const thirtySixHoursMs = 36 * 3600 * 1000;
    let evicted = 0;

    for (const [rid, svc] of this.services.entries()) {
      if (this.dirtyRids.has(rid)) continue;
      const anchorMs =
        svc.scheduledArrival?.getTime() ??
        svc.scheduledDeparture?.getTime() ??
        svc.lastUpdatedAt.getTime();
      const staleByArrival =
        (svc.status === "completed" || svc.status === "cancelled") &&
        nowMs - anchorMs > fourHoursMs;
      const staleByAge = nowMs - svc.lastUpdatedAt.getTime() > thirtySixHoursMs;

      if (staleByArrival || staleByAge) {
        const joinKey = buildJoinKey(
          svc.serviceDate,
          svc.headcode,
          svc.originTiploc,
          svc.destTiploc,
        );
        if (joinKey && this.ridByJoinKey.get(joinKey) === rid) {
          this.ridByJoinKey.delete(joinKey);
        }
        this.services.delete(rid);
        evicted += 1;
      }
    }

    for (const [key, alloc] of this.pendingConsists.entries()) {
      const dateMs = Date.parse(`${alloc.serviceDate}T00:00:00Z`);
      if (!Number.isNaN(dateMs) && nowMs - dateMs > thirtySixHoursMs) {
        this.pendingConsists.delete(key);
      }
    }

    return evicted;
  }
}
