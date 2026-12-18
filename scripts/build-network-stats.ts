import "dotenv/config";
import { closeDb } from "@/db";
import { refreshNetworkCrowdingStats } from "@/lib/queries/stats-builder";

async function main() {
  console.log("[build-network-stats] Building crowding_network_snapshots...");
  const res = await refreshNetworkCrowdingStats();
  console.log(
    `[build-network-stats] Done in ${(res.elapsedMs / 1000).toFixed(1)}s:`,
    res,
  );
  await closeDb();
}

main().catch(async (err) => {
  console.error("[build-network-stats] Failed:", err);
  await closeDb();
  process.exit(1);
});
