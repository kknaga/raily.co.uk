CREATE TABLE "consist_allocations" (
	"id" serial PRIMARY KEY NOT NULL,
	"allocation_key" text NOT NULL,
	"service_date" text NOT NULL,
	"headcode" text NOT NULL,
	"core_id" text,
	"responsible_ru" text,
	"origin_tiploc" text NOT NULL,
	"dest_tiploc" text NOT NULL,
	"origin_date_time" timestamp with time zone,
	"dest_date_time" timestamp with time zone,
	"rid" text,
	"unit_numbers" jsonb,
	"fleet_id" text,
	"train_class" text,
	"carriage_count" integer,
	"total_seats" integer,
	"total_length_mm" integer,
	"total_weight_tonnes" integer,
	"max_speed_mph" integer,
	"defect_count" integer DEFAULT 0 NOT NULL,
	"defects_json" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_fleet_stats" (
	"stat_date" text NOT NULL,
	"train_class" text NOT NULL,
	"fleet_ids" jsonb,
	"toc_codes" jsonb,
	"total_runs" integer DEFAULT 0 NOT NULL,
	"completed_runs" integer DEFAULT 0 NOT NULL,
	"on_time_3m_runs" integer DEFAULT 0 NOT NULL,
	"delayed_runs" integer DEFAULT 0 NOT NULL,
	"total_delay_min" integer DEFAULT 0 NOT NULL,
	"cancelled_runs" integer DEFAULT 0 NOT NULL,
	"dr15_runs" integer DEFAULT 0 NOT NULL,
	"avg_carriages" integer,
	"max_carriages" integer,
	"avg_seats" integer,
	"max_seats" integer,
	"total_defects" integer DEFAULT 0 NOT NULL,
	"runs_with_defects" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_fleet_stats_stat_date_train_class_pk" PRIMARY KEY("stat_date","train_class")
);
--> statement-breakpoint
CREATE TABLE "daily_operator_stats" (
	"stat_date" text NOT NULL,
	"toc_code" text NOT NULL,
	"total_runs" integer DEFAULT 0 NOT NULL,
	"completed_runs" integer DEFAULT 0 NOT NULL,
	"on_time_3m_runs" integer DEFAULT 0 NOT NULL,
	"on_time_5m_runs" integer DEFAULT 0 NOT NULL,
	"delayed_runs" integer DEFAULT 0 NOT NULL,
	"total_delay_min" integer DEFAULT 0 NOT NULL,
	"max_delay_min" integer DEFAULT 0 NOT NULL,
	"cancelled_runs" integer DEFAULT 0 NOT NULL,
	"part_cancelled_runs" integer DEFAULT 0 NOT NULL,
	"dr15_runs" integer DEFAULT 0 NOT NULL,
	"dr30_runs" integer DEFAULT 0 NOT NULL,
	"dr60_runs" integer DEFAULT 0 NOT NULL,
	"dr_eligible_runs" integer DEFAULT 0 NOT NULL,
	"loading_reported_runs" integer DEFAULT 0 NOT NULL,
	"avg_loading_pct" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_operator_stats_stat_date_toc_code_pk" PRIMARY KEY("stat_date","toc_code")
);
--> statement-breakpoint
CREATE TABLE "daily_route_stats" (
	"stat_date" text NOT NULL,
	"route_id" integer NOT NULL,
	"toc_code" text NOT NULL,
	"total_runs" integer DEFAULT 0 NOT NULL,
	"completed_runs" integer DEFAULT 0 NOT NULL,
	"on_time_3m_runs" integer DEFAULT 0 NOT NULL,
	"on_time_5m_runs" integer DEFAULT 0 NOT NULL,
	"delayed_runs" integer DEFAULT 0 NOT NULL,
	"total_delay_min" integer DEFAULT 0 NOT NULL,
	"max_delay_min" integer DEFAULT 0 NOT NULL,
	"cancelled_runs" integer DEFAULT 0 NOT NULL,
	"part_cancelled_runs" integer DEFAULT 0 NOT NULL,
	"dr15_runs" integer DEFAULT 0 NOT NULL,
	"dr30_runs" integer DEFAULT 0 NOT NULL,
	"dr60_runs" integer DEFAULT 0 NOT NULL,
	"dr_eligible_runs" integer DEFAULT 0 NOT NULL,
	"avg_duration_min" integer,
	"min_duration_min" integer,
	"max_duration_min" integer,
	"avg_carriages" integer,
	"max_carriages" integer,
	"avg_seats" integer,
	"max_seats" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_route_stats_stat_date_route_id_pk" PRIMARY KEY("stat_date","route_id")
);
--> statement-breakpoint
CREATE TABLE "daily_station_stats" (
	"stat_date" text NOT NULL,
	"tiploc" text NOT NULL,
	"station_name" text NOT NULL,
	"crs" text,
	"total_calls" integer DEFAULT 0 NOT NULL,
	"origin_count" integer DEFAULT 0 NOT NULL,
	"dest_count" integer DEFAULT 0 NOT NULL,
	"delayed_calls" integer DEFAULT 0 NOT NULL,
	"total_delay_min" integer DEFAULT 0 NOT NULL,
	"cancelled_calls" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_station_stats_stat_date_tiploc_pk" PRIMARY KEY("stat_date","tiploc")
);
--> statement-breakpoint
CREATE TABLE "routes" (
	"id" serial PRIMARY KEY NOT NULL,
	"origin_tiploc" text NOT NULL,
	"dest_tiploc" text NOT NULL,
	"slug" text NOT NULL,
	"origin_name" text NOT NULL,
	"dest_name" text NOT NULL,
	"origin_crs" text,
	"dest_crs" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_runs" (
	"rid" text PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"headcode" text,
	"service_date" text NOT NULL,
	"toc_code" text NOT NULL,
	"route_id" integer,
	"origin_tiploc" text NOT NULL,
	"dest_tiploc" text NOT NULL,
	"scheduled_departure" timestamp with time zone,
	"scheduled_arrival" timestamp with time zone,
	"actual_departure" timestamp with time zone,
	"actual_arrival" timestamp with time zone,
	"scheduled_duration_min" integer,
	"actual_duration_min" integer,
	"delay_min" integer,
	"max_delay_min" integer,
	"is_cancelled" boolean DEFAULT false NOT NULL,
	"is_part_cancelled" boolean DEFAULT false NOT NULL,
	"cancel_reason_code" integer,
	"late_reason_code" integer,
	"delay_repay_tier" text DEFAULT 'none' NOT NULL,
	"delay_repay_eligible" boolean DEFAULT false NOT NULL,
	"carriage_count" integer,
	"total_seats" integer,
	"total_length_mm" integer,
	"fleet_id" text,
	"train_class" text,
	"unit_numbers" jsonb,
	"defect_count" integer DEFAULT 0 NOT NULL,
	"live_loading_pct" integer,
	"live_loading_coaches" jsonb,
	"live_loading_tiploc" text,
	"live_loading_updated_at" timestamp with time zone,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_stops" (
	"rid" text NOT NULL,
	"stop_seq" integer NOT NULL,
	"service_date" text NOT NULL,
	"tiploc" text NOT NULL,
	"stop_type" text NOT NULL,
	"scheduled_arr" timestamp with time zone,
	"scheduled_dep" timestamp with time zone,
	"actual_arr" timestamp with time zone,
	"actual_dep" timestamp with time zone,
	"delay_arr_min" integer,
	"delay_dep_min" integer,
	"platform" text,
	"is_cancelled" boolean DEFAULT false NOT NULL,
	"loading_pct" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_stops_rid_stop_seq_pk" PRIMARY KEY("rid","stop_seq")
);
--> statement-breakpoint
CREATE TABLE "worker_heartbeats" (
	"feed_name" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'starting' NOT NULL,
	"last_message_at" timestamp with time zone,
	"last_flush_at" timestamp with time zone,
	"messages_processed" integer DEFAULT 0 NOT NULL,
	"active_in_memory" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD CONSTRAINT "daily_route_stats_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_runs" ADD CONSTRAINT "service_runs_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_stops" ADD CONSTRAINT "service_stops_rid_service_runs_rid_fk" FOREIGN KEY ("rid") REFERENCES "public"."service_runs"("rid") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "consist_allocations_key_idx" ON "consist_allocations" USING btree ("allocation_key");--> statement-breakpoint
CREATE INDEX "consist_allocations_date_idx" ON "consist_allocations" USING btree ("service_date");--> statement-breakpoint
CREATE INDEX "consist_allocations_rid_idx" ON "consist_allocations" USING btree ("rid");--> statement-breakpoint
CREATE INDEX "consist_allocations_class_idx" ON "consist_allocations" USING btree ("train_class","service_date");--> statement-breakpoint
CREATE INDEX "daily_fleet_stats_class_date_idx" ON "daily_fleet_stats" USING btree ("train_class","stat_date");--> statement-breakpoint
CREATE INDEX "daily_operator_stats_toc_date_idx" ON "daily_operator_stats" USING btree ("toc_code","stat_date");--> statement-breakpoint
CREATE INDEX "daily_route_stats_route_date_idx" ON "daily_route_stats" USING btree ("route_id","stat_date");--> statement-breakpoint
CREATE INDEX "daily_station_stats_tiploc_date_idx" ON "daily_station_stats" USING btree ("tiploc","stat_date");--> statement-breakpoint
CREATE UNIQUE INDEX "routes_origin_dest_idx" ON "routes" USING btree ("origin_tiploc","dest_tiploc");--> statement-breakpoint
CREATE UNIQUE INDEX "routes_slug_idx" ON "routes" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "service_runs_route_date_idx" ON "service_runs" USING btree ("route_id","service_date","scheduled_departure");--> statement-breakpoint
CREATE INDEX "service_runs_uid_date_idx" ON "service_runs" USING btree ("uid","service_date");--> statement-breakpoint
CREATE INDEX "service_runs_toc_date_idx" ON "service_runs" USING btree ("toc_code","service_date");--> statement-breakpoint
CREATE INDEX "service_runs_date_headcode_idx" ON "service_runs" USING btree ("service_date","headcode");--> statement-breakpoint
CREATE INDEX "service_runs_class_date_idx" ON "service_runs" USING btree ("train_class","service_date");--> statement-breakpoint
CREATE INDEX "service_runs_loading_idx" ON "service_runs" USING btree ("live_loading_updated_at");--> statement-breakpoint
CREATE INDEX "service_stops_date_idx" ON "service_stops" USING btree ("service_date");--> statement-breakpoint
CREATE INDEX "service_stops_tiploc_date_idx" ON "service_stops" USING btree ("tiploc","service_date");