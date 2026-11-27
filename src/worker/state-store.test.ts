import assert from "node:assert/strict";
import test from "node:test";
import { parseConsistXml } from "@/lib/feeds/consist-parser";
import { parseDarwinMessage } from "@/lib/feeds/darwin-parser";
import { TrainStateStore } from "./state-store";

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
