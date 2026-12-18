ALTER TABLE "service_runs" ADD COLUMN IF NOT EXISTS "coach_meta" jsonb;
--> statement-breakpoint
ALTER TABLE "service_runs" ADD COLUMN IF NOT EXISTS "live_loading_source" text;
--> statement-breakpoint
ALTER TABLE "service_runs" ADD COLUMN IF NOT EXISTS "typical_loading_pct" integer;
--> statement-breakpoint
ALTER TABLE "service_stops" ADD COLUMN IF NOT EXISTS "coach_labels" text[];
--> statement-breakpoint
ALTER TABLE "service_stops" ADD COLUMN IF NOT EXISTS "coach_loadings" smallint[];
--> statement-breakpoint
ALTER TABLE "service_stops" ADD COLUMN IF NOT EXISTS "loading_category" text;
--> statement-breakpoint
ALTER TABLE "service_stops" ADD COLUMN IF NOT EXISTS "typical_loading_pct" integer;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "service_stops_loading_date_idx" ON "service_stops" USING btree ("service_date", "tiploc") WHERE "loading_pct" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "crowding_stop_rollups" (
	"year_month" text NOT NULL,
	"dow" integer NOT NULL,
	"slot_30m" integer NOT NULL,
	"route_id" integer NOT NULL,
	"tiploc" text NOT NULL,
	"toc_code" text NOT NULL,
	"coach_count" integer DEFAULT 0 NOT NULL,
	"sample_count" integer DEFAULT 0 NOT NULL,
	"sum_pct" integer DEFAULT 0 NOT NULL,
	"high_count" integer DEFAULT 0 NOT NULL,
	"very_high_count" integer DEFAULT 0 NOT NULL,
	"short_form_count" integer DEFAULT 0 NOT NULL,
	"coach_labels" text[],
	"coach_sum_pct" integer[],
	"coach_sample_cnt" integer[],
	"coach_high_cnt" integer[],
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "crowding_stop_rollups_year_month_dow_slot_30m_route_id_tiploc_toc_code_coach_count_pk" PRIMARY KEY("year_month","dow","slot_30m","route_id","tiploc","toc_code","coach_count")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "crowding_stop_rollups" ADD CONSTRAINT "crowding_stop_rollups_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "crowding_stop_rollups_tiploc_idx" ON "crowding_stop_rollups" USING btree ("tiploc","year_month","dow","slot_30m");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "crowding_stop_rollups_route_idx" ON "crowding_stop_rollups" USING btree ("route_id","tiploc","year_month");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "crowding_uid_profiles" (
	"uid" text NOT NULL,
	"tiploc" text NOT NULL,
	"dow_group" text NOT NULL,
	"toc_code" text NOT NULL,
	"coach_count" integer DEFAULT 0 NOT NULL,
	"sample_count" integer DEFAULT 0 NOT NULL,
	"avg_pct" integer,
	"p90_pct" integer,
	"coach_labels" text[],
	"coach_avg_pct" integer[],
	"coach_p90_pct" integer[],
	"short_form_rate_pct" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "crowding_uid_profiles_uid_tiploc_dow_group_pk" PRIMARY KEY("uid","tiploc","dow_group")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "crowding_uid_profiles_tiploc_idx" ON "crowding_uid_profiles" USING btree ("tiploc","dow_group");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "station_crowding_profiles" (
	"source" text NOT NULL,
	"period_key" text NOT NULL,
	"dow_group" text NOT NULL,
	"slot_15m" integer NOT NULL,
	"tiploc" text NOT NULL,
	"sample_count" integer DEFAULT 0 NOT NULL,
	"avg_crowding_pct" integer,
	"peak_crowding_pct" integer,
	"boarders_avg" integer,
	"alighters_avg" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "station_crowding_profiles_source_period_key_dow_group_slot_15m_tiploc_pk" PRIMARY KEY("source","period_key","dow_group","slot_15m","tiploc")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "station_crowding_profiles_tiploc_idx" ON "station_crowding_profiles" USING btree ("tiploc","source","dow_group");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "station_live_crowding" (
	"tiploc" text PRIMARY KEY NOT NULL,
	"naptan" text NOT NULL,
	"percentage_of_baseline" integer NOT NULL,
	"time_local" text,
	"am_peak_band" text,
	"pm_peak_band" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
