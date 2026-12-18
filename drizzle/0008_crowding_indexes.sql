CREATE INDEX IF NOT EXISTS "crowding_stop_rollups_tiploc_dow_slot_idx"
  ON "crowding_stop_rollups" ("tiploc", "dow", "slot_30m");
CREATE INDEX IF NOT EXISTS "crowding_stop_rollups_tiploc_route_idx"
  ON "crowding_stop_rollups" ("tiploc", "route_id");
