ALTER TABLE "daily_fleet_stats" ADD COLUMN "evaluated_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_fleet_stats" ADD COLUMN "on_time_1m_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_fleet_stats" ADD COLUMN "ppm_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_fleet_stats" ADD COLUMN "part_cancelled_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_operator_stats" ADD COLUMN "evaluated_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_operator_stats" ADD COLUMN "on_time_1m_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_operator_stats" ADD COLUMN "ppm_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "evaluated_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "on_time_1m_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "ppm_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "duration_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "total_duration_min" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD COLUMN "avg_scheduled_duration_min" integer;--> statement-breakpoint
ALTER TABLE "routes" ADD COLUMN "is_circular" boolean DEFAULT false NOT NULL;