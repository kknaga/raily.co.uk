import assert from "node:assert/strict";
import test from "node:test";
import { parseDarwinMessage, parseDarwinTime } from "./darwin-parser";

test("parseDarwinMessage unwraps envelope bytes and handles single Location object", () => {
  const envelope = JSON.stringify({
    destination: {
      name: "Consumer.rdmportal.VirtualTopic.PushPort-v18",
      destinationType: "queue",
    },
    messageType: "bytes",
    bytes: JSON.stringify({
      ts: "2026-11-27T15:39:02.8638717+00:00",
      version: "18.0",
      uR: {
        updateOrigin: "CIS",
        TS: {
          rid: "202611277688301",
          uid: "L88301",
          ssd: "2026-11-27",
          Location: {
            tpl: "ACHILCK",
            wta: "21:39",
            wtd: "21:39:30",
            pta: "21:39",
            ptd: "21:39",
            arr: { et: "21:39", src: "Darwin" },
            dep: { et: "21:39", src: "Darwin" },
            plat: "1",
          },
        },
      },
    }),
    timestamp: 1795793942864,
  });

  const parsed = parseDarwinMessage(envelope);
  assert.ok(parsed);
  assert.equal(parsed.trainStatuses.length, 1);
  assert.equal(parsed.trainStatuses[0].rid, "202611277688301");
  assert.equal(parsed.trainStatuses[0].locations.length, 1);
  assert.equal(parsed.trainStatuses[0].locations[0].tiploc, "ACHILCK");
  assert.equal(parsed.trainStatuses[0].locations[0].platform, "1");
});

test("parseDarwinMessage parses schedule, array locations, delays, reasons, and loading", () => {
  const directPayload = JSON.stringify({
    ts: "2026-11-27T16:10:00Z",
    version: "18.0",
    uR: {
      schedule: {
        rid: "202611271234567",
        uid: "C12345",
        trainId: "1A25",
        ssd: "2026-11-27",
        toc: "GW",
        isPassengerSvc: true,
        OR: { tpl: "PADTON", ptd: "23:45" },
        IP: { tpl: "RDNGSTN", pta: "00:10", ptd: "00:12" },
        DT: { tpl: "DIDCOTP", pta: "00:30" },
      },
      TS: {
        rid: "202611271234567",
        uid: "C12345",
        ssd: "2026-11-27",
        LateReason: 102,
        Location: [
          { tpl: "PADTON", ptd: "23:45", dep: { at: "23:46" }, length: 9 },
          { tpl: "DIDCOTP", pta: "00:30", arr: { at: "00:50" } },
        ],
      },
      formationLoading: {
        rid: "202611271234567",
        tpl: "RDNGSTN",
        coachLoading: [
          { coachNumber: "A", value: 65 },
          { coachNumber: "B", value: 75 },
        ],
      },
    },
  });

  const parsed = parseDarwinMessage(directPayload);
  assert.ok(parsed);
  assert.equal(parsed.schedules.length, 1);
  assert.equal(parsed.schedules[0].stops.length, 3);
  assert.equal(parsed.schedules[0].stops[0].tiploc, "PADTON");
  assert.equal(parsed.schedules[0].stops[2].tiploc, "DIDCOTP");

  // Midnight crossover check: 00:30 after 23:45 must roll to next day
  const dep = parsed.schedules[0].stops[0].scheduledDep!;
  const arr = parsed.schedules[0].stops[2].scheduledArr!;
  assert.equal(arr.getTime() - dep.getTime(), 45 * 60_000);

  assert.equal(parsed.trainStatuses[0].lateReasonCode, 102);
  assert.equal(parsed.trainStatuses[0].locations[0].length, 9);
  assert.equal(parsed.loadings.length, 1);
  assert.equal(parsed.loadings[0].totalLoadingPct, 70);
});

test("parseDarwinTime handles overnight rollover cleanly", () => {
  const anchor = parseDarwinTime("2026-11-27", "23:50")!;
  const nextMorning = parseDarwinTime("2026-11-27", "00:15", anchor)!;
  assert.equal(nextMorning.toISOString(), "2026-11-28T00:15:00.000Z");
});
