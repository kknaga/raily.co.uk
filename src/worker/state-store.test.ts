import assert from "node:assert/strict";
import test from "node:test";
import { parseConsistXml } from "@/lib/feeds/consist-parser";
import { parseDarwinMessage } from "@/lib/feeds/darwin-parser";
import {
  MAX_PENDING_TS_EVENTS_PER_RID,
  MAX_PENDING_TS_RIDS,
  PENDING_TS_TTL_MS,
  TrainStateStore,
} from "./state-store";

test("TrainStateStore merges Consist arriving before Darwin schedule and computes Delay Repay", () => {
  const store = new TrainStateStore();

  const consist = parseConsistXml(`
    <PassengerTrainConsistMessage>
      <TrainOperationalIdentification>
        <TransportOperationalIdentifiers>
          <StartDate>2026-11-27</StartDate>
        </TransportOperationalIdentifiers>
      </TrainOperationalIdentification>
      <OperationalTrainNumberIdentifier>
        <OperationalTrainNumber>1A20</OperationalTrainNumber>
      </OperationalTrainNumberIdentifier>
      <ResponsibleRU>GW</ResponsibleRU>
      <Allocation>
        <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>PADTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
        <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>DIDCOTP</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
        <ResourceGroup>
          <ResourceGroupId>800012</ResourceGroupId>
          <FleetId>800/0</FleetId>
          <Vehicle><VehicleId>81001</VehicleId><Length>26000</Length><Weight>45</Weight><NumberOfSeats>70</NumberOfSeats></Vehicle>
          <Vehicle><VehicleId>81002</VehicleId><Length>26000</Length><Weight>45</Weight><NumberOfSeats>70</NumberOfSeats></Vehicle>
        </ResourceGroup>
      </Allocation>
    </PassengerTrainConsistMessage>
  `);
  store.applyConsistAllocations(consist);

  const darwin = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-27T11:00:00Z",
      uR: {
        schedule: {
          rid: "202611271000001",
          uid: "G99001",
          trainId: "1A20",
          ssd: "2026-11-27",
          toc: "GW",
          OR: { tpl: "PADTON", ptd: "10:00" },
          DT: { tpl: "DIDCOTP", pta: "10:40" },
        },
        TS: {
          rid: "202611271000001",
          ssd: "2026-11-27",
          LateReason: 102,
          Location: [
            { tpl: "PADTON", ptd: "10:00", dep: { at: "10:02" } },
            { tpl: "DIDCOTP", pta: "10:40", arr: { at: "11:02" } },
          ],
        },
      },
    }),
  );

  assert.ok(darwin);
  store.applyDarwinEvents(darwin);

  const svc = store.getService("202611271000001");
  assert.ok(svc);
  assert.equal(svc.trainClass, "Class 800");
  assert.equal(svc.carriageCount, 2);
  assert.equal(svc.totalSeats, 140);
  assert.equal(svc.delayMin, 22);
  assert.equal(svc.delayRepayTier, "15");
  assert.equal(svc.delayRepayEligible, true);

  const batch = store.drainDirtyBatch();
  assert.equal(batch.services.length, 1);
  assert.equal(store.dirtyCount, 0);

  // Evict stale completed train (>4h past scheduled arrival)
  const sixHoursLater = Date.parse("2026-11-27T17:00:00Z");
  const evicted = store.evictStale(sixHoursLater);
  assert.equal(evicted, 1);
  assert.equal(store.activeCount, 0);
});

test("TrainStateStore buffers TS arriving before schedule without creating orphan UNK routes", () => {
  const store = new TrainStateStore();

  // Single-location TS arrives before schedule
  const earlyTs = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-27T09:30:00Z",
      uR: {
        TS: {
          rid: "202611278880001",
          ssd: "2026-11-27",
          Location: {
            tpl: "LANCASTR",
            pta: "11:50",
            ptd: "11:52",
            arr: { at: "11:51" },
          },
        },
      },
    }),
  )!;
  store.applyDarwinEvents(earlyTs);

  // Must NOT create an orphan service or X -> X route
  assert.equal(store.activeCount, 0);
  assert.equal(store.getService("202611278880001"), undefined);

  // Schedule arrives later (London Euston -> Glasgow Central, 4h 33m)
  const sched = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-27T09:31:00Z",
      uR: {
        schedule: {
          rid: "202611278880001",
          uid: "V12345",
          trainId: "1S50",
          ssd: "2026-11-27",
          toc: "VT",
          OR: { tpl: "EUSTON", ptd: "09:30" },
          IP: { tpl: "LANCASTR", pta: "11:50", ptd: "11:52" },
          DT: { tpl: "GLGC", pta: "14:03" },
        },
      },
    }),
  )!;
  store.applyDarwinEvents(sched);

  const svc = store.getService("202611278880001");
  assert.ok(svc);
  assert.equal(svc.originTiploc, "EUSTON");
  assert.equal(svc.destTiploc, "GLGC");
  assert.equal(svc.stops.length, 3);
  // Buffered TS actual arrival at Lancaster must be replayed
  assert.ok(svc.stops[1].actualArr);
  assert.equal(svc.stops[1].delayArrMin, 1);
  // Train is still running (no confirmed arrival at Glasgow yet), so delayMin & actualArrival remain null
  assert.equal(svc.status, "running");
  assert.equal(svc.actualArrival, null);
  assert.equal(svc.delayMin, null);
});

test("TrainStateStore ignores passing points / unknown TS locations so duration and full cancellations remain exact", () => {
  const store = new TrainStateStore();

  const schedAndPassing = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-27T14:05:00Z",
      uR: {
        schedule: {
          rid: "202611278880002",
          uid: "V12346",
          trainId: "1S51",
          ssd: "2026-11-27",
          toc: "VT",
          OR: { tpl: "EUSTON", ptd: "09:30" },
          IP: { tpl: "PRESTON", pta: "11:38", ptd: "11:40" },
          DT: { tpl: "GLGC", pta: "14:03" },
        },
        TS: {
          rid: "202611278880002",
          ssd: "2026-11-27",
          Location: [
            { tpl: "EUSTON", ptd: "09:30", dep: { at: "09:30" } },
            { tpl: "PRESTON", pta: "11:38", arr: { at: "11:38" } },
            // Operational/passing point occurring at 12:13 (2h 43m into journey)
            { tpl: "OXENHOLM", wta: "12:13", arr: { at: "12:13" } },
            { tpl: "GLGC", pta: "14:03", arr: { at: "14:03" } },
          ],
        },
      },
    }),
  )!;
  store.applyDarwinEvents(schedAndPassing);

  const svc = store.getService("202611278880002")!;
  // Unknown operational point OXENHOLM must NOT be appended after GLGC
  assert.equal(svc.stops.length, 3);
  assert.equal(svc.stops[svc.stops.length - 1].tiploc, "GLGC");
  const durMin = Math.round(
    (svc.actualArrival!.getTime() - svc.actualDeparture!.getTime()) / 60_000,
  );
  assert.equal(durMin, 273); // 4h 33m

  // Full cancellation must stay isCancelled=true even if TS contains passing points
  const cancelledMsg = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-27T08:00:00Z",
      uR: {
        schedule: {
          rid: "202611278880003",
          uid: "V12347",
          ssd: "2026-11-27",
          toc: "VT",
          cancelReason: 112,
          OR: { tpl: "EUSTON", ptd: "10:00", can: true },
          DT: { tpl: "GLGC", pta: "14:33", can: true },
        },
        TS: {
          rid: "202611278880003",
          ssd: "2026-11-27",
          Location: [
            { tpl: "WATFDJ", wtp: "10:15", pass: { et: "10:15" } },
            { tpl: "RUGBY", wta: "10:50", arr: { et: "10:50" } },
          ],
        },
      },
    }),
  )!;
  store.applyDarwinEvents(cancelledMsg);
  const cancelledSvc = store.getService("202611278880003")!;
  assert.equal(cancelledSvc.isCancelled, true);
  assert.equal(cancelledSvc.isPartCancelled, false);
  assert.equal(cancelledSvc.status, "cancelled");
});

test("TrainStateStore ignores forecast-only TS times, preserves circular routes, and replaces stops on schedule update", () => {
  const store = new TrainStateStore();

  // Future circular service (Cathcart Circle: Glasgow Central -> Glasgow Central) with forecast et
  const circular = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-27T10:00:00Z",
      uR: {
        schedule: {
          rid: "202611279990001",
          uid: "S55501",
          ssd: "2026-11-27",
          toc: "SR",
          OR: { tpl: "GLGC", ptd: "15:00" },
          IP: { tpl: "CATHCRT", pta: "15:15", ptd: "15:16" },
          DT: { tpl: "GLGC", pta: "15:32" },
        },
        TS: {
          rid: "202611279990001",
          ssd: "2026-11-27",
          Location: [
            { tpl: "GLGC", ptd: "15:00", dep: { et: "15:00" } },
            { tpl: "GLGC", pta: "15:32", arr: { et: "15:32" } },
          ],
        },
      },
    }),
  )!;
  store.applyDarwinEvents(circular);

  const svc = store.getService("202611279990001")!;
  assert.equal(svc.stops.length, 3);
  assert.equal(svc.stops[0].stopType, "OR");
  assert.equal(svc.stops[2].stopType, "DT");
  // Forecast-only TS must leave service as scheduled with null actuals and null delayMin
  assert.equal(svc.status, "scheduled");
  assert.equal(svc.actualDeparture, null);
  assert.equal(svc.actualArrival, null);
  assert.equal(svc.delayMin, null);

  // Schedule replacement on circular route (4 stops -> 3 stops) sets stopsReplaced = true
  const circularFour = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-27T10:02:00Z",
      uR: {
        schedule: {
          rid: "202611279990001",
          uid: "S55501",
          ssd: "2026-11-27",
          toc: "SR",
          OR: { tpl: "GLGC", ptd: "15:00" },
          IP: [
            { tpl: "POLKSE", pta: "15:08", ptd: "15:09" },
            { tpl: "CATHCRT", pta: "15:15", ptd: "15:16" },
          ],
          DT: { tpl: "GLGC", pta: "15:32" },
        },
      },
    }),
  )!;
  store.applyDarwinEvents(circularFour);
  assert.equal(svc.stops.length, 4);

  const replaced = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-27T10:05:00Z",
      uR: {
        schedule: {
          rid: "202611279990001",
          uid: "S55501",
          ssd: "2026-11-27",
          toc: "SR",
          OR: { tpl: "GLGC", ptd: "15:00" },
          IP: { tpl: "CATHCRT", pta: "15:15", ptd: "15:16" },
          DT: { tpl: "GLGC", pta: "15:32" },
        },
      },
    }),
  )!;
  store.applyDarwinEvents(replaced);
  assert.equal(svc.stops.length, 3);
  assert.equal(svc.stopsReplaced, true);
});

test("parseDarwinMessage and TrainStateStore ignore OR arrival and DT departure times", () => {
  const store = new TrainStateStore();
  const msg = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T06:00:00Z",
      uR: {
        schedule: {
          rid: "202611286735325",
          uid: "C35325",
          trainId: "2Y15",
          ssd: "2026-11-28",
          toc: "XR",
          OR: { tpl: "HTRWTM5", wta: "00:37", ptd: "00:07" },
          DT: { tpl: "PADTON", pta: "00:37", wtd: "00:45" },
        },
        TS: {
          rid: "202611286735325",
          ssd: "2026-11-28",
          Location: [
            {
              tpl: "HTRWTM5",
              pta: "00:37",
              ptd: "00:07",
              arr: { at: "00:37" },
              dep: { at: "00:07" },
            },
            {
              tpl: "PADTON",
              pta: "00:37",
              ptd: "00:45",
              arr: { at: "00:39" },
              dep: { at: "00:46" },
            },
          ],
        },
      },
    }),
  )!;

  assert.equal(msg.schedules[0].stops[0].scheduledArr, null);
  assert.equal(msg.schedules[0].stops[1].scheduledDep, null);

  store.applyDarwinEvents(msg);
  const svc = store.getService("202611286735325")!;
  assert.equal(svc.stops[0].scheduledArr, null);
  assert.equal(svc.stops[0].actualArr, null);
  assert.equal(svc.stops[0].delayArrMin, null);
  assert.equal(svc.stops[1].scheduledDep, null);
  assert.equal(svc.stops[1].actualDep, null);
  assert.equal(svc.stops[1].delayDepMin, null);
  assert.equal(svc.delayMin, 2);
});

test("TrainStateStore joins attributed Consist XML on TIPLOC, ignores schedule avgLoading, and picks live loading from serviceLoading[] and formationLoading", () => {
  const store = new TrainStateStore();

  const consist = parseConsistXml(`<?xml version="1.0" encoding="UTF-8"?>
    <PassengerTrainConsistMessage xmlns="http://www.era.europa.eu/schemes/TAFTSI/5.3" xmlns:n1="http://www.era.europa.eu/schemes/TAFTSI/5.3">
      <TrainOperationalIdentification>
        <TransportOperationalIdentifiers>
          <StartDate>2026-11-28</StartDate>
        </TransportOperationalIdentifiers>
      </TrainOperationalIdentification>
      <OperationalTrainNumberIdentifier>
        <OperationalTrainNumber>1P08</OperationalTrainNumber>
      </OperationalTrainNumberIdentifier>
      <ResponsibleRU>0070</ResponsibleRU>
      <Allocation>
        <TrainOriginDateTime>2026-11-28T05:09:00</TrainOriginDateTime>
        <TrainOriginLocation>
          <LocationPrimaryCode>89411</LocationPrimaryCode>
          <LocationSubsidiaryIdentification>
            <LocationSubsidiaryCode n1:LocationSubsidiaryTypeCode="0">DOVERP</LocationSubsidiaryCode>
          </LocationSubsidiaryIdentification>
        </TrainOriginLocation>
        <TrainDestLocation>
          <LocationPrimaryCode>87200</LocationPrimaryCode>
          <LocationSubsidiaryIdentification>
            <LocationSubsidiaryCode n1:LocationSubsidiaryTypeCode="0">VICTRIE</LocationSubsidiaryCode>
          </LocationSubsidiaryIdentification>
        </TrainDestLocation>
        <ResourceGroup>
          <ResourceGroupId>375601</ResourceGroupId>
          <FleetId>375/6</FleetId>
          <Vehicle><VehicleId>74501</VehicleId><Length>20000</Length><Weight>40</Weight><NumberOfSeats>56</NumberOfSeats></Vehicle>
          <Vehicle><VehicleId>74502</VehicleId><Length>20000</Length><Weight>40</Weight><NumberOfSeats>64</NumberOfSeats></Vehicle>
        </ResourceGroup>
      </Allocation>
    </PassengerTrainConsistMessage>`);
  store.applyConsistAllocations(consist);

  // Schedule alone with avgLoading must NOT mark liveLoadingPct
  const schedOnly = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T07:09:21Z",
      version: "18.0",
      uR: {
        schedule: {
          rid: "202611288086110",
          uid: "P86110",
          trainId: "1P08",
          ssd: "2026-11-28",
          toc: "SE",
          OR: { tpl: "DOVERP", ptd: "05:09", avgLoading: "3" },
          IP: [
            { tpl: "KSNY", pta: "05:13", ptd: "05:13", avgLoading: "4" },
            { tpl: "BROMLYS", pta: "07:02", ptd: "07:03", avgLoading: "32" },
          ],
          DT: { tpl: "VICTRIE", pta: "07:21", avgLoading: "18" },
        },
      },
    }),
  )!;
  store.applyDarwinEvents(schedOnly);

  const svc = store.getService("202611288086110")!;
  assert.equal(svc.trainClass, "Class 375");
  assert.equal(svc.totalSeats, 120);
  assert.deepEqual(svc.unitNumbers, ["375601"]);
  assert.equal(svc.liveLoadingPct, null);
  assert.equal(svc.stops[2].loadingPct, null);

  const liveMsg = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T07:09:25Z",
      version: "18.0",
      uR: {
        serviceLoading: [
          { rid: "202611288086110", tpl: "DOVERP", ptd: "05:09", loadingPercentage: "3" },
          { rid: "202611288086110", tpl: "KSNY", pta: "05:13", loadingPercentage: "4" },
          { rid: "202611288086110", tpl: "BROMLYS", pta: "07:02", loadingPercentage: "32" },
          { rid: "202611288086110", tpl: "VICTRIE", pta: "07:21", loadingPercentage: "18" },
        ],
      },
    }),
  )!;
  store.applyDarwinEvents(liveMsg);
  assert.equal(svc.stops[2].loadingPct, 32);
  // At 07:09:25Z, BROMLYS (07:03) is the latest stop <= now, before VICTRIE (07:21)
  assert.equal(svc.liveLoadingPct, 32);
  assert.equal(svc.liveLoadingTiploc, "BROMLYS");

  const coachMsg = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T07:10:00Z",
      version: "18.0",
      uR: {
        formationLoading: {
          rid: "202611288086110",
          tpl: "BROMLYS",
          loading: [
            { coachNumber: "1", value: 45 },
            { coachNumber: "2", "#text": "65" },
          ],
        },
      },
    }),
  )!;
  store.applyDarwinEvents(coachMsg);
  assert.deepEqual(svc.liveLoadingCoaches, [
    { coachNumber: "1", loadingPct: 45 },
    { coachNumber: "2", loadingPct: 65 },
  ]);
  assert.equal(svc.liveLoadingPct, 55);
  assert.equal(svc.liveLoadingTiploc, "BROMLYS");
});

test("TrainStateStore recomputes stop delay when TS updates scheduled time on a stop with existing actuals", () => {
  const store = new TrainStateStore();

  const initial = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T10:15:00Z",
      uR: {
        schedule: {
          rid: "202611281234567",
          uid: "V12345",
          trainId: "1S78",
          ssd: "2026-11-28",
          toc: "VT",
          OR: { tpl: "EUSTON", ptd: "10:00" },
          DT: { tpl: "GLGC", pta: "14:30" },
        },
        TS: {
          rid: "202611281234567",
          ssd: "2026-11-28",
          Location: [
            { tpl: "EUSTON", ptd: "10:00", dep: { at: "10:05" } },
            { tpl: "GLGC", pta: "14:30", arr: { at: "14:35" } },
          ],
        },
      },
    }),
  )!;
  store.applyDarwinEvents(initial);

  const svc = store.getService("202611281234567")!;
  assert.equal(svc.stops[0].delayDepMin, 5);
  assert.equal(svc.stops[1].delayArrMin, 5);

  // Subsequent TS updates scheduled times without re-sending actuals
  const retimed = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T14:40:00Z",
      uR: {
        TS: {
          rid: "202611281234567",
          ssd: "2026-11-28",
          Location: [
            { tpl: "EUSTON", ptd: "10:02" },
            { tpl: "GLGC", pta: "14:25" },
          ],
        },
      },
    }),
  )!;
  store.applyDarwinEvents(retimed);

  assert.equal(svc.stops[0].delayDepMin, 3);
  assert.equal(svc.stops[1].delayArrMin, 10);
});

test("TrainStateStore rejects implausible 20-carriage formations from both Consist and Darwin TS length", () => {
  const store = new TrainStateStore();
  const makeVehicles = (prefix: string, count: number, seats: number) =>
    Array.from({ length: count }, (_, i) => `<Vehicle><VehicleId>${prefix}${i}</VehicleId><NumberOfSeats>${seats}</NumberOfSeats><Length>24000</Length></Vehicle>`).join("");

  const darwin = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T11:00:00Z",
      uR: {
        schedule: {
          rid: "202611287300001",
          uid: "W73001",
          trainId: "1G50",
          ssd: "2026-11-28",
          toc: "LN",
          OR: { tpl: "EUSTON", ptd: "10:00" },
          DT: { tpl: "BHAMNWS", pta: "12:15" },
        },
        TS: {
          rid: "202611287300001",
          ssd: "2026-11-28",
          Location: [
            { tpl: "EUSTON", ptd: "10:00", length: 20, dep: { at: "10:00" } },
          ],
        },
      },
    }),
  )!;
  store.applyDarwinEvents(darwin);

  const consist = parseConsistXml(`<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1G50</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>BHAMNWS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup><ResourceGroupId>730101</ResourceGroupId><FleetId>730/2</FleetId>${makeVehicles("A", 5, 72)}</ResourceGroup>
      <ResourceGroup><ResourceGroupId>730102</ResourceGroupId><FleetId>730/2</FleetId>${makeVehicles("B", 5, 72)}</ResourceGroup>
      <ResourceGroup><ResourceGroupId>730103</ResourceGroupId><FleetId>730/2</FleetId>${makeVehicles("C", 5, 72)}</ResourceGroup>
      <ResourceGroup><ResourceGroupId>730104</ResourceGroupId><FleetId>730/2</FleetId>${makeVehicles("D", 5, 74)}</ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`);
  store.applyConsistAllocations(consist);

  const svc = store.getService("202611287300001")!;
  assert.equal(svc.trainClass, "Class 730");
  assert.equal(svc.carriageCount, null);
  assert.equal(svc.totalSeats, null);

  // Valid 10-car TS length update still applies
  const validTs = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T11:05:00Z",
      uR: {
        TS: {
          rid: "202611287300001",
          ssd: "2026-11-28",
          Location: [
            { tpl: "EUSTON", ptd: "10:00", length: 10 },
          ],
        },
      },
    }),
  )!;
  store.applyDarwinEvents(validTs);
  assert.equal(svc.carriageCount, 10);
});

test("TrainStateStore applies ORR >50% cancellation rule, deleted schedule removal, :30 truncation, and keeps pta on TS", () => {
  const store = new TrainStateStore();

  // 1. 4-stop service where 3 of 4 stops are cancelled -> >50% cancelled => full cancellation
  const orrHalfXml = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T10:00:00Z",
      uR: {
        schedule: {
          rid: "202611288800001",
          uid: "G88001",
          trainId: "1A88",
          ssd: "2026-11-28",
          toc: "GW",
          OR: { tpl: "PADTON", ptd: "10:00" },
          IP: [
            { tpl: "SLOUGH", pta: "10:15", ptd: "10:16", can: true },
            { tpl: "RDNGSTN", pta: "10:30", ptd: "10:32", can: true },
          ],
          DT: { tpl: "OXFD", pta: "10:55", can: true },
        },
      },
    }),
  )!;
  store.applyDarwinEvents(orrHalfXml);
  const fullCancSvc = store.getService("202611288800001")!;
  assert.equal(fullCancSvc.isCancelled, true);
  assert.equal(fullCancSvc.isPartCancelled, false);
  assert.equal(fullCancSvc.delayRepayTier, "cancelled");
  assert.equal(fullCancSvc.delayRepayEligible, true);

  // 2. Deleted schedule removes the service from store and tracks deletedRids
  const deletedSched = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T10:05:00Z",
      uR: {
        schedule: {
          rid: "202611288800001",
          uid: "G88001",
          ssd: "2026-11-28",
          toc: "GW",
          deleted: true,
        },
      },
    }),
  )!;
  store.applyDarwinEvents(deletedSched);
  assert.equal(store.getService("202611288800001"), undefined);
  assert.ok(store.drainDirtyBatch().deletedRids.includes("202611288800001"));

  // 3. Passing TS with working times (wta/wtd) only must NOT erase public pta/ptd; 2m59s truncates to 2m
  const retimedSvc = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T11:00:00Z",
      uR: {
        schedule: {
          rid: "202611288800002",
          uid: "G88002",
          trainId: "1A89",
          ssd: "2026-11-28",
          toc: "GW",
          OR: { tpl: "PADTON", ptd: "11:00" },
          DT: { tpl: "DIDCOTP", pta: "11:40" },
        },
        TS: {
          rid: "202611288800002",
          ssd: "2026-11-28",
          Location: [
            { tpl: "DIDCOTP", wta: "11:39:30", arr: { at: "11:42:30" } },
          ],
        },
      },
    }),
  )!;
  store.applyDarwinEvents(retimedSvc);
  const s2 = store.getService("202611288800002")!;
  // Scheduled arrival stays at public pta 11:40, not overwritten by wta 11:39:30
  assert.equal(s2.scheduledArrival?.getUTCMinutes(), 40);
  // 11:42:30 - 11:40:00 = 2m30s -> Math.trunc -> 2 (not 3)
  assert.equal(s2.delayMin, 2);

  // 4. applyConsistMessage tracks deletions
  store.applyConsistMessage({
    allocations: [],
    deletedAllocationKeys: ["2026-11-28|1A89|PADTON|DIDCOTP"],
    deletedTrainKeys: [{ serviceDate: "2026-11-28", headcode: "1A89" }],
  });
  const dirty = store.drainDirtyBatch();
  assert.deepEqual(dirty.deletedAllocationKeys, ["2026-11-28|1A89|PADTON|DIDCOTP"]);
  assert.deepEqual(dirty.deletedTrainKeys, [{ serviceDate: "2026-11-28", headcode: "1A89" }]);
});

test("TrainStateStore keeps authoritative Consist carriageCount against Darwin TS and Formation length updates", () => {
  const store = new TrainStateStore();

  store.applyConsistAllocations([
    {
      allocationKey: "2026-11-28|1A10|MANPIC|EUSTON",
      serviceDate: "2026-11-28",
      headcode: "1A10",
      coreId: null,
      responsibleRu: "VT",
      originTiploc: "MANPIC",
      destTiploc: "EUSTON",
      originDateTime: null,
      destDateTime: null,
      unitNumbers: ["390103"],
      fleetId: "390/1",
      trainClass: "Class 390",
      carriageCount: 11,
      totalSeats: 605,
      totalLengthMm: 265_000,
      totalWeightTonnes: 570,
      maxSpeedMph: 125,
      defectCount: 0,
      defects: [],
    },
  ]);

  const sched = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T10:00:00Z",
      uR: {
        schedule: {
          rid: "202611288800010",
          uid: "L88010",
          trainId: "1A10",
          ssd: "2026-11-28",
          toc: "VT",
          OR: { tpl: "MANPIC", ptd: "10:00" },
          DT: { tpl: "EUSTON", pta: "12:07" },
        },
      },
    }),
  )!;
  store.applyDarwinEvents(sched);

  // Suppose Consist swaps to a 9-car Class 390 with 439 seats; Darwin TS/Formation length=11 must NOT overwrite when totalSeats > 0
  store.applyConsistAllocations([
    {
      allocationKey: "2026-11-28|1A10|MANPIC|EUSTON",
      serviceDate: "2026-11-28",
      headcode: "1A10",
      coreId: null,
      responsibleRu: "VT",
      originTiploc: "MANPIC",
      destTiploc: "EUSTON",
      originDateTime: null,
      destDateTime: null,
      unitNumbers: ["390001"],
      fleetId: "390/0",
      trainClass: "Class 390",
      carriageCount: 9,
      totalSeats: 439,
      totalLengthMm: 217_000,
      totalWeightTonnes: 470,
      maxSpeedMph: 125,
      defectCount: 0,
      defects: [],
    },
  ]);

  const darwinLenUpdate = parseDarwinMessage(
    JSON.stringify({
      ts: "2026-11-28T10:05:00Z",
      uR: {
        TS: {
          rid: "202611288800010",
          ssd: "2026-11-28",
          Location: [{ tpl: "MANPIC", length: "11" }],
        },
        formation: {
          rid: "202611288800010",
          coaches: [{ number: "1" }, { number: "2" }, { number: "3" }, { number: "4" }, { number: "5" }, { number: "6" }, { number: "7" }, { number: "8" }, { number: "9" }, { number: "10" }, { number: "11" }],
        },
      },
    }),
  )!;
  store.applyDarwinEvents(darwinLenUpdate);

  const svc = store.getService("202611288800010")!;
  assert.equal(svc.carriageCount, 9);
  assert.equal(svc.totalSeats, 439);
});

test("TrainStateStore prevents same-day headcode cross-contamination, respects syncBackfilledConsist, ignores future loading, and preserves curtailed stop order", () => {
  const store = new TrainStateStore();

  // 1. Same-day headcode collision: VT 1M11 (10:34) vs CS 1M11 (23:15) on GLGC -> EUSTON
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-29T06:00:00Z",
        uR: {
          schedule: [
            {
              rid: "202611298733001",
              uid: "W33001",
              trainId: "1M11",
              ssd: "2026-11-29",
              toc: "VT",
              OR: { tpl: "GLGC", ptd: "10:34" },
              DT: { tpl: "EUSTON", pta: "15:20" },
            },
            {
              rid: "202611298799001",
              uid: "W99001",
              trainId: "1M11",
              ssd: "2026-11-29",
              toc: "CS",
              OR: { tpl: "GLGC", ptd: "23:15" },
              DT: { tpl: "EUSTON", pta: "07:15" },
            },
          ],
        },
      }),
    )!,
  );

  const vtConsist = parseConsistXml(`<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-29</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1M11</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <ResponsibleRU>VT</ResponsibleRU>
    <Allocation>
      <TrainOriginDateTime>2026-11-29T10:34:00</TrainOriginDateTime>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>GLGC</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup><ResourceGroupId>390135</ResourceGroupId><FleetId>390/1</FleetId><Vehicle><VehicleId>69135</VehicleId><NumberOfSeats>607</NumberOfSeats><Length>265000</Length></Vehicle></ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`);
  store.applyConsistAllocations(vtConsist);

  const vtSvc = store.getService("202611298733001")!;
  const csSvc = store.getService("202611298799001")!;
  assert.equal(vtSvc.trainClass, "Class 390");
  assert.equal(csSvc.trainClass, null);

  // 2. syncBackfilledConsist prevents Darwin TS length=12 from overwriting Class 720 10-car consist
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-29T06:05:00Z",
        uR: {
          schedule: {
            rid: "202611298066171",
            uid: "P66171",
            trainId: "1B20",
            ssd: "2026-11-29",
            toc: "LE",
            OR: { tpl: "LIVST", ptd: "07:06" },
            DT: { tpl: "STANSTD", pta: "07:52" },
          },
        },
      }),
    )!,
  );
  store.syncBackfilledConsist("202611298066171", {
    carriageCount: 10,
    totalSeats: 958,
    totalLengthMm: 240_000,
    fleetId: "720/5",
    trainClass: "Class 720",
    unitNumbers: ["720547", "720576"],
    defectCount: 0,
  });
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-29T06:06:00Z",
        uR: {
          TS: {
            rid: "202611298066171",
            ssd: "2026-11-29",
            Location: [{ tpl: "LIVST", length: "12" }],
          },
        },
      }),
    )!,
  );
  assert.equal(store.getService("202611298066171")!.carriageCount, 10);

  // 3. Loading updates for a scheduled train >30m in the future are ignored
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-29T06:07:00Z",
        uR: {
          schedule: {
            rid: "202611298085578",
            uid: "P85578",
            trainId: "1H76",
            ssd: "2026-11-29",
            toc: "SE",
            OR: { tpl: "HASTNGS", ptd: "20:50" },
            DT: { tpl: "CHRX", pta: "22:35" },
          },
          serviceLoading: [
            { rid: "202611298085578", tpl: "HASTNGS", ptd: "20:50", loadingPercentage: "1" },
          ],
        },
      }),
    )!,
  );
  assert.equal(store.getService("202611298085578")!.liveLoadingPct, null);

  // 4. Curtailed train 1L23 preserves chronological stop order and destTiploc = DIDCOTP
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-28T18:30:00Z",
        uR: {
          schedule: {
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
        },
      }),
    )!,
  );
  const curtailed = store.getService("202611288735191")!;
  assert.equal(curtailed.destTiploc, "DIDCOTP");
  assert.deepEqual(
    curtailed.stops.map((s) => s.tiploc),
    ["CRDFCEN", "BRSTPWY", "SWINDON", "DIDCOTP"],
  );
});

test("TrainStateStore preserves dropped endpoints on curtailment replacement schedules and clears/reinstates cancelled stop actuals", () => {
  const store = new TrainStateStore();

  // 1. Replacement schedule drops destination EUSTON -> EUSTON is retained as isCancelled:true
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-28T11:30:00Z",
        uR: {
          schedule: {
            rid: "202611288002425",
            uid: "C02425",
            trainId: "2C24",
            ssd: "2026-11-28",
            toc: "LO",
            OR: { tpl: "WATFDJ", ptd: "11:45" },
            IP: [
              { tpl: "KLBRNHR", pta: "11:56", ptd: "11:56" },
              { tpl: "SHMPSTD", pta: "11:58", ptd: "11:58" },
            ],
            DT: { tpl: "EUSTON", pta: "12:08" },
          },
        },
      }),
    )!,
  );
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-28T11:40:00Z",
        uR: {
          schedule: {
            rid: "202611288002425",
            uid: "C02425",
            trainId: "2C24",
            ssd: "2026-11-28",
            toc: "LO",
            OR: { tpl: "WATFDJ", ptd: "11:45" },
            IP: { tpl: "KLBRNHR", pta: "11:56", ptd: "11:56" },
            DT: { tpl: "SHMPSTD", pta: "11:58" },
          },
        },
      }),
    )!,
  );
  const loSvc = store.getService("202611288002425")!;
  assert.equal(loSvc.destTiploc, "EUSTON");
  assert.equal(loSvc.isPartCancelled, true);
  assert.deepEqual(
    loSvc.stops.map((s) => ({
      tpl: s.tiploc,
      seq: s.stopSeq,
      can: s.isCancelled,
    })),
    [
      { tpl: "WATFDJ", seq: 0, can: false },
      { tpl: "KLBRNHR", seq: 1, can: false },
      { tpl: "SHMPSTD", seq: 2, can: false },
      { tpl: "EUSTON", seq: 3, can: true },
    ],
  );

  // 2. Cancelled stop clears prior actuals; later actual reinstates stop.isCancelled=false
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-28T11:57:00Z",
        uR: {
          TS: {
            rid: "202611288002425",
            ssd: "2026-11-28",
            Location: [
              { tpl: "KLBRNHR", pta: "11:56", arr: { at: "11:57" } },
            ],
          },
        },
      }),
    )!,
  );
  assert.ok(loSvc.stops[1].actualArr);

  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-28T11:58:00Z",
        uR: {
          TS: {
            rid: "202611288002425",
            ssd: "2026-11-28",
            Location: [{ tpl: "KLBRNHR", pta: "11:56", canc: true }],
          },
        },
      }),
    )!,
  );
  assert.equal(loSvc.stops[1].isCancelled, true);
  assert.equal(loSvc.stops[1].actualArr, null);
  assert.equal(loSvc.stops[1].delayArrMin, null);

  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-28T11:59:00Z",
        uR: {
          TS: {
            rid: "202611288002425",
            ssd: "2026-11-28",
            Location: [
              { tpl: "KLBRNHR", pta: "11:56", arr: { at: "11:59" }, canc: false },
            ],
          },
        },
      }),
    )!,
  );
  assert.equal(loSvc.stops[1].isCancelled, false);
  assert.equal(loSvc.stops[1].delayArrMin, 3);
});

test("TrainStateStore clears stop actuals on replacement schedule cancellation and clears live loading when completed or cancelled", () => {
  const store = new TrainStateStore();

  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-30T10:00:00Z",
        uR: {
          schedule: {
            rid: "202611307700001",
            uid: "X70001",
            trainId: "2J22",
            ssd: "2026-11-30",
            toc: "NT",
            OR: { tpl: "CLTHROE", ptd: "10:00" },
            IP: { tpl: "SALFDCR", pta: "10:40", ptd: "10:41" },
            DT: { tpl: "RCHDALE", pta: "11:05" },
          },
        },
      }),
    )!,
  );

  // Mid-route stop gets actual arrival + live loading while running
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-30T10:42:00Z",
        uR: {
          TS: {
            rid: "202611307700001",
            ssd: "2026-11-30",
            Location: [
              { tpl: "SALFDCR", pta: "10:40", arr: { at: "10:42" }, plat: "2" },
            ],
          },
          serviceLoading: [
            { rid: "202611307700001", tpl: "SALFDCR", pta: "10:40", loadingPercentage: "45" },
          ],
        },
      }),
    )!,
  );
  const svc = store.getService("202611307700001")!;
  assert.ok(svc.stops[1].actualArr);
  assert.equal(svc.stops[1].platform, "2");
  assert.equal(svc.liveLoadingPct, 45);

  // Replacement schedule marks SALFDCR cancelled -> actuals/delay/platform must be wiped
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-30T10:45:00Z",
        uR: {
          schedule: {
            rid: "202611307700001",
            uid: "X70001",
            trainId: "2J22",
            ssd: "2026-11-30",
            toc: "NT",
            OR: { tpl: "CLTHROE", ptd: "10:00" },
            IP: { tpl: "SALFDCR", pta: "10:40", ptd: "10:41", can: true },
            DT: { tpl: "RCHDALE", pta: "11:05" },
          },
        },
      }),
    )!,
  );
  assert.equal(svc.stops[1].isCancelled, true);
  assert.equal(svc.stops[1].actualArr, null);
  assert.equal(svc.stops[1].delayArrMin, null);
  assert.equal(svc.stops[1].platform, null);

  // Final arrival completes the run -> liveLoadingPct is cleared
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-11-30T11:06:00Z",
        uR: {
          TS: {
            rid: "202611307700001",
            ssd: "2026-11-30",
            Location: [{ tpl: "RCHDALE", pta: "11:05", arr: { at: "11:06" } }],
          },
        },
      }),
    )!,
  );
  assert.equal(svc.status, "completed");
  assert.equal(svc.liveLoadingPct, null);
  assert.equal(svc.liveLoadingCoaches, null);
  assert.equal(svc.liveLoadingTiploc, null);
  assert.equal(svc.liveLoadingUpdatedAt, null);
});

test("TrainStateStore preserves stop loading across Darwin clear events and captures late stop loading on completed services", () => {
  const store = new TrainStateStore();

  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-17T08:00:00Z",
        uR: {
          schedule: {
            rid: "202612178700001",
            uid: "X70099",
            trainId: "9U10",
            ssd: "2026-12-17",
            toc: "XR",
            OR: { tpl: "STHALL", ptd: "08:05" },
            IP: { tpl: "EALINGB", pta: "08:10", ptd: "08:11" },
            DT: { tpl: "PADTLL", pta: "08:22" },
          },
        },
      }),
    )!,
  );

  // Live coach loading recorded at Ealing Broadway, then cleared on Darwin
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-17T08:11:00Z",
        uR: {
          formationLoading: {
            rid: "202612178700001",
            tpl: "EALINGB",
            ptd: "08:11",
            loading: [
              { coachNumber: "1", loadingPercentage: "40" },
              { coachNumber: "2", loadingPercentage: "60" },
            ],
          },
        },
      }),
    )!,
  );
  assert.equal(store.getService("202612178700001")!.stops[1].loadingPct, 50);

  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-17T08:13:00Z",
        uR: {
          formationLoading: {
            rid: "202612178700001",
            tpl: "EALINGB",
            ptd: "08:11",
          },
        },
      }),
    )!,
  );
  const afterClear = store.getService("202612178700001")!;
  assert.equal(afterClear.stops[1].loadingPct, 50);
  assert.deepEqual(afterClear.stops[1].coachLoadings, [40, 60]);
  assert.equal(afterClear.liveLoadingPct, null);

  // Train reaches terminus, then a late formationLoading arrives for PADTLL
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-17T08:23:00Z",
        uR: {
          TS: {
            rid: "202612178700001",
            ssd: "2026-12-17",
            Location: [{ tpl: "PADTLL", pta: "08:22", arr: { at: "08:22" } }],
          },
        },
      }),
    )!,
  );
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-17T08:23:30Z",
        uR: {
          formationLoading: {
            rid: "202612178700001",
            tpl: "PADTLL",
            pta: "08:22",
            loadingPercentage: "64",
          },
        },
      }),
    )!,
  );
  const completed = store.getService("202612178700001")!;
  assert.equal(completed.status, "completed");
  assert.equal(completed.liveLoadingPct, null);
  assert.equal(completed.stops[2].loadingPct, 64);
});

test("TrainStateStore evicts pendingTsByRid entries past the tightened 25m TTL and enforces cap", () => {
  assert.ok(MAX_PENDING_TS_RIDS <= 10_000);
  assert.ok(MAX_PENDING_TS_EVENTS_PER_RID <= 10);
  assert.equal(PENDING_TS_TTL_MS, 25 * 60_000);

  const store = new TrainStateStore();
  const baseMs = Date.parse("2026-12-29T08:00:00Z");

  // Buffer an unmatched TS message at 08:00
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-29T08:00:00Z",
        uR: {
          TS: {
            rid: "202612299990001",
            ssd: "2026-12-29",
            Location: [{ tpl: "PADTON", ptd: "09:00", dep: { et: "09:01" } }],
          },
        },
      }),
    )!,
  );
  assert.equal(store.pendingTsCount, 1);

  // At +20m it is still retained
  store.evictStale(baseMs + 20 * 60_000);
  assert.equal(store.pendingTsCount, 1);

  // At +26m it is evicted and counted as dropped
  store.evictStale(baseMs + 26 * 60_000);
  assert.equal(store.pendingTsCount, 0);
  assert.equal(store.droppedTsCount, 1);
});

test("TrainStateStore skips no-op forecast-only TS updates and tracks only modified stopSeqs", () => {
  const store = new TrainStateStore();

  // Initial schedule marks all stops dirty
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-29T18:00:00Z",
        uR: {
          schedule: {
            rid: "202612298000001",
            uid: "G12345",
            trainId: "1A10",
            ssd: "2026-12-29",
            toc: "GW",
            OR: { tpl: "PADTON", ptd: "18:00" },
            IP: [
              { tpl: "SLOUGH", pta: "18:15", ptd: "18:16" },
              { tpl: "RDNGSTN", pta: "18:30", ptd: "18:32" },
            ],
            DT: { tpl: "DIDCOTP", pta: "18:45" },
          },
        },
      }),
    )!,
  );

  const b1 = store.drainDirtyBatch();
  assert.equal(b1.services.length, 1);
  assert.equal(b1.dirtyStopSeqsByRid?.get("202612298000001"), "all");

  // Forecast-only minute-boundary TS (only `et` changed, no actuals/platform/cancellation) must NOT dirty the run
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-29T18:01:00Z",
        uR: {
          TS: {
            rid: "202612298000001",
            ssd: "2026-12-29",
            Location: [
              { tpl: "PADTON", ptd: "18:00", dep: { et: "18:01" } },
              { tpl: "SLOUGH", pta: "18:15", ptd: "18:16", arr: { et: "18:16" }, dep: { et: "18:17" } },
              { tpl: "RDNGSTN", pta: "18:30", ptd: "18:32", arr: { et: "18:31" }, dep: { et: "18:33" } },
              { tpl: "DIDCOTP", pta: "18:45", arr: { et: "18:46" } },
            ],
          },
        },
      }),
    )!,
  );
  const b2 = store.drainDirtyBatch();
  assert.equal(b2.services.length, 0);

  // Single-stop actual departure marks ONLY stopSeq 0 dirty
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-29T18:02:00Z",
        uR: {
          TS: {
            rid: "202612298000001",
            ssd: "2026-12-29",
            Location: [
              { tpl: "PADTON", ptd: "18:00", dep: { at: "18:01" }, plat: "3" },
              { tpl: "SLOUGH", pta: "18:15", ptd: "18:16", arr: { et: "18:16" } },
            ],
          },
        },
      }),
    )!,
  );
  const b3 = store.drainDirtyBatch();
  assert.equal(b3.services.length, 1);
  const dirtySeqs = b3.dirtyStopSeqsByRid?.get("202612298000001");
  assert.ok(dirtySeqs instanceof Set);
  assert.deepEqual(Array.from(dirtySeqs), [0]);

  // Identical repeat of the same TS message must NOT re-dirty the run
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-29T18:03:00Z",
        uR: {
          TS: {
            rid: "202612298000001",
            ssd: "2026-12-29",
            Location: [
              { tpl: "PADTON", ptd: "18:00", dep: { at: "18:01" }, plat: "3" },
            ],
          },
        },
      }),
    )!,
  );
  const b4 = store.drainDirtyBatch();
  assert.equal(b4.services.length, 0);

  // Formation update dirties the run without marking any stops dirty
  store.applyDarwinEvents(
    parseDarwinMessage(
      JSON.stringify({
        ts: "2026-12-29T18:04:00Z",
        uR: {
          scheduleFormations: {
            rid: "202612298000001",
            formation: {
              coaches: {
                coach: [
                  { coachNumber: "A", coachClass: "Standard" },
                  { coachNumber: "B", coachClass: "Standard" },
                ],
              },
            },
          },
        },
      }),
    )!,
  );
  const b5 = store.drainDirtyBatch();
  assert.equal(b5.services.length, 1);
  assert.equal(b5.dirtyStopSeqsByRid?.get("202612298000001"), undefined);
});
