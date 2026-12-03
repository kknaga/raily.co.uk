import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import zlib from "node:zlib";
import {
  computeHhmmDurationMin,
  parseNwrHhmm,
  parseNwrScheduleLine,
  parseNwrScheduleStream,
} from "./nwr-schedule-parser";

test("parseNwrHhmm and computeHhmmDurationMin handle half-minutes and overnight rollover", () => {
  assert.equal(parseNwrHhmm("0815"), "0815");
  assert.equal(parseNwrHhmm("0815H"), "0815");
  assert.equal(parseNwrHhmm("2599"), null);
  assert.equal(computeHhmmDurationMin("0800", "0925"), 85);
  assert.equal(computeHhmmDurationMin("2340", "0025"), 45);
});

test("parseNwrScheduleLine parses header, passenger upsert, STP cancel, delete, and ignores freight", () => {
  const header = parseNwrScheduleLine(
    JSON.stringify({
      JsonTimetableV1: {
        timestamp: 1796257908,
        Metadata: { type: "full", sequence: 5312 },
      },
    }),
  );
  assert.deepEqual(header, {
    kind: "header",
    type: "full",
    sequence: 5312,
    timestamp: 1796257908,
  });

  const freight = parseNwrScheduleLine(
    JSON.stringify({
      JsonScheduleV1: {
        CIF_stp_indicator: "P",
        CIF_train_uid: "H02991",
        atoc_code: "ZZ",
        schedule_start_date: "2026-05-18",
        schedule_end_date: "2026-12-11",
        schedule_days_runs: "1111100",
        train_status: "F",
        transaction_type: "Create",
        schedule_segment: {
          signalling_id: "6R93",
          CIF_train_category: "B4",
          schedule_location: [
            { location_type: "LO", tiploc_code: "WLSDEUT", public_departure: null },
            { location_type: "LT", tiploc_code: "ACTONML", public_arrival: null },
          ],
        },
      },
    }),
  );
  assert.equal(freight, null);

  const cancel = parseNwrScheduleLine(
    JSON.stringify({
      JsonScheduleV1: {
        CIF_bank_holiday_running: null,
        CIF_stp_indicator: "C",
        CIF_train_uid: "H42168",
        schedule_days_runs: "1000000",
        schedule_start_date: "2026-12-01",
        schedule_end_date: "2026-12-07",
        train_status: " ",
        transaction_type: "Create",
      },
    }),
    "2026-12-03",
  );
  assert.deepEqual(cancel, {
    kind: "cancel",
    uid: "H42168",
    startDate: "2026-12-01",
    endDate: "2026-12-07",
    daysMask: "1000000",
    stpIndicator: "C",
    bankHolidayRunning: null,
  });

  const del = parseNwrScheduleLine(
    JSON.stringify({
      JsonScheduleV1: {
        CIF_stp_indicator: "P",
        CIF_train_uid: "H02991",
        schedule_start_date: "2026-05-18",
        transaction_type: "Delete",
      },
    }),
  );
  assert.deepEqual(del, {
    kind: "delete",
    uid: "H02991",
    startDate: "2026-05-18",
    stpIndicator: "P",
  });

  const passenger = parseNwrScheduleLine(
    JSON.stringify({
      JsonScheduleV1: {
        CIF_bank_holiday_running: null,
        CIF_stp_indicator: "P",
        CIF_train_uid: "W84282",
        atoc_code: "SR",
        train_status: "P",
        transaction_type: "Create",
        schedule_start_date: "2026-05-18",
        schedule_end_date: "2026-12-11",
        schedule_days_runs: "1111100",
        schedule_segment: {
          signalling_id: "2Y89",
          CIF_train_category: "OO",
          schedule_location: [
            { location_type: "LO", tiploc_code: "GLGC", public_departure: "2016", platform: "6" },
            { location_type: "LI", tiploc_code: "PASSPT", public_arrival: null, public_departure: null },
            { location_type: "LI", tiploc_code: "UDNGSTN", public_arrival: "2029", public_departure: "2029" },
            { location_type: "LT", tiploc_code: "EDINBUR", public_arrival: "2154", platform: "8W" },
          ],
        },
      },
    }),
    "2026-12-03",
  );
  assert.ok(passenger && passenger.kind === "upsert");
  assert.equal(passenger.uid, "W84282");
  assert.equal(passenger.tocCode, "SR");
  assert.equal(passenger.originTiploc, "GLGC");
  assert.equal(passenger.destTiploc, "EDINBUR");
  assert.equal(passenger.durationMin, 98);
  assert.equal(passenger.stops.length, 3);
  assert.equal(passenger.stops[1].tiploc, "UDNGSTN");
});

test("parseNwrScheduleStream skips expired schedules and streams valid records", async () => {
  const lines = [
    JSON.stringify({
      JsonTimetableV1: { timestamp: 1, Metadata: { type: "update", sequence: 10 } },
    }),
    JSON.stringify({
      JsonScheduleV1: {
        CIF_stp_indicator: "P",
        CIF_train_uid: "OLD001",
        atoc_code: "GW",
        train_status: "P",
        transaction_type: "Create",
        schedule_start_date: "2026-01-01",
        schedule_end_date: "2026-11-30",
        schedule_days_runs: "1111100",
        schedule_segment: {
          signalling_id: "1A01",
          CIF_train_category: "XX",
          schedule_location: [
            { location_type: "LO", tiploc_code: "PADTON", public_departure: "0800" },
            { location_type: "LT", tiploc_code: "RDNGSTN", public_arrival: "0825" },
          ],
        },
      },
    }),
    JSON.stringify({
      JsonScheduleV1: {
        CIF_stp_indicator: "N",
        CIF_train_uid: "NEW001",
        atoc_code: "GW",
        train_status: "P",
        transaction_type: "Create",
        schedule_start_date: "2026-12-03",
        schedule_end_date: "2026-12-20",
        schedule_days_runs: "1111100",
        schedule_segment: {
          signalling_id: "1A02",
          CIF_train_category: "XX",
          schedule_location: [
            { location_type: "LO", tiploc_code: "PADTON", public_departure: "0900" },
            { location_type: "LT", tiploc_code: "RDNGSTN", public_arrival: "0925" },
          ],
        },
      },
    }),
  ].join("\n");

  const gz = zlib.gzipSync(Buffer.from(lines, "utf8"));
  const events = [];
  for await (const ev of parseNwrScheduleStream(Readable.from([gz]), {
    minEndDate: "2026-12-03",
  })) {
    events.push(ev);
  }

  assert.equal(events.length, 2);
  assert.equal(events[0].kind, "header");
  assert.equal(events[1].kind, "upsert");
  if (events[1].kind === "upsert") {
    assert.equal(events[1].uid, "NEW001");
  }
});
