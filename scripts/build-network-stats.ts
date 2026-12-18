import "dotenv/config";
import { closeDb } from "@/db";
import {
  refreshCrowdingProfileTables,
  refreshNetworkCrowdingStats,
} from "@/lib/queries/stats-builder";

async function main() {
  console.log("[build-network-stats] Building crowding_network_snapshots...");
  const res = await refreshNetworkCrowdingStats();
  console.log(
    `[build-network-stats] Snapshots done in ${(res.elapsedMs / 1000).toFixed(1)}s:`,
    res,
  );

  console.log(
    "[build-network-stats] Building crowding_slot_profiles & crowding_month_profiles...",
  );
  const profRes = await refreshCrowdingProfileTables();
  console.log(
    `[build-network-stats] Profile tables done in ${(profRes.elapsedMs / 1000).toFixed(1)}s:`,
    profRes,
  );
  await closeDb();
}

main().catch(async (err) => {
  console.error("[build-network-stats] Failed:", err);
  await closeDb();
  process.exit(1);
});
