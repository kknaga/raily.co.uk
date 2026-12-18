import assert from "node:assert/strict";
import test from "node:test";
import zlib from "node:zlib";
import { parseDarwinMessage, parseDarwinTime } from "./darwin-parser";

test("parseDarwinMessage unwraps envelope bytes, skips passing points, and separates forecasts from actuals", () => {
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
          Location: [
            {
              tpl: "ACHILCK",
              wta: "21:39",
              wtd: "21:39:30",
              pta: "21:39",
              ptd: "21:39",
              arr: { et: "21:39", src: "Darwin" },
              dep: { et: "21:39", src: "Darwin" },
              plat: "1",
            },
            {
              tpl: "PASSINGJN",
              wtp: "21:44",
              pass: { et: "21:44", src: "Darwin" },
            },
          ],
        },
      },
    }),
    timestamp: 1795793942864,
  });

  const parsed = parseDarwinMessage(envelope);
  assert.ok(parsed);
  assert.equal(parsed.trainStatuses.length, 1);
  assert.equal(parsed.trainStatuses[0].rid, "202611277688301");
  // Passing-point-only location must be excluded
  assert.equal(parsed.trainStatuses[0].locations.length, 1);
  assert.equal(parsed.trainStatuses[0].locations[0].tiploc, "ACHILCK");
  assert.equal(parsed.trainStatuses[0].locations[0].platform, "1");
  // Forecast (et) must NOT populate actualArr / actualDep
  assert.equal(parsed.trainStatuses[0].locations[0].isArrActual, false);
  assert.equal(parsed.trainStatuses[0].locations[0].actualArr, null);
  assert.equal(parsed.trainStatuses[0].locations[0].estimatedArrRaw, "21:39");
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
  assert.equal(parsed.trainStatuses[0].locations[0].isDepActual, true);
  assert.equal(parsed.loadings.length, 1);
  assert.equal(parsed.loadings[0].totalLoadingPct, 70);
});

test("parseDarwinMessage excludes operational-only OPOR/OPDT schedules, rail-replacement buses, and handles deleted/atRemoved", () => {
  const payload = JSON.stringify({
    ts: "2026-11-27T12:00:00Z",
    uR: {
      schedule: [
        {
          rid: "202611270000001",
          uid: "E00001",
          ssd: "2026-11-27",
          toc: "VT",
          isPassengerSvc: false,
          OPOR: { tpl: "WEMBLEY", wtd: "10:00" },
          OPDT: { tpl: "EUSTON", wta: "10:15" },
        },
        {
          rid: "202611270000002",
          uid: "B00002",
          ssd: "2026-11-27",
          toc: "GW",
          status: "B",
          trainCat: "BR",
          OR: { tpl: "RDNGSTN", ptd: "11:00" },
          DT: { tpl: "DIDCOTP", pta: "11:30" },
        },
        {
          rid: "202611270000003",
          uid: "P00003",
          ssd: "2026-11-27",
          toc: "VT",
          deleted: true,
          cancelReason: 112,
          OR: { tpl: "EUSTON", ptd: "12:00" },
          DT: { tpl: "GLGC", pta: "16:33" },
        },
      ],
      TS: {
        rid: "202611270000004",
        ssd: "2026-11-27",
        Location: {
          tpl: "EUSTON",
          ptd: "12:00",
          dep: { atRemoved: true, et: "12:05" },
        },
      },
    },
  });

  const parsed = parseDarwinMessage(payload)!;
  assert.equal(parsed.schedules[0].isPassenger, false);
  assert.equal(parsed.schedules[0].stops.length, 0);
  assert.equal(parsed.schedules[1].isPassenger, false);
  assert.equal(parsed.schedules[2].deleted, true);
  assert.equal(parsed.schedules[2].stops.every((s) => s.isCancelled), true);
  assert.equal(parsed.trainStatuses[0].locations[0].depAtRemoved, true);
  assert.equal(parsed.trainStatuses[0].locations[0].actualDep, null);
});

test("parseDarwinTime handles GMT, BST, post-midnight rollover, and early pre-midnight arrivals", () => {
  // Winter GMT
  const gmt = parseDarwinTime("2026-11-27", "10:00")!;
  assert.equal(gmt.toISOString(), "2026-11-27T10:00:00.000Z");

  // Summer BST (UTC+1): 10:00 UK local = 09:00 UTC
  const bst = parseDarwinTime("2026-07-15", "10:00")!;
  assert.equal(bst.toISOString(), "2026-07-15T09:00:00.000Z");

  // Post-midnight rollover (+1 day)
  const anchor = parseDarwinTime("2026-11-27", "23:50")!;
  const nextMorning = parseDarwinTime("2026-11-27", "00:15", anchor)!;
  assert.equal(nextMorning.toISOString(), "2026-11-28T00:15:00.000Z");

  // Early arrival before midnight (-1 day relative to 00:05 scheduled stop)
  const earlyAnchor = parseDarwinTime("2026-11-28", "00:05")!;
  const earlyActual = parseDarwinTime("2026-11-28", "23:59", earlyAnchor)!;
  assert.equal(earlyActual.toISOString(), "2026-11-27T23:59:00.000Z");
});

test("parseDarwinMessage ignores schedule avgLoading and Typical loading, filters operational portals, and sorts curtailed stops chronologically", () => {
  const payload = JSON.stringify({
    ts: "2026-11-28T07:09:21.4455423+00:00",
    version: "18.0",
    uR: {
      updateOrigin: "CIS",
      schedule: [
        {
          rid: "202611288086110",
          uid: "P86110",
          trainId: "1P08",
          ssd: "2026-11-28",
          toc: "SE",
          OR: { tpl: "DOVERP", ptd: "05:09", avgLoading: "3", wtd: "05:09" },
          IP: [
            { tpl: "PUDGMLL", pta: "05:11", ptd: "05:11" },
            { tpl: "KSNY", pta: "05:13", ptd: "05:13", avgLoading: "4" },
            { tpl: "BROMLYS", pta: "07:02", ptd: "07:03", avgLoading: "32" },
          ],
          DT: { tpl: "VICTRIE", pta: "07:21", avgLoading: "32" },
        },
        {
          rid: "202611288735191",
          uid: "W35191",
          trainId: "1L23",
          ssd: "2026-11-28",
          toc: "GW",
          OR: { tpl: "CRDFCEN", ptd: "14:41" },
          IP: [
            { tpl: "BRSTPWY", pta: "15:15", ptd: "15:17" },
            { tpl: "DIDCOTP", pta: "16:05", ptd: "16:06", can: true },
          ],
          DT: { tpl: "SWINDON", pta: "15:45" },
        },
      ],
      serviceLoading: [
        { rid: "202611288086110", tpl: "DOVERP", wtd: "05:09", ptd: "05:09", loadingPercentage: "3" },
        { rid: "202611288086110", tpl: "KSNY", wta: "05:13", pta: "05:13", loadingPercentage: { type: "Typical", "#text": "88" } },
        { rid: "202611288086110", tpl: "BROMLYS", pta: "07:02", ptd: "07:03", loadingPercentage: "32" },
        { rid: "202611288086110", tpl: "VICTRIE", pta: "07:21", loadingPercentage: "32", type: "Typical" },
      ],
      formationLoading: {
        rid: "202611288086110",
        tpl: "BROMLYS",
        loading: [
          { coachNumber: "1", value: 45 },
          { coachNumber: "2", "#text": "65" },
        ],
      },
    },
  });

  const parsed = parseDarwinMessage(payload)!;
  assert.equal(parsed.schedules.length, 2);
  // Schedule avgLoading must NOT populate stop.loadingPct, and operational portal PUDGMLL is excluded
  assert.deepEqual(
    parsed.schedules[0].stops.map((s) => ({ tpl: s.tiploc, loadingPct: s.loadingPct })),
    [
      { tpl: "DOVERP", loadingPct: null },
      { tpl: "KSNY", loadingPct: null },
      { tpl: "BROMLYS", loadingPct: null },
      { tpl: "VICTRIE", loadingPct: null },
    ],
  );

  // Curtailed train 1L23 sorts Swindon (15:45) BEFORE cancelled Didcot (16:05)
  assert.deepEqual(
    parsed.schedules[1].stops.map((s) => ({ tpl: s.tiploc, type: s.stopType })),
    [
      { tpl: "CRDFCEN", type: "OR" },
      { tpl: "BRSTPWY", type: "IP" },
      { tpl: "SWINDON", type: "DT" },
      { tpl: "DIDCOTP", type: "IP" },
    ],
  );

  // Only formationLoading + 2 live serviceLoading entries survive (Typical ones dropped)
  assert.equal(parsed.loadings.length, 3);
  assert.equal(parsed.loadings[0].coaches.length, 2);
  assert.equal(parsed.loadings[0].coaches[0].coachNumber, "1");
  assert.equal(parsed.loadings[0].coaches[0].loadingPct, 45);
  assert.equal(parsed.loadings[0].coaches[1].loadingPct, 65);
  assert.equal(parsed.loadings[0].totalLoadingPct, 55);
  assert.equal(parsed.loadings[1].tiploc, "DOVERP");
  assert.equal(parsed.loadings[1].totalLoadingPct, 3);
  assert.equal(parsed.loadings[2].tiploc, "BROMLYS");
  assert.equal(parsed.loadings[2].totalLoadingPct, 32);
});

test("parseDarwinMessage filters 0B00/0S00 non-rail services, preserves actual platform on cisPlatsup, and handles typical/alternate loading nodes", () => {
  const payload = JSON.stringify({
    ts: "2026-11-29T07:05:00Z",
    uR: {
      schedule: [
        {
          rid: "202611290000101",
          uid: "G05070",
          trainId: "0S00",
          ssd: "2026-11-29",
          toc: "SR",
          OR: { tpl: "DUNOON", ptd: "07:10" },
          DT: { tpl: "GOURPIE", pta: "07:35" },
        },
        {
          rid: "202611290000102",
          uid: "S00102",
          trainId: "0B00",
          ssd: "2026-11-29",
          toc: "SR",
          OR: { tpl: "EDINAIR", ptd: "08:00" },
          DT: { tpl: "HAYMRKT", pta: "08:25" },
        },
      ],
      TS: {
        rid: "202611290000201",
        ssd: "2026-11-29",
        Location: [
          {
            tpl: "EUSTON",
            pta: "07:00",
            arr: { et: "07:00" },
            plat: { cisPlatsup: true, value: "9" },
          },
          {
            tpl: "EUSTON",
            ptd: "07:15",
            dep: { at: "07:15" },
            plat: { cisPlatsup: true, _: "9" },
          },
        ],
      },
      formationLoading: [
        {
          rid: "202611290000201",
          tpl: "EUSTON",
          coachLoading: [
            { coachNumber: "A", category: "Typical", content: "94" },
          ],
        },
        {
          rid: "202611290000201",
          tpl: "WATFDJ",
        },
        {
          rid: "202611290000201",
          tpl: "MILTNKC",
          coachLoading: [
            { coachNumber: "1", _: "42" },
            { coachNumber: "2", $t: "58" },
          ],
        },
      ],
    },
  });

  const parsed = parseDarwinMessage(payload)!;
  assert.equal(parsed.schedules[0].isPassenger, false);
  assert.equal(parsed.schedules[1].isPassenger, false);

  const tsLocs = parsed.trainStatuses[0].locations;
  assert.equal(tsLocs[0].platform, null);
  assert.equal(tsLocs[1].platform, "9");

  // First formationLoading had coachLoading children (even though Typical) -> must NOT emit clear:true
  // Second formationLoading had no loading fields -> emits clear:true
  // Third formationLoading parses _ and $t coach percentages
  assert.equal(parsed.loadings.length, 2);
  assert.equal(parsed.loadings[0].tiploc, "WATFDJ");
  assert.equal(parsed.loadings[0].clear, true);
  assert.equal(parsed.loadings[1].tiploc, "MILTNKC");
  assert.deepEqual(parsed.loadings[1].coaches, [
    { coachNumber: "1", loadingPct: 42 },
    { coachNumber: "2", loadingPct: 58 },
  ]);
});

test("parseDarwinMessage does not mix working arrival wta with public departure ptd on pick-up-only IP stops", () => {
  const payload = JSON.stringify({
    ts: "2026-12-02T17:00:00Z",
    uR: {
      schedule: {
        rid: "202612026704572",
        uid: "C04572",
        trainId: "1S25",
        ssd: "2026-12-02",
        toc: "CS",
        OR: { tpl: "EUSTON", ptd: "23:45" },
        IP: { tpl: "WATFDJ", wta: "00:11", wtd: "00:12", ptd: "00:10" },
        DT: { tpl: "GLGC", pta: "07:30" },
      },
    },
  });

  const parsed = parseDarwinMessage(payload)!;
  assert.equal(parsed.schedules.length, 1);
  const wfj = parsed.schedules[0].stops[1];
  assert.equal(wfj.tiploc, "WATFDJ");
  assert.equal(wfj.scheduledArr, null);
  assert.equal(wfj.scheduledDep?.toISOString(), "2026-12-03T00:10:00.000Z");
});

test("parseDarwinMessage canonicalizes legacy TOC aliases on schedules", () => {
  const payload = JSON.stringify({
    ts: "2026-12-02T17:00:00Z",
    uR: {
      schedule: {
        rid: "202612026704999",
        uid: "C04999",
        trainId: "1P10",
        ssd: "2026-12-02",
        toc: "GA",
        OR: { tpl: "NRCH", ptd: "08:00" },
        DT: { tpl: "LIVST", pta: "09:50" },
      },
    },
  });

  const parsed = parseDarwinMessage(payload)!;
  assert.equal(parsed.schedules.length, 1);
  assert.equal(parsed.schedules[0].tocCode, "LE");
});

test("parseDarwinMessage decodes base64 PushPort v18 XML envelopes across TS, schedules, formations, loadings, and deactivations", () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<Pport xmlns:s5="http://www.thalesgroup.com/rtti/PushPort/Schedules/v5"
       xmlns:fml="http://www.thalesgroup.com/rtti/PushPort/Formations/v1"
       xmlns:fml3="http://www.thalesgroup.com/rtti/PushPort/Formations/v3"
       xmlns:fc="http://www.thalesgroup.com/rtti/PushPort/Forecasts/v4"
       ts="2026-12-14T11:36:17.5451447+00:00"
       version="18.0"
       xmlns="http://www.thalesgroup.com/rtti/PushPort/v18">
  <uR updateOrigin="TD">
    <schedule rid="202612148720517" uid="W20517" trainId="9R64" ssd="2026-12-14" toc="XR" trainCat="XX">
      <s5:OR tpl="ABWDXR" act="TB" ptd="10:16" wtd="10:16" />
      <s5:PP tpl="PLUMSTD" wtp="10:18" />
      <s5:IP tpl="PADTON" pta="10:42" ptd="10:43" />
      <s5:DT tpl="RDNGSTN" act="TF" pta="11:41" wta="11:41" />
    </schedule>
    <schedule rid="202612148720999" uid="W20999" ssd="2026-12-14" toc="XR" deleted="true">
      <s5:cancelReason>112</s5:cancelReason>
      <s5:OR tpl="ABWDXR" ptd="11:00" />
      <s5:DT tpl="RDNGSTN" pta="12:15" />
    </schedule>
    <schedule rid="202612140000888" uid="E00888" ssd="2026-12-14" toc="GW" isPassengerSvc="false">
      <s5:OR tpl="PADTON" ptd="11:00" />
      <s5:DT tpl="RDNGSTN" pta="11:30" />
    </schedule>
    <TS rid="202612148720517" uid="W20517" ssd="2026-12-14">
      <fc:LateReason>586</fc:LateReason>
      <fc:Location tpl="ABWDXR" wtd="10:16" ptd="10:16">
        <fc:dep at="10:17" atClass="Automatic" src="TD" />
        <fc:plat platsrc="A" conf="true">4</fc:plat>
        <fc:length src="CIS">9</fc:length>
      </fc:Location>
      <fc:Location tpl="RDNGSTN" wta="11:41" pta="11:41">
        <fc:arr at="11:43" atClass="Automatic" src="TD" />
        <fc:dep et="11:44" src="Darwin" />
        <fc:plat platsup="true">2</fc:plat>
      </fc:Location>
      <fc:Location tpl="PADTON" wta="10:42" pta="10:42" canc="true" />
      <fc:Location tpl="PLUMSTD" wtp="10:18">
        <fc:pass at="10:19" src="TD" />
      </fc:Location>
    </TS>
    <scheduleFormations rid="202612148720517">
      <fml3:formation fid="202612148720517-001">
        <fml3:coaches>
          <fml3:coach coachNumber="1" />
          <fml3:coach coachNumber="2" />
          <fml3:coach coachNumber="3" />
        </fml3:coaches>
      </fml3:formation>
    </scheduleFormations>
    <formationLoading fid="202612148720517-001" rid="202612148720517" tpl="PADTON" wta="10:42" pta="10:42">
      <fml:loading coachNumber="1">21</fml:loading>
      <fml:loading coachNumber="2">39</fml:loading>
    </formationLoading>
    <formationLoading fid="202612148720517-001" rid="202612148720517" tpl="WATFDJ" />
    <deactivated rid="202612140000777" />
  </uR>
</Pport>`;

  const envelope = JSON.stringify({
    messageType: "bytes",
    bytes: Buffer.from(xml, "utf8").toString("base64"),
  });

  const parsed = parseDarwinMessage(envelope)!;
  assert.ok(parsed);
  assert.equal(parsed.messageTs.toISOString(), "2026-12-14T11:36:17.545Z");

  assert.equal(parsed.schedules.length, 3);
  assert.equal(parsed.schedules[0].rid, "202612148720517");
  assert.equal(parsed.schedules[0].headcode, "9R64");
  assert.equal(parsed.schedules[0].isPassenger, true);
  assert.equal(parsed.schedules[0].stops.length, 3);
  assert.equal(parsed.schedules[0].stops[0].tiploc, "ABWDXR");
  assert.equal(parsed.schedules[0].stops[2].tiploc, "RDNGSTN");
  assert.equal(parsed.schedules[1].deleted, true);
  assert.equal(parsed.schedules[1].cancelReasonCode, 112);
  assert.equal(parsed.schedules[2].isPassenger, false);

  assert.equal(parsed.trainStatuses.length, 1);
  const ts = parsed.trainStatuses[0];
  assert.equal(ts.rid, "202612148720517");
  assert.equal(ts.lateReasonCode, 586);
  assert.equal(ts.maxLength, 9);
  // Passing point PLUMSTD excluded -> 3 calling locations remain
  assert.equal(ts.locations.length, 3);
  assert.equal(ts.locations[0].platform, "4");
  assert.equal(ts.locations[0].isDepActual, true);
  assert.equal(ts.locations[0].actualDep?.toISOString(), "2026-12-14T10:17:00.000Z");
  assert.equal(ts.locations[1].isArrActual, true);
  assert.equal(ts.locations[1].actualArr?.toISOString(), "2026-12-14T11:43:00.000Z");
  assert.equal(ts.locations[1].platform, null);
  assert.equal(ts.locations[2].isCancelled, true);

  assert.deepEqual(parsed.formations, [
    {
      rid: "202612148720517",
      carriageCount: 3,
      coaches: [
        { coachNumber: "1" },
        { coachNumber: "2" },
        { coachNumber: "3" },
      ],
    },
  ]);

  assert.equal(parsed.loadings.length, 2);
  assert.equal(parsed.loadings[0].tiploc, "PADTON");
  assert.equal(parsed.loadings[0].totalLoadingPct, 30);
  assert.equal(parsed.loadings[1].tiploc, "WATFDJ");
  assert.equal(parsed.loadings[1].clear, true);

  assert.deepEqual(parsed.deactivatedRids, ["202612140000777"]);
});

test("parseDarwinMessage handles raw XML strings and gzipped base64 XML envelopes", () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?><Pport ts="2026-12-14T11:40:00Z" version="18.0"><uR><TS rid="202612148905805" uid="Y05805" ssd="2026-12-14"><Location tpl="WALMER" pta="11:31" ptd="11:32"><arr at="11:36" /><plat>1</plat></Location></TS></uR></Pport>`;

  const rawParsed = parseDarwinMessage(xml)!;
  assert.ok(rawParsed);
  assert.equal(rawParsed.trainStatuses.length, 1);
  assert.equal(rawParsed.trainStatuses[0].rid, "202612148905805");
  assert.equal(rawParsed.trainStatuses[0].locations[0].platform, "1");
  assert.equal(
    rawParsed.trainStatuses[0].locations[0].actualArr?.toISOString(),
    "2026-12-14T11:36:00.000Z",
  );

  const gzipEnvelope = JSON.stringify({
    messageType: "bytes",
    bytes: zlib.gzipSync(Buffer.from(xml, "utf8")).toString("base64"),
  });
  const gzParsed = parseDarwinMessage(gzipEnvelope)!;
  assert.ok(gzParsed);
  assert.equal(gzParsed.trainStatuses[0].rid, "202612148905805");
});
