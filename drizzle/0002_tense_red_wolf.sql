ALTER TABLE "daily_route_stats" DROP CONSTRAINT "daily_route_stats_stat_date_route_id_pk";--> statement-breakpoint
ALTER TABLE "daily_route_stats" ADD CONSTRAINT "daily_route_stats_stat_date_route_id_toc_code_pk" PRIMARY KEY("stat_date","route_id","toc_code");--> statement-breakpoint
CREATE INDEX "daily_route_stats_toc_date_idx" ON "daily_route_stats" USING btree ("toc_code","stat_date");