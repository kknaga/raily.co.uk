import "dotenv/config";
import { closeDb } from "@/db";
import {
  createLandingZoneClient,
  resolveLandingZoneConfigFromEnv,
} from "@/lib/gcs/landing-zone";
import { ingestLandingZoneTimetables } from "@/worker/timetable-ingestor";

async function main(): Promise<void> {
  const envConfig = resolveLandingZoneConfigFromEnv();
  const config = envConfig ?? {
    bucket: "dns-hole-data-landing",
    prefix: "/rail/",
    ...(process.env.GCS_KEY_FILE?.trim()
      ? { keyFilename: process.env.GCS_KEY_FILE.trim() }
      : {}),
  };

  console.log(
    `[timetables:ingest] Starting one-shot timetable ingest from gs://${config.bucket}/${config.prefix}...`,
  );
  const client = createLandingZoneClient(config);
  const summary = await ingestLandingZoneTimetables({ client });
  console.log("[timetables:ingest] Completed:", JSON.stringify(summary));
}

main()
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[timetables:ingest] Failed: ${message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
