CREATE INDEX "consist_allocations_date_headcode_idx" ON "consist_allocations" USING btree ("service_date","headcode");--> statement-breakpoint
CREATE INDEX "routes_dest_tiploc_idx" ON "routes" USING btree ("dest_tiploc");--> statement-breakpoint
CREATE INDEX "service_runs_date_delay_idx" ON "service_runs" USING btree ("service_date","delay_min");--> statement-breakpoint
CREATE INDEX "service_runs_date_carriage_idx" ON "service_runs" USING btree ("service_date","carriage_count");