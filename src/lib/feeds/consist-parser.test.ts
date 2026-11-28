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

test("parseConsistXml extracts TIPLOC from attributed LocationSubsidiaryCode and parses UK naive datetimes", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<PassengerTrainConsistMessage xmlns="http://www.era.europa.eu/schemes/TAFTSI/5.3" xmlns:n1="http://www.era.europa.eu/schemes/TAFTSI/5.3">
  <TrainOperationalIdentification>
    <TransportOperationalIdentifiers>
      <ObjectType>PA</ObjectType>
      <Company>9929</Company>
      <Core>5G65S1937621</Core>
      <StartDate>2026-11-28</StartDate>
    </TransportOperationalIdentifiers>
  </TrainOperationalIdentification>
  <OperationalTrainNumberIdentifier>
    <OperationalTrainNumber>5G65</OperationalTrainNumber>
  </OperationalTrainNumberIdentifier>
  <ResponsibleRU>9929</ResponsibleRU>
  <Allocation>
    <TrainOriginDateTime>2026-11-28T21:38:00</TrainOriginDateTime>
    <TrainOriginLocation>
      <CountryCodeISO>GB</CountryCodeISO>
      <LocationPrimaryCode>11511</LocationPrimaryCode>
      <LocationSubsidiaryIdentification>
        <LocationSubsidiaryCode n1:LocationSubsidiaryTypeCode="0">SOHODED</LocationSubsidiaryCode>
        <AllocationCompany>0070</AllocationCompany>
      </LocationSubsidiaryIdentification>
    </TrainOriginLocation>
    <TrainDestLocation>
      <CountryCodeISO>GB</CountryCodeISO>
      <LocationPrimaryCode>11270</LocationPrimaryCode>
      <LocationSubsidiaryIdentification>
        <LocationSubsidiaryCode n1:LocationSubsidiaryTypeCode="0">BHAMNWS</LocationSubsidiaryCode>
        <AllocationCompany>0070</AllocationCompany>
      </LocationSubsidiaryIdentification>
    </TrainDestLocation>
    <TrainDestDateTime>2026-11-28T21:51:00</TrainDestDateTime>
    <ResourceGroup>
      <ResourceGroupId>350108</ResourceGroupId>
      <FleetId>350/1</FleetId>
      <Vehicle>
        <VehicleId>60108</VehicleId>
        <Length>20350</Length>
        <Weight>42</Weight>
        <NumberOfSeats>55</NumberOfSeats>
        <MaximumSpeed>110</MaximumSpeed>
      </Vehicle>
      <Vehicle>
        <VehicleId>60208</VehicleId>
        <Length>20350</Length>
        <Weight>42</Weight>
        <NumberOfSeats>65</NumberOfSeats>
        <MaximumSpeed>110</MaximumSpeed>
      </Vehicle>
    </ResourceGroup>
  </Allocation>
</PassengerTrainConsistMessage>`;

  const allocs = parseConsistXml(xml);
  assert.equal(allocs.length, 1);
  const a = allocs[0];
  assert.equal(a.originTiploc, "SOHODED");
  assert.equal(a.destTiploc, "BHAMNWS");
  assert.equal(a.allocationKey, "2026-11-28|5G65|SOHODED|BHAMNWS");
  assert.equal(a.trainClass, "Class 350");
  assert.equal(a.fleetId, "350/1");
  assert.deepEqual(a.unitNumbers, ["350108"]);
  assert.equal(a.carriageCount, 2);
  assert.equal(a.totalSeats, 120);
  assert.equal(a.originDateTime?.toISOString(), "2026-11-28T21:38:00.000Z");
  assert.equal(a.destDateTime?.toISOString(), "2026-11-28T21:51:00.000Z");
});

test("parseConsistXml rejects duplicate 20-car Class 730 allocations, deduplicates ResourceGroupId, skips cancelled allocations, and handles sequential legs", () => {
  // 1. Duplicate ResourceGroupId with anonymous vehicles should not double count
  const dupRgXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>2R01</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>BHAMNWS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>730001</ResourceGroupId>
        <FleetId>730/0</FleetId>
        <Vehicle><NumberOfSeats>72</NumberOfSeats><Length>24000</Length></Vehicle>
        <Vehicle><NumberOfSeats>72</NumberOfSeats><Length>24000</Length></Vehicle>
        <Vehicle><NumberOfSeats>72</NumberOfSeats><Length>24000</Length></Vehicle>
      </ResourceGroup>
    </Allocation>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>BHAMNWS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>730001</ResourceGroupId>
        <FleetId>730/0</FleetId>
        <Vehicle><NumberOfSeats>72</NumberOfSeats><Length>24000</Length></Vehicle>
        <Vehicle><NumberOfSeats>72</NumberOfSeats><Length>24000</Length></Vehicle>
        <Vehicle><NumberOfSeats>72</NumberOfSeats><Length>24000</Length></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const dupRg = parseConsistXml(dupRgXml);
  assert.equal(dupRg.length, 1);
  assert.equal(dupRg[0].carriageCount, 3);
  assert.equal(dupRg[0].totalSeats, 216);

  // 2. Cancelled / deallocated ResourceGroup or Allocation is ignored
  const cancelledAllocXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>2R02</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <Allocation>
      <AllocationStatus>D</AllocationStatus>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>BHAMNWS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>730002</ResourceGroupId>
        <FleetId>730/2</FleetId>
        <Vehicle><VehicleId>1</VehicleId><NumberOfSeats>80</NumberOfSeats></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  assert.equal(parseConsistXml(cancelledAllocXml).length, 0);

  // 3. Non-overlapping sequential legs pick peak simultaneous formation instead of summing
  const seqLegsXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1A10</OperationalTrainNumberIdentifier></OperationalTrainNumberIdentifier>
    <Allocation>
      <AllocationOriginDateTime>2026-11-28T09:00:00</AllocationOriginDateTime>
      <AllocationDestinationDateTime>2026-11-28T10:00:00</AllocationDestinationDateTime>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>BHAMNWS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>730201</ResourceGroupId>
        <FleetId>730/2</FleetId>
        <Vehicle><VehicleId>73101</VehicleId><NumberOfSeats>70</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>73102</VehicleId><NumberOfSeats>70</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>73103</VehicleId><NumberOfSeats>70</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>73104</VehicleId><NumberOfSeats>70</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>73105</VehicleId><NumberOfSeats>70</NumberOfSeats></Vehicle>
      </ResourceGroup>
    </Allocation>
    <Allocation>
      <AllocationOriginDateTime>2026-11-28T10:00:00</AllocationOriginDateTime>
      <AllocationDestinationDateTime>2026-11-28T11:00:00</AllocationDestinationDateTime>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>BHAMNWS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>730202</ResourceGroupId>
        <FleetId>730/2</FleetId>
        <Vehicle><VehicleId>73201</VehicleId><NumberOfSeats>72</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>73202</VehicleId><NumberOfSeats>72</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>73203</VehicleId><NumberOfSeats>72</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>73204</VehicleId><NumberOfSeats>72</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>73205</VehicleId><NumberOfSeats>72</NumberOfSeats></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const seqLegs = parseConsistXml(seqLegsXml);
  assert.equal(seqLegs.length, 1);
  assert.equal(seqLegs[0].carriageCount, 5);
  assert.equal(seqLegs[0].totalSeats, 360);

  // 4. Impossible 20-car Class 730 (1,448 seats) zeroes out implausible formation fields
  const makeVehicles = (prefix: string, count: number, seats: number) =>
    Array.from({ length: count }, (_, i) => `<Vehicle><VehicleId>${prefix}${i}</VehicleId><NumberOfSeats>${seats}</NumberOfSeats><Length>24000</Length></Vehicle>`).join("");
  const twentyCar730Xml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1G99</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>BHAMNWS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup><ResourceGroupId>730101</ResourceGroupId><FleetId>730/2</FleetId>${makeVehicles("A", 5, 72)}</ResourceGroup>
      <ResourceGroup><ResourceGroupId>730102</ResourceGroupId><FleetId>730/2</FleetId>${makeVehicles("B", 5, 72)}</ResourceGroup>
      <ResourceGroup><ResourceGroupId>730103</ResourceGroupId><FleetId>730/2</FleetId>${makeVehicles("C", 5, 72)}</ResourceGroup>
      <ResourceGroup><ResourceGroupId>730104</ResourceGroupId><FleetId>730/2</FleetId>${makeVehicles("D", 5, 74)}</ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const twentyCar = parseConsistXml(twentyCar730Xml);
  assert.equal(twentyCar.length, 1);
  assert.equal(twentyCar[0].trainClass, "Class 730");
  assert.equal(twentyCar[0].carriageCount, 0);
  assert.equal(twentyCar[0].totalSeats, 0);

  // 5. Valid 10-car coupled Class 730 is preserved
  const tenCar730Xml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1G98</OperationalTrainNumber></OperationalTrainIdentifier>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>BHAMNWS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup><ResourceGroupId>730101</ResourceGroupId><FleetId>730/2</FleetId>${makeVehicles("A", 5, 72)}</ResourceGroup>
      <ResourceGroup><ResourceGroupId>730102</ResourceGroupId><FleetId>730/2</FleetId>${makeVehicles("B", 5, 72)}</ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const tenCar = parseConsistXml(tenCar730Xml);
  assert.equal(tenCar.length, 1);
  assert.equal(tenCar[0].carriageCount, 10);
  assert.equal(tenCar[0].totalSeats, 720);
});
