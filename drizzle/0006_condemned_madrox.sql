CREATE TABLE "planned_schedule_stops" (
	"uid" text NOT NULL,
	"start_date" text NOT NULL,
	"stp_indicator" text NOT NULL,
	"stop_seq" integer NOT NULL,
	"tiploc" text NOT NULL,
	"arr_hhmm" text,
	"dep_hhmm" text,
	"platform" text,
	CONSTRAINT "planned_schedule_stops_uid_start_date_stp_indicator_stop_seq_pk" PRIMARY KEY("uid","start_date","stp_indicator","stop_seq")
);
--> statement-breakpoint
CREATE TABLE "planned_schedules" (
	"uid" text NOT NULL,
	"start_date" text NOT NULL,
	"stp_indicator" text NOT NULL,
	"end_date" text NOT NULL,
	"days_mask" text NOT NULL,
	"bank_holiday_running" text,
	"headcode" text,
	"toc_code" text,
	"train_category" text,
	"origin_tiploc" text,
	"dest_tiploc" text,
	"route_id" integer,
	"dep_time_hhmm" text,
	"arr_time_hhmm" text,
	"duration_min" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "planned_schedules_uid_start_date_stp_indicator_pk" PRIMARY KEY("uid","start_date","stp_indicator")
);
--> statement-breakpoint
CREATE TABLE "timetable_ingest_log" (
	"object_name" text PRIMARY KEY NOT NULL,
	"generation" text NOT NULL,
	"source_kind" text NOT NULL,
	"file_sequence" integer,
	"records_processed" integer DEFAULT 0 NOT NULL,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "planned_schedule_stops" ADD CONSTRAINT "planned_schedule_stops_schedule_fk" FOREIGN KEY ("uid","start_date","stp_indicator") REFERENCES "public"."planned_schedules"("uid","start_date","stp_indicator") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_schedules" ADD CONSTRAINT "planned_schedules_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "planned_schedule_stops_tiploc_idx" ON "planned_schedule_stops" USING btree ("tiploc","uid","start_date","stp_indicator");--> statement-breakpoint
CREATE INDEX "planned_schedules_route_dates_idx" ON "planned_schedules" USING btree ("route_id","start_date","end_date");--> statement-breakpoint
CREATE INDEX "planned_schedules_uid_stp_idx" ON "planned_schedules" USING btree ("uid","stp_indicator","start_date","end_date");--> statement-breakpoint
CREATE INDEX "planned_schedules_end_date_idx" ON "planned_schedules" USING btree ("end_date");