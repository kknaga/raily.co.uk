CREATE TABLE IF NOT EXISTS "crowding_slot_profiles" (
  "route_id" integer NOT NULL REFERENCES "routes"("id") ON DELETE CASCADE,
  "tiploc" text NOT NULL,
  "dow" integer NOT NULL,
  "slot_30m" integer NOT NULL,
  "toc_code" text NOT NULL,
  "coach_count" integer NOT NULL DEFAULT 0,
  "sample_count" integer NOT NULL DEFAULT 0,
  "sum_pct" integer NOT NULL DEFAULT 0,
  "high_count" integer NOT NULL DEFAULT 0,
  "very_high_count" integer NOT NULL DEFAULT 0,
  "short_form_count" integer NOT NULL DEFAULT 0,
  "coach_labels" text[],
  "coach_sum_pct" integer[],
  "coach_sample_cnt" integer[],
  "coach_high_cnt" integer[],
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("route_id", "tiploc", "dow", "slot_30m", "toc_code", "coach_count")
);

CREATE INDEX IF NOT EXISTS "crowding_slot_profiles_tiploc_dow_slot_idx"
  ON "crowding_slot_profiles" ("tiploc", "dow", "slot_30m");

CREATE TABLE IF NOT EXISTS "crowding_month_profiles" (
  "route_id" integer NOT NULL REFERENCES "routes"("id") ON DELETE CASCADE,
  "tiploc" text NOT NULL,
  "year_month" text NOT NULL,
  "dow_grp" text NOT NULL,
  "time_band" text NOT NULL,
  "toc_code" text NOT NULL,
  "coach_count" integer NOT NULL DEFAULT 0,
  "sample_count" integer NOT NULL DEFAULT 0,
  "sum_pct" integer NOT NULL DEFAULT 0,
  "high_count" integer NOT NULL DEFAULT 0,
  "short_form_count" integer NOT NULL DEFAULT 0,
  "coach_labels" text[],
  "coach_sum_pct" integer[],
  "coach_sample_cnt" integer[],
  "coach_high_cnt" integer[],
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY ("route_id", "tiploc", "year_month", "dow_grp", "time_band", "toc_code", "coach_count")
);
