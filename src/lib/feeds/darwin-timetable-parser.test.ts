import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import zlib from "node:zlib";
import {
  parseDarwinJourneyXml,
  parseDarwinTimetableStream,
} from "./darwin-timetable-parser";

test("parseDarwinJourneyXml parses passenger Journey and skips ECS/freight", () => {
  const ecsXml = `<Journey rid="202612036701821" uid="C01821" trainId="5Y05" ssd="2026-12-03" toc="GR" trainCat="EE" isPassengerSvc="false">
    <OPOR tpl="HTONTMD" act="TB" wtd="05:24" />
    <OPDT tpl="NWCSTLE" act="TF" plat="3" wta="05:34" />
  </Journey>`;
  assert.equal(parseDarwinJourneyXml(ecsXml), null);

  const passXml = `<Journey rid="202612036701905" uid="C01905" trainId="1Y04" ssd="2026-12-03" toc="EC" trainCat="XX">
    <OR tpl="NWCSTLE" act="TB" plat="4" ptd="05:27" wtd="05:27" />
    <PP tpl="KEBGSJN" wtp="05:29" />
    <IP tpl="YORK" act="T " plat="3" pta="06:28" ptd="06:30" wta="06:27:30" wtd="06:30:30" />
    <DT tpl="PBRO" act="TF" plat="1" pta="07:45" wta="07:45" />
  </Journey>`;

  const parsed = parseDarwinJourneyXml(passXml);
  assert.ok(parsed);
  assert.equal(parsed.rid, "202612036701905");
  assert.equal(parsed.uid, "C01905");
  assert.equal(parsed.headcode, "1Y04");
  assert.equal(parsed.ssd, "2026-12-03");
  assert.equal(parsed.tocCode, "GR"); // EC canonicalized to GR
  assert.equal(parsed.originTiploc, "NWCSTLE");
  assert.equal(parsed.destTiploc, "PBRO");
  assert.equal(parsed.scheduledDurationMin, 138);
  assert.equal(parsed.stops.length, 3); // PP skipped
  assert.equal(parsed.stops[1].tiploc, "YORK");
  assert.equal(parsed.stops[1].platform, "3");
});

test("parseDarwinTimetableStream streams gzipped XML across chunk boundaries", async () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<PportTimetable timetableID="20261203020534">
  <Journey rid="202612030000001" uid="A00001" trainId="5A01" ssd="2026-12-03" toc="GW" isPassengerSvc="false">
    <OPOR tpl="PADTON" wtd="05:00" />
    <OPDT tpl="RDNGSTN" wta="05:30" />
  </Journey>
  <Journey rid="202612030000002" uid="A00002" trainId="1A02" ssd="2026-12-03" toc="GW" trainCat="XX">
    <OR tpl="PADTON" plat="1" ptd="08:00" />
    <DT tpl="RDNGSTN" plat="7" pta="08:25" />
  </Journey>
</PportTimetable>`;

  const gzBuf = zlib.gzipSync(Buffer.from(xml, "utf8"));
  // Split into tiny 23-byte chunks to exercise chunk-boundary XML slicing
  async function* chunked() {
    for (let i = 0; i < gzBuf.length; i += 23) {
      yield gzBuf.subarray(i, i + 23);
    }
  }

  const results = [];
  for await (const j of parseDarwinTimetableStream(Readable.from(chunked()))) {
    results.push(j);
  }

  assert.equal(results.length, 1);
  assert.equal(results[0].rid, "202612030000002");
  assert.equal(results[0].stops.length, 2);
});

test("parseDarwinJourneyXml preserves OR/IP/DT tie-breaker order for identical timestamps", () => {
  const xml = `<Journey rid="202612030000099" uid="A00099" trainId="2A99" ssd="2026-12-03" toc="SW" trainCat="OO">
    <DT tpl="WATRLMN" pta="08:10" />
    <IP tpl="CLPHMJM" pta="08:10" ptd="08:10" />
    <OR tpl="VXHL" ptd="08:10" />
  </Journey>`;
  const parsed = parseDarwinJourneyXml(xml);
  assert.ok(parsed);
  assert.deepEqual(
    parsed.stops.map((s) => [s.stopType, s.tiploc]),
    [
      ["OR", "VXHL"],
      ["IP", "CLPHMJM"],
      ["DT", "WATRLMN"],
    ],
  );
});
