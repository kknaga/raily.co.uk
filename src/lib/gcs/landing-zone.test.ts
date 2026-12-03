import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyLandingZoneFile,
  extractDarwinTimetableMeta,
  resolveLandingZoneConfigFromEnv,
  type LandingZoneObject,
} from "./landing-zone";
import {
  DEFAULT_GCS_POLL_INTERVAL_MS,
  MIN_GCS_POLL_INTERVAL_MS,
  TimetableLandingPoller,
} from "@/worker/timetable-poller";

test("classifyLandingZoneFile identifies expected NWR and Darwin filenames", () => {
  assert.equal(
    classifyLandingZoneFile("/rail/CIF_ALL_FULL_DAILY_toc-full.json.gz"),
    "nwr-full",
  );
  assert.equal(
    classifyLandingZoneFile("/rail/CIF_ALL_UPDATE_DAILY_toc-update-wed.json.gz"),
    "nwr-update",
  );
  assert.equal(
    classifyLandingZoneFile("/rail/CIF_ALL_UPDATE_DAILY_toc-update-mon.CIF.gz"),
    "nwr-cif",
  );
  assert.equal(
    classifyLandingZoneFile("/rail/PPTimetable/20261203020534_v8.xml.gz"),
    "darwin-timetable",
  );
  assert.equal(
    classifyLandingZoneFile("/rail/PPTimetable/20261203020534_v7.xml.gz"),
    "darwin-timetable",
  );
  assert.equal(
    classifyLandingZoneFile("/rail/PPTimetable/20261203020534_ref_v4.xml.gz"),
    "darwin-ref",
  );
  assert.equal(
    classifyLandingZoneFile("rail/PPTimetable_20261203030000_v8.xml.gz"),
    "darwin-timetable",
  );
  assert.equal(classifyLandingZoneFile("/rail/Test-File-Transfer.txt"), "unknown");

  assert.deepEqual(
    extractDarwinTimetableMeta("/rail/PPTimetable/20261203020534_v8.xml.gz"),
    { ttid: "20261203020534", version: 8 },
  );
  assert.equal(
    extractDarwinTimetableMeta("/rail/PPTimetable/20261203020534_ref_v4.xml.gz"),
    null,
  );
});

test("resolveLandingZoneConfigFromEnv preserves leading slash and defaults safely", () => {
  assert.equal(resolveLandingZoneConfigFromEnv({}), null);

  const cfg = resolveLandingZoneConfigFromEnv({
    GCS_TIMETABLE_BUCKET: "dns-hole-data-landing",
    GCS_TIMETABLE_PREFIX: "/rail",
    GCS_KEY_FILE: "/etc/secrets/gcs.json",
  });
  assert.deepEqual(cfg, {
    bucket: "dns-hole-data-landing",
    prefix: "/rail/",
    keyFilename: "/etc/secrets/gcs.json",
  });

  const defaultPrefixCfg = resolveLandingZoneConfigFromEnv({
    GCS_TIMETABLE_BUCKET: "dns-hole-data-landing",
  });
  assert.deepEqual(defaultPrefixCfg, {
    bucket: "dns-hole-data-landing",
    prefix: "/rail/",
  });
});

test("TimetableLandingPoller deduplicates (name, generation) and clamps poll interval", async () => {
  const batch1: LandingZoneObject[] = [
    {
      name: "rail/CIF_ALL_FULL_DAILY_toc-full.json.gz",
      basename: "CIF_ALL_FULL_DAILY_toc-full.json.gz",
      bucket: "dns-hole-data-landing",
      sizeBytes: 161_000_000,
      generation: "1001",
      updatedAt: "2026-12-03T00:35:00Z",
      md5Hash: "abc==",
      sourceKind: "nwr-full",
    },
  ];
  const batch2: LandingZoneObject[] = [
    batch1[0],
    {
      ...batch1[0],
      generation: "1002",
    },
  ];

  let callCount = 0;
  const discovered: string[] = [];
  const poller = new TimetableLandingPoller({
    client: {
      async listObjects() {
        callCount += 1;
        return callCount === 1 ? batch1 : batch2;
      },
    },
    intervalMs: 1_000, // below free-tier minimum -> clamped to 15 min
    onDiscovered: (obj) => {
      discovered.push(`${obj.name}#${obj.generation}`);
    },
    logger: { log() {}, warn() {}, error() {} },
  });

  assert.equal(poller.intervalMs, MIN_GCS_POLL_INTERVAL_MS);

  const defaultPoller = new TimetableLandingPoller({
    client: { async listObjects() { return []; } },
    logger: { log() {}, warn() {}, error() {} },
  });
  assert.equal(defaultPoller.intervalMs, DEFAULT_GCS_POLL_INTERVAL_MS);

  const res1 = await poller.pollOnce();
  assert.equal(res1.totalListed, 1);
  assert.equal(res1.newlyDiscovered.length, 1);

  const res2 = await poller.pollOnce();
  assert.equal(res2.totalListed, 2);
  assert.equal(res2.newlyDiscovered.length, 1);
  assert.deepEqual(discovered, [
    "rail/CIF_ALL_FULL_DAILY_toc-full.json.gz#1001",
    "rail/CIF_ALL_FULL_DAILY_toc-full.json.gz#1002",
  ]);
  assert.equal(poller.seenCount, 2);
});
