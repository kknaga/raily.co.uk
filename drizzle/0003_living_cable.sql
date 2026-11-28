ALTER TABLE "daily_fleet_stats" ADD COLUMN "carriages_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_fleet_stats" ADD COLUMN "sum_carriages" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_fleet_stats" ADD COLUMN "seats_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_fleet_stats" ADD COLUMN "sum_seats" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_operator_stats" ADD COLUMN "sum_loading_pct" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "sched_duration_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "sum_sched_duration_min" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "carriages_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "sum_carriages" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "seats_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "sum_seats" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_station_stats" ADD COLUMN "observed_calls" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_station_stats" ADD COLUMN "evaluated_calls" integer DEFAULT 0 NOT NULL;