import "dotenv/config";
import {
  createLandingZoneClient,
  resolveLandingZoneConfigFromEnv,
} from "@/lib/gcs/landing-zone";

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
    `[gcs:check] Checking gs://${config.bucket}/${config.prefix} (read-only)...`,
  );
  const client = createLandingZoneClient(config);
  const objects = await client.listObjects();

  if (objects.length === 0) {
    console.log(
      `[gcs:check] Bucket prefix gs://${config.bucket}/${config.prefix} is reachable and currently empty (0 objects).`,
    );
    return;
  }

  console.log(
    `[gcs:check] Found ${objects.length} object(s) under gs://${config.bucket}/${config.prefix}:`,
  );
  for (const obj of objects) {
    console.log(
      `  - ${obj.name} | kind=${obj.sourceKind} | size=${obj.sizeBytes} bytes | updated=${obj.updatedAt ?? "-"}`,
    );
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[gcs:check] Failed to reach GCS landing zone: ${message}`);
  process.exit(1);
});
