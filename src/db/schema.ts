import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { DailyFormationCountsMap } from "@/lib/rail/formations";

const smallintArray = customType<{
  data: number[];
  driverData: number[] | string;
}>({
  dataType() {
    return "smallint[]";
  },
  toDriver(value: number[]) {
    return value;
  },
  fromDriver(value: number[] | string) {
    if (Array.isArray(value)) return value.map(Number);
    if (typeof value === "string" && value.startsWith("{") && value.endsWith("}")) {
      const inner = value.slice(1, -1);
      if (!inner) return [];
      return inner.split(",").map((s) => Number.parseInt(s, 10));
    }
    return [];
  },
});

export interface CoachLoadingEntry {
  coachNumber: string;
  loadingPct: number;
}

export interface CoachMetaEntry {
  coachNumber: string;
  coachClass?: string | null;
  toiletType?: string | null;
  toiletStatus?: string | null;
}

export interface ConsistDefectEntry {
  code: string | null;
  description: string | null;
  status: string | null;
}

export const routes = pgTable(
  "routes",
  {
    id: serial("id").primaryKey(),
    originTiploc: text("origin_tiploc").notNull(),
    destTiploc: text("dest_tiploc").notNull(),
    slug: text("slug").notNull(),
    originName: text("origin_name").notNull(),
    destName: text("dest_name").notNull(),
    originCrs: text("origin_crs"),
    destCrs: text("dest_crs"),
    isCircular: boolean("is_circular").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("routes_origin_dest_idx").on(
      table.originTiploc,
      table.destTiploc,
    ),
    uniqueIndex("routes_slug_idx").on(table.slug),
    index("routes_dest_tiploc_idx").on(table.destTiploc),
  ],
);

export const serviceRuns = pgTable(
  "service_runs",
  {
    rid: text("rid").primaryKey(),
    uid: text("uid").notNull(),
    headcode: text("headcode"),
    serviceDate: text("service_date").notNull(), // YYYY-MM-DD
    tocCode: text("toc_code").notNull(),
    routeId: integer("route_id").references(() => routes.id, {
      onDelete: "set null",
    }),
    originTiploc: text("origin_tiploc").notNull(),
    destTiploc: text("dest_tiploc").notNull(),
    scheduledDeparture: timestamp("scheduled_departure", { withTimezone: true }),
    scheduledArrival: timestamp("scheduled_arrival", { withTimezone: true }),
    actualDeparture: timestamp("actual_departure", { withTimezone: true }),
    actualArrival: timestamp("actual_arrival", { withTimezone: true }),
    scheduledDurationMin: integer("scheduled_duration_min"),
    actualDurationMin: integer("actual_duration_min"),
    delayMin: integer("delay_min"),
    maxDelayMin: integer("max_delay_min"),
    isCancelled: boolean("is_cancelled").notNull().default(false),
    isPartCancelled: boolean("is_part_cancelled").notNull().default(false),
    cancelReasonCode: integer("cancel_reason_code"),
    lateReasonCode: integer("late_reason_code"),
    delayRepayTier: text("delay_repay_tier").notNull().default("none"),
    delayRepayEligible: boolean("delay_repay_eligible").notNull().default(false),
    carriageCount: integer("carriage_count"),
    totalSeats: integer("total_seats"),
    totalLengthMm: integer("total_length_mm"),
    fleetId: text("fleet_id"),
    trainClass: text("train_class"),
    unitNumbers: jsonb("unit_numbers").$type<string[]>(),
    coachMeta: jsonb("coach_meta").$type<CoachMetaEntry[]>(),
    defectCount: integer("defect_count").notNull().default(0),
    liveLoadingPct: integer("live_loading_pct"),
    liveLoadingCoaches: jsonb("live_loading_coaches").$type<
      CoachLoadingEntry[]
    >(),
    liveLoadingTiploc: text("live_loading_tiploc"),
    liveLoadingSource: text("live_loading_source"),
    typicalLoadingPct: integer("typical_loading_pct"),
    liveLoadingUpdatedAt: timestamp("live_loading_updated_at", {
      withTimezone: true,
    }),
    status: text("status").notNull().default("scheduled"), // scheduled | running | completed | cancelled
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("service_runs_route_date_idx").on(
      table.routeId,
      table.serviceDate,
      table.scheduledDeparture,
    ),
    index("service_runs_uid_date_idx").on(table.uid, table.serviceDate),
    index("service_runs_toc_date_idx").on(table.tocCode, table.serviceDate),
    index("service_runs_date_headcode_idx").on(
      table.serviceDate,
      table.headcode,
    ),
    index("service_runs_class_date_idx").on(
      table.trainClass,
      table.serviceDate,
    ),
    index("service_runs_date_delay_idx").on(table.serviceDate, table.delayMin),
    index("service_runs_date_carriage_idx").on(
      table.serviceDate,
      table.carriageCount,
    ),
    index("service_runs_loading_idx").on(table.liveLoadingUpdatedAt),
  ],
);

export const serviceStops = pgTable(
  "service_stops",
  {
    rid: text("rid")
      .notNull()
      .references(() => serviceRuns.rid, { onDelete: "cascade" }),
    stopSeq: integer("stop_seq").notNull(),
    serviceDate: text("service_date").notNull(),
    tiploc: text("tiploc").notNull(),
    stopType: text("stop_type").notNull(), // OR | IP | DT
    scheduledArr: timestamp("scheduled_arr", { withTimezone: true }),
    scheduledDep: timestamp("scheduled_dep", { withTimezone: true }),
    actualArr: timestamp("actual_arr", { withTimezone: true }),
    actualDep: timestamp("actual_dep", { withTimezone: true }),
    delayArrMin: integer("delay_arr_min"),
    delayDepMin: integer("delay_dep_min"),
    platform: text("platform"),
    isCancelled: boolean("is_cancelled").notNull().default(false),
    loadingPct: integer("loading_pct"),
    coachLabels: text("coach_labels").array(),
    coachLoadings: smallintArray("coach_loadings"),
    loadingCategory: text("loading_category"),
    typicalLoadingPct: integer("typical_loading_pct"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.rid, table.stopSeq] }),
    index("service_stops_date_idx").on(table.serviceDate),
    index("service_stops_tiploc_date_idx").on(table.tiploc, table.serviceDate),
    index("service_stops_loading_any_date_idx")
      .on(table.serviceDate, table.tiploc)
      .where(sql`loading_pct IS NOT NULL OR coach_loadings IS NOT NULL`),
  ],
);

export const consistAllocations = pgTable(
  "consist_allocations",
  {
    id: serial("id").primaryKey(),
    allocationKey: text("allocation_key").notNull(),
    serviceDate: text("service_date").notNull(),
    headcode: text("headcode").notNull(),
    coreId: text("core_id"),
    responsibleRu: text("responsible_ru"),
    originTiploc: text("origin_tiploc").notNull(),
    destTiploc: text("dest_tiploc").notNull(),
    originDateTime: timestamp("origin_date_time", { withTimezone: true }),
    destDateTime: timestamp("dest_date_time", { withTimezone: true }),
    rid: text("rid"),
    unitNumbers: jsonb("unit_numbers").$type<string[]>(),
    fleetId: text("fleet_id"),
    trainClass: text("train_class"),
    carriageCount: integer("carriage_count"),
    totalSeats: integer("total_seats"),
    totalLengthMm: integer("total_length_mm"),
    totalWeightTonnes: integer("total_weight_tonnes"),
    maxSpeedMph: integer("max_speed_mph"),
    defectCount: integer("defect_count").notNull().default(0),
    defectsJson: jsonb("defects_json").$type<ConsistDefectEntry[]>(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("consist_allocations_key_idx").on(table.allocationKey),
    index("consist_allocations_date_idx").on(table.serviceDate),
    index("consist_allocations_rid_idx").on(table.rid),
    index("consist_allocations_class_idx").on(
      table.trainClass,
      table.serviceDate,
    ),
    index("consist_allocations_class_defects_idx")
      .on(table.trainClass, table.serviceDate)
      .where(sql`defect_count > 0 AND rid IS NOT NULL`),
    index("consist_allocations_unlinked_date_idx")
      .on(table.serviceDate, table.headcode)
      .where(sql`rid IS NULL`),
  ],
);

export const dailyRouteStats = pgTable(
  "daily_route_stats",
  {
    statDate: text("stat_date").notNull(),
    routeId: integer("route_id")
      .notNull()
      .references(() => routes.id, { onDelete: "cascade" }),
    tocCode: text("toc_code").notNull(),
    totalRuns: integer("total_runs").notNull().default(0),
    evaluatedRuns: integer("evaluated_runs").notNull().default(0),
    completedRuns: integer("completed_runs").notNull().default(0),
    onTime1mRuns: integer("on_time_1m_runs").notNull().default(0),
    onTime3mRuns: integer("on_time_3m_runs").notNull().default(0),
    onTime5mRuns: integer("on_time_5m_runs").notNull().default(0),
    ppmRuns: integer("ppm_runs").notNull().default(0),
    delayedRuns: integer("delayed_runs").notNull().default(0),
    totalDelayMin: integer("total_delay_min").notNull().default(0),
    maxDelayMin: integer("max_delay_min").notNull().default(0),
    cancelledRuns: integer("cancelled_runs").notNull().default(0),
    partCancelledRuns: integer("part_cancelled_runs").notNull().default(0),
    dr15Runs: integer("dr15_runs").notNull().default(0),
    dr30Runs: integer("dr30_runs").notNull().default(0),
    dr60Runs: integer("dr60_runs").notNull().default(0),
    drEligibleRuns: integer("dr_eligible_runs").notNull().default(0),
    durationRuns: integer("duration_runs").notNull().default(0),
    totalDurationMin: integer("total_duration_min").notNull().default(0),
    avgDurationMin: integer("avg_duration_min"),
    avgScheduledDurationMin: integer("avg_scheduled_duration_min"),
    schedDurationRuns: integer("sched_duration_runs").notNull().default(0),
    sumSchedDurationMin: integer("sum_sched_duration_min").notNull().default(0),
    minDurationMin: integer("min_duration_min"),
    maxDurationMin: integer("max_duration_min"),
    carriagesRuns: integer("carriages_runs").notNull().default(0),
    sumCarriages: integer("sum_carriages").notNull().default(0),
    avgCarriages: integer("avg_carriages"),
    maxCarriages: integer("max_carriages"),
    seatsRuns: integer("seats_runs").notNull().default(0),
    sumSeats: integer("sum_seats").notNull().default(0),
    avgSeats: integer("avg_seats"),
    maxSeats: integer("max_seats"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.statDate, table.routeId, table.tocCode] }),
    index("daily_route_stats_route_date_idx").on(table.routeId, table.statDate),
    index("daily_route_stats_toc_date_idx").on(table.tocCode, table.statDate),
  ],
);

export const dailyOperatorStats = pgTable(
  "daily_operator_stats",
  {
    statDate: text("stat_date").notNull(),
    tocCode: text("toc_code").notNull(),
    totalRuns: integer("total_runs").notNull().default(0),
    evaluatedRuns: integer("evaluated_runs").notNull().default(0),
    completedRuns: integer("completed_runs").notNull().default(0),
    onTime1mRuns: integer("on_time_1m_runs").notNull().default(0),
    onTime3mRuns: integer("on_time_3m_runs").notNull().default(0),
    onTime5mRuns: integer("on_time_5m_runs").notNull().default(0),
    ppmRuns: integer("ppm_runs").notNull().default(0),
    delayedRuns: integer("delayed_runs").notNull().default(0),
    totalDelayMin: integer("total_delay_min").notNull().default(0),
    maxDelayMin: integer("max_delay_min").notNull().default(0),
    cancelledRuns: integer("cancelled_runs").notNull().default(0),
    partCancelledRuns: integer("part_cancelled_runs").notNull().default(0),
    dr15Runs: integer("dr15_runs").notNull().default(0),
    dr30Runs: integer("dr30_runs").notNull().default(0),
    dr60Runs: integer("dr60_runs").notNull().default(0),
    drEligibleRuns: integer("dr_eligible_runs").notNull().default(0),
    loadingReportedRuns: integer("loading_reported_runs").notNull().default(0),
    sumLoadingPct: integer("sum_loading_pct").notNull().default(0),
    avgLoadingPct: integer("avg_loading_pct"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.statDate, table.tocCode] }),
    index("daily_operator_stats_toc_date_idx").on(
      table.tocCode,
      table.statDate,
    ),
  ],
);

export const dailyStationStats = pgTable(
  "daily_station_stats",
  {
    statDate: text("stat_date").notNull(),
    tiploc: text("tiploc").notNull(),
    stationName: text("station_name").notNull(),
    crs: text("crs"),
    totalCalls: integer("total_calls").notNull().default(0),
    observedCalls: integer("observed_calls").notNull().default(0),
    evaluatedCalls: integer("evaluated_calls").notNull().default(0),
    originCount: integer("origin_count").notNull().default(0),
    destCount: integer("dest_count").notNull().default(0),
    delayedCalls: integer("delayed_calls").notNull().default(0),
    totalDelayMin: integer("total_delay_min").notNull().default(0),
    cancelledCalls: integer("cancelled_calls").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.statDate, table.tiploc] }),
    index("daily_station_stats_tiploc_date_idx").on(
      table.tiploc,
      table.statDate,
    ),
  ],
);

export const dailyFleetStats = pgTable(
  "daily_fleet_stats",
  {
    statDate: text("stat_date").notNull(),
    trainClass: text("train_class").notNull(),
    fleetIds: jsonb("fleet_ids").$type<string[]>(),
    tocCodes: jsonb("toc_codes").$type<string[]>(),
    totalRuns: integer("total_runs").notNull().default(0),
    evaluatedRuns: integer("evaluated_runs").notNull().default(0),
    completedRuns: integer("completed_runs").notNull().default(0),
    onTime1mRuns: integer("on_time_1m_runs").notNull().default(0),
    onTime3mRuns: integer("on_time_3m_runs").notNull().default(0),
    ppmRuns: integer("ppm_runs").notNull().default(0),
    delayedRuns: integer("delayed_runs").notNull().default(0),
    totalDelayMin: integer("total_delay_min").notNull().default(0),
    cancelledRuns: integer("cancelled_runs").notNull().default(0),
    partCancelledRuns: integer("part_cancelled_runs").notNull().default(0),
    dr15Runs: integer("dr15_runs").notNull().default(0),
    carriagesRuns: integer("carriages_runs").notNull().default(0),
    sumCarriages: integer("sum_carriages").notNull().default(0),
    avgCarriages: integer("avg_carriages"),
    maxCarriages: integer("max_carriages"),
    seatsRuns: integer("seats_runs").notNull().default(0),
    sumSeats: integer("sum_seats").notNull().default(0),
    avgSeats: integer("avg_seats"),
    maxSeats: integer("max_seats"),
    formationCounts: jsonb("formation_counts").$type<DailyFormationCountsMap>(),
    totalDefects: integer("total_defects").notNull().default(0),
    runsWithDefects: integer("runs_with_defects").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.statDate, table.trainClass] }),
    index("daily_fleet_stats_class_date_idx").on(
      table.trainClass,
      table.statDate,
    ),
  ],
);

export const workerHeartbeats = pgTable("worker_heartbeats", {
  feedName: text("feed_name").primaryKey(),
  status: text("status").notNull().default("starting"),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
  lastFlushAt: timestamp("last_flush_at", { withTimezone: true }),
  messagesProcessed: integer("messages_processed").notNull().default(0),
  activeInMemory: integer("active_in_memory").notNull().default(0),
  lastError: text("last_error"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const timetableIngestLog = pgTable("timetable_ingest_log", {
  objectName: text("object_name").primaryKey(),
  generation: text("generation").notNull(),
  sourceKind: text("source_kind").notNull(),
  fileSequence: integer("file_sequence"),
  recordsProcessed: integer("records_processed").notNull().default(0),
  ingestedAt: timestamp("ingested_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const plannedSchedules = pgTable(
  "planned_schedules",
  {
    uid: text("uid").notNull(),
    startDate: text("start_date").notNull(), // YYYY-MM-DD
    stpIndicator: text("stp_indicator").notNull(), // P | O | N | C
    endDate: text("end_date").notNull(), // YYYY-MM-DD
    daysMask: text("days_mask").notNull(), // 7-char Mon-Sun bitmask
    bankHolidayRunning: text("bank_holiday_running"),
    headcode: text("headcode"),
    tocCode: text("toc_code"),
    trainCategory: text("train_category"),
    originTiploc: text("origin_tiploc"),
    destTiploc: text("dest_tiploc"),
    routeId: integer("route_id").references(() => routes.id, {
      onDelete: "set null",
    }),
    depTimeHhmm: text("dep_time_hhmm"),
    arrTimeHhmm: text("arr_time_hhmm"),
    durationMin: integer("duration_min"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.uid, table.startDate, table.stpIndicator],
    }),
    index("planned_schedules_route_dates_idx").on(
      table.routeId,
      table.startDate,
      table.endDate,
    ),
    index("planned_schedules_uid_stp_idx").on(
      table.uid,
      table.stpIndicator,
      table.startDate,
      table.endDate,
    ),
    index("planned_schedules_end_date_idx").on(table.endDate),
  ],
);

export const plannedScheduleStops = pgTable(
  "planned_schedule_stops",
  {
    uid: text("uid").notNull(),
    startDate: text("start_date").notNull(),
    stpIndicator: text("stp_indicator").notNull(),
    stopSeq: integer("stop_seq").notNull(),
    tiploc: text("tiploc").notNull(),
    arrHhmm: text("arr_hhmm"),
    depHhmm: text("dep_hhmm"),
    platform: text("platform"),
  },
  (table) => [
    primaryKey({
      columns: [table.uid, table.startDate, table.stpIndicator, table.stopSeq],
    }),
    foreignKey({
      columns: [table.uid, table.startDate, table.stpIndicator],
      foreignColumns: [
        plannedSchedules.uid,
        plannedSchedules.startDate,
        plannedSchedules.stpIndicator,
      ],
      name: "planned_schedule_stops_schedule_fk",
    }).onDelete("cascade"),
    index("planned_schedule_stops_tiploc_idx").on(
      table.tiploc,
      table.uid,
      table.startDate,
      table.stpIndicator,
    ),
  ],
);

export const crowdingStopRollups = pgTable(
  "crowding_stop_rollups",
  {
    yearMonth: text("year_month").notNull(), // YYYY-MM
    dow: integer("dow").notNull(), // 0 = Mon .. 6 = Sun (Europe/London)
    slot30m: integer("slot_30m").notNull(), // 0..47 (Europe/London 30-min bucket)
    routeId: integer("route_id")
      .notNull()
      .references(() => routes.id, { onDelete: "cascade" }),
    tiploc: text("tiploc").notNull(),
    tocCode: text("toc_code").notNull(),
    coachCount: integer("coach_count").notNull().default(0),
    sampleCount: integer("sample_count").notNull().default(0),
    sumPct: integer("sum_pct").notNull().default(0),
    highCount: integer("high_count").notNull().default(0), // >= 70%
    veryHighCount: integer("very_high_count").notNull().default(0), // >= 85%
    shortFormCount: integer("short_form_count").notNull().default(0),
    coachLabels: text("coach_labels").array(),
    coachSumPct: integer("coach_sum_pct").array(),
    coachSampleCnt: integer("coach_sample_cnt").array(),
    coachHighCnt: integer("coach_high_cnt").array(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.yearMonth,
        table.dow,
        table.slot30m,
        table.routeId,
        table.tiploc,
        table.tocCode,
        table.coachCount,
      ],
    }),
    index("crowding_stop_rollups_tiploc_idx").on(
      table.tiploc,
      table.yearMonth,
      table.dow,
      table.slot30m,
    ),
    index("crowding_stop_rollups_route_idx").on(
      table.routeId,
      table.tiploc,
      table.yearMonth,
    ),
    index("crowding_stop_rollups_tiploc_dow_slot_idx").on(
      table.tiploc,
      table.dow,
      table.slot30m,
    ),
    index("crowding_stop_rollups_tiploc_route_idx").on(
      table.tiploc,
      table.routeId,
    ),
  ],
);

export const crowdingUidProfiles = pgTable(
  "crowding_uid_profiles",
  {
    uid: text("uid").notNull(),
    tiploc: text("tiploc").notNull(),
    dowGroup: text("dow_group").notNull(), // weekday | sat | sun
    tocCode: text("toc_code").notNull(),
    coachCount: integer("coach_count").notNull().default(0),
    sampleCount: integer("sample_count").notNull().default(0),
    avgPct: integer("avg_pct"),
    p90Pct: integer("p90_pct"),
    coachLabels: text("coach_labels").array(),
    coachAvgPct: integer("coach_avg_pct").array(),
    coachP90Pct: integer("coach_p90_pct").array(),
    shortFormRatePct: integer("short_form_rate_pct").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.uid, table.tiploc, table.dowGroup] }),
    index("crowding_uid_profiles_tiploc_idx").on(table.tiploc, table.dowGroup),
  ],
);

export const stationCrowdingProfiles = pgTable(
  "station_crowding_profiles",
  {
    source: text("source").notNull(), // tfl_live | tfl_numbat | darwin_stops
    periodKey: text("period_key").notNull(), // YYYY-MM | NUMBAT-2025 | baseline
    dowGroup: text("dow_group").notNull(), // mon..sun or weekday | sat | sun
    slot15m: integer("slot_15m").notNull(), // 0..95
    tiploc: text("tiploc").notNull(),
    sampleCount: integer("sample_count").notNull().default(0),
    avgCrowdingPct: integer("avg_crowding_pct"),
    peakCrowdingPct: integer("peak_crowding_pct"),
    boardersAvg: integer("boarders_avg"),
    alightersAvg: integer("alighters_avg"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.source,
        table.periodKey,
        table.dowGroup,
        table.slot15m,
        table.tiploc,
      ],
    }),
    index("station_crowding_profiles_tiploc_idx").on(
      table.tiploc,
      table.source,
      table.dowGroup,
    ),
  ],
);

export const stationLiveCrowding = pgTable("station_live_crowding", {
  tiploc: text("tiploc").primaryKey(),
  naptan: text("naptan").notNull(),
  percentageOfBaseline: integer("percentage_of_baseline").notNull(), // 0..200 (%)
  timeLocal: text("time_local"),
  amPeakBand: text("am_peak_band"),
  pmPeakBand: text("pm_peak_band"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const crowdingNetworkSnapshots = pgTable("crowding_network_snapshots", {
  key: text("key").primaryKey(),
  payload: jsonb("payload").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const crowdingSlotProfiles = pgTable(
  "crowding_slot_profiles",
  {
    routeId: integer("route_id")
      .notNull()
      .references(() => routes.id, { onDelete: "cascade" }),
    tiploc: text("tiploc").notNull(),
    dow: integer("dow").notNull(),
    slot30m: integer("slot_30m").notNull(),
    tocCode: text("toc_code").notNull(),
    coachCount: integer("coach_count").notNull().default(0),
    sampleCount: integer("sample_count").notNull().default(0),
    sumPct: integer("sum_pct").notNull().default(0),
    highCount: integer("high_count").notNull().default(0),
    veryHighCount: integer("very_high_count").notNull().default(0),
    shortFormCount: integer("short_form_count").notNull().default(0),
    coachLabels: text("coach_labels").array(),
    coachSumPct: integer("coach_sum_pct").array(),
    coachSampleCnt: integer("coach_sample_cnt").array(),
    coachHighCnt: integer("coach_high_cnt").array(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.routeId,
        table.tiploc,
        table.dow,
        table.slot30m,
        table.tocCode,
        table.coachCount,
      ],
    }),
    index("crowding_slot_profiles_tiploc_dow_slot_idx").on(
      table.tiploc,
      table.dow,
      table.slot30m,
    ),
  ],
);

export const crowdingMonthProfiles = pgTable(
  "crowding_month_profiles",
  {
    routeId: integer("route_id")
      .notNull()
      .references(() => routes.id, { onDelete: "cascade" }),
    tiploc: text("tiploc").notNull(),
    yearMonth: text("year_month").notNull(),
    dowGrp: text("dow_grp").notNull(),
    timeBand: text("time_band").notNull(),
    tocCode: text("toc_code").notNull(),
    coachCount: integer("coach_count").notNull().default(0),
    sampleCount: integer("sample_count").notNull().default(0),
    sumPct: integer("sum_pct").notNull().default(0),
    highCount: integer("high_count").notNull().default(0),
    shortFormCount: integer("short_form_count").notNull().default(0),
    coachLabels: text("coach_labels").array(),
    coachSumPct: integer("coach_sum_pct").array(),
    coachSampleCnt: integer("coach_sample_cnt").array(),
    coachHighCnt: integer("coach_high_cnt").array(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.routeId,
        table.tiploc,
        table.yearMonth,
        table.dowGrp,
        table.timeBand,
        table.tocCode,
        table.coachCount,
      ],
    }),
  ],
);

export type RouteRow = typeof routes.$inferSelect;
export type ServiceRunRow = typeof serviceRuns.$inferSelect;
export type ServiceStopRow = typeof serviceStops.$inferSelect;
export type ConsistAllocationRow = typeof consistAllocations.$inferSelect;
export type PlannedScheduleRow = typeof plannedSchedules.$inferSelect;
export type PlannedScheduleStopRow = typeof plannedScheduleStops.$inferSelect;
