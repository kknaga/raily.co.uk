import assert from "node:assert/strict";
import test from "node:test";
import { parseConsistXml } from "./consist-parser";

test("parseConsistXml parses coupled allocations, seats, length, and defects", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<PassengerTrainConsistMessage>
  <TrainOperationalIdentification>
    <TransportOperationalIdentifiers>
      <Core>C5432120261127</Core>
      <StartDate>2026-11-27</StartDate>
    </TransportOperationalIdentifiers>
  </TrainOperationalIdentification>
  <OperationalTrainNumberIdentifier>
    <OperationalTrainNumber>2N73</OperationalTrainNumber>
  </OperationalTrainNumberIdentifier>
  <ResponsibleRU>GW</ResponsibleRU>
  <Allocation>
    <TrainOriginLocation>
      <LocationSubsidiaryIdentification>
        <LocationSubsidiaryCode>PADTON</LocationSubsidiaryCode>
      </LocationSubsidiaryIdentification>
    </TrainOriginLocation>
    <TrainDestLocation>
      <LocationSubsidiaryIdentification>
        <LocationSubsidiaryCode>DIDCOTP</LocationSubsidiaryCode>
      </LocationSubsidiaryIdentification>
    </TrainDestLocation>
    <ResourceGroup>
      <ResourceGroupId>387154</ResourceGroupId>
      <FleetId>387/1</FleetId>
      <Vehicle>
        <VehicleId>42154</VehicleId>
        <Length>20400</Length>
        <Weight>41</Weight>
        <NumberOfSeats>54</NumberOfSeats>
        <MaximumSpeed>110</MaximumSpeed>
        <Defect>
          <DefectCode>DOOR-2</DefectCode>
          <DefectDescription>Saloon door sensor fault</DefectDescription>
          <DefectStatus>OPEN</DefectStatus>
        </Defect>
      </Vehicle>
      <Vehicle>
        <VehicleId>42155</VehicleId>
        <Length>20400</Length>
        <Weight>41</Weight>
        <NumberOfSeats>60</NumberOfSeats>
        <MaximumSpeed>110</MaximumSpeed>
      </Vehicle>
    </ResourceGroup>
  </Allocation>
  <Allocation>
    <TrainOriginLocation>
      <LocationSubsidiaryIdentification>
        <LocationSubsidiaryCode>PADTON</LocationSubsidiaryCode>
      </LocationSubsidiaryIdentification>
    </TrainOriginLocation>
    <TrainDestLocation>
      <LocationSubsidiaryIdentification>
        <LocationSubsidiaryCode>DIDCOTP</LocationSubsidiaryCode>
      </LocationSubsidiaryIdentification>
    </TrainDestLocation>
    <ResourceGroup>
      <ResourceGroupId>387155</ResourceGroupId>
      <FleetId>387/1</FleetId>
      <Vehicle>
        <VehicleId>42156</VehicleId>
        <Length>20400</Length>
        <Weight>41</Weight>
        <NumberOfSeats>54</NumberOfSeats>
        <MaximumSpeed>110</MaximumSpeed>
      </Vehicle>
    </ResourceGroup>
  </Allocation>
</PassengerTrainConsistMessage>`;

  const allocs = parseConsistXml(xml);
  assert.equal(allocs.length, 1);
  const a = allocs[0];
  assert.equal(a.allocationKey, "2026-11-27|2N73|PADTON|DIDCOTP");
  assert.equal(a.headcode, "2N73");
  assert.equal(a.responsibleRu, "GW");
  assert.equal(a.trainClass, "Class 387");
  assert.deepEqual(a.unitNumbers, ["387154", "387155"]);
  assert.equal(a.carriageCount, 3);
  assert.equal(a.totalSeats, 168);
  assert.equal(a.totalLengthMm, 61200);
  assert.equal(a.totalWeightTonnes, 123);
  assert.equal(a.maxSpeedMph, 110);
  assert.equal(a.defectCount, 1);
  assert.equal(a.defects[0].code, "DOOR-2");
});
