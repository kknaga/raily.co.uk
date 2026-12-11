import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeTrainClass,
  parseConsistMessage,
  parseConsistXml,
} from "./consist-parser";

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
  assert.equal(a.allocationKey, "2026-11-28|5G65|SOHODED|BHAMNWS|21:38");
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

test("parseConsistMessage handles scientific-notation headcodes, leading-zero RICS, 2-digit locos, Math.min speed, closed defects, MessageStatus=3 deletions, and 17-car Sleeper / 20-car 373", () => {
  const xml1 = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1E05</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <ResponsibleRU>0070</ResponsibleRU>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EDINBUR</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>KNGX</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>68010</ResourceGroupId>
        <FleetId>68</FleetId>
        <Vehicle>
          <VehicleId>68010</VehicleId>
          <TypeOfVehicle>L</TypeOfVehicle>
          <MaximumSpeed>100</MaximumSpeed>
          <Defect><DefectCode>D1</DefectCode><DefectDescription>Fixed</DefectDescription><DefectStatus>CLOSED</DefectStatus></Defect>
          <Defect><DefectCode>D2</DefectCode><DefectDescription>Active</DefectDescription><DefectStatus>OPEN</DefectStatus></Defect>
        </Vehicle>
        <Vehicle><VehicleId>12001</VehicleId><NumberOfSeats>72</NumberOfSeats><MaximumSpeed>125</MaximumSpeed></Vehicle>
        <Vehicle><VehicleId>12002</VehicleId><NumberOfSeats>72</NumberOfSeats><MaximumSpeed>125</MaximumSpeed></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const r1 = parseConsistMessage(xml1);
  assert.equal(r1.allocations.length, 1);
  assert.equal(r1.allocations[0].headcode, "1E05");
  assert.equal(r1.allocations[0].responsibleRu, "0070");
  assert.equal(r1.allocations[0].trainClass, "Class 68");
  assert.equal(r1.allocations[0].maxSpeedMph, 100);
  assert.equal(r1.allocations[0].defectCount, 1);
  assert.equal(r1.allocations[0].defects[0]?.code, "D2");
  // Loco excluded from coach count (2 passenger coaches), or verified present
  assert.equal(r1.allocations[0].carriageCount, 2);

  for (const [hc, rics, fleet, expectedClass] of [
    ["1E00", "0019", "91", "Class 91"],
    ["2E12", "0070", "92", "Class 92"],
  ] as const) {
    const x = `<?xml version="1.0" encoding="UTF-8"?>
    <PassengerTrainConsistMessage>
      <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
      <OperationalTrainNumberIdentifier><OperationalTrainNumber>${hc}</OperationalTrainNumber></OperationalTrainNumberIdentifier>
      <ResponsibleRU>${rics}</ResponsibleRU>
      <Allocation>
        <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EDINBUR</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
        <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>KNGX</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
        <ResourceGroup><ResourceGroupId>1</ResourceGroupId><FleetId>${fleet}</FleetId><Vehicle><VehicleId>1001</VehicleId><NumberOfSeats>50</NumberOfSeats></Vehicle></ResourceGroup>
      </Allocation>
    </PassengerTrainConsistMessage>`;
    const parsed = parseConsistXml(x);
    assert.equal(parsed[0].headcode, hc);
    assert.equal(parsed[0].responsibleRu, rics);
    assert.equal(parsed[0].trainClass, expectedClass);
  }

  // MessageStatus="3" deletion emits deletedTrainKeys
  const delXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <MessageStatus>3</MessageStatus>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1S25</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>GLGC</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup><ResourceGroupId>92010</ResourceGroupId></ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const delRes = parseConsistMessage(delXml);
  assert.equal(delRes.allocations.length, 0);
  assert.deepEqual(delRes.deletedTrainKeys, [
    { serviceDate: "2026-11-28", headcode: "1S25" },
  ]);

  // 17-car Sleeper & 20-car Class 373 accepted
  const makeCoaches = (n: number, seats: number) =>
    Array.from({ length: n }, (_, i) => `<Vehicle><VehicleId>C${i}</VehicleId><NumberOfSeats>${seats}</NumberOfSeats><Length>20000</Length></Vehicle>`).join("");
  const csXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1M11</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <ResponsibleRU>CS</ResponsibleRU>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EUSTON</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>EDINBUR</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup><ResourceGroupId>92010</ResourceGroupId><FleetId>92</FleetId>${makeCoaches(17, 30)}</ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  assert.equal(parseConsistXml(csXml)[0].carriageCount, 17);

  const esXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-28</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>9O12</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <ResponsibleRU>ES</ResponsibleRU>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>STPX</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>ASHFDKY</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup><ResourceGroupId>373001</ResourceGroupId><FleetId>373</FleetId>${makeCoaches(20, 45)}</ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  assert.equal(parseConsistXml(esXml)[0].carriageCount, 20);

  // Non-numeric FleetId "LHC/S" falls through to unit number 67015 -> "Class 67"
  const lhcsXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-29</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1W60</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <ResponsibleRU>AW</ResponsibleRU>
    <Allocation>
      <TrainOriginDateTime>2026-11-29T10:15:00</TrainOriginDateTime>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>SWANSEA</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>MNCRPIC</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup><ResourceGroupId>67015</ResourceGroupId><FleetId>LHC/S</FleetId><Vehicle><VehicleId>12101</VehicleId><NumberOfSeats>64</NumberOfSeats></Vehicle></ResourceGroup>
      <ResourceGroup><ResourceGroupId>HD02</ResourceGroupId><FleetId>LHC/S</FleetId><Vehicle><VehicleId>12102</VehicleId><NumberOfSeats>64</NumberOfSeats></Vehicle></ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const lhcs = parseConsistXml(lhcsXml);
  assert.equal(lhcs.length, 1);
  assert.equal(lhcs[0].trainClass, "Class 67");
  assert.equal(lhcs[0].allocationKey, "2026-11-29|1W60|SWANSEA|MNCRPIC|10:15");
});

test("parseConsistXml strips leading zero on Class 068, excludes power cars/solo locos/DVTs, rejects 4-car Class 323, and converts metre lengths", () => {
  // 1. FleetId 068/0 -> Class 68, DVT + loco excluded from carriage count, <Length><Value> in metres
  const class68Xml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-29</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1H15</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>MARYLBN</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>BIRMMS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>68012</ResourceGroupId>
        <FleetId>068/0</FleetId>
        <Vehicle><VehicleId>68012</VehicleId><TypeOfVehicle>LOC</TypeOfVehicle><Length><Value>20.0</Value></Length></Vehicle>
        <Vehicle><VehicleId>82301</VehicleId><TypeOfVehicle>D</TypeOfVehicle><Length><Value>23.0</Value></Length></Vehicle>
        <Vehicle><VehicleId>12701</VehicleId><NumberOfSeats>72</NumberOfSeats><Length><Value>23.0</Value></Length></Vehicle>
        <Vehicle><VehicleId>12702</VehicleId><NumberOfSeats>72</NumberOfSeats><Length><Value>23.0</Value></Length></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const c68 = parseConsistXml(class68Xml);
  assert.equal(c68[0].trainClass, "Class 68");
  assert.equal(c68[0].carriageCount, 2);
  assert.equal(c68[0].totalLengthMm, 89_000);

  // 2. HST with two Class 43 power cars + 4 passenger coaches = 4 carriages (not 6)
  const hstXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-29</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>2C10</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>PLYMTH</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>PNZANCE</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>43001</ResourceGroupId>
        <FleetId>253</FleetId>
        <Vehicle><VehicleId>43001</VehicleId><TypeOfVehicle>PC</TypeOfVehicle></Vehicle>
        <Vehicle><VehicleId>42101</VehicleId><NumberOfSeats>70</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>42102</VehicleId><NumberOfSeats>70</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>42103</VehicleId><NumberOfSeats>70</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>42104</VehicleId><NumberOfSeats>45</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>43002</VehicleId><TypeOfVehicle>PC</TypeOfVehicle></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  assert.equal(parseConsistXml(hstXml)[0].carriageCount, 4);

  // 3. Solo locomotive 67013 -> carriageCount 0 (not 1)
  const soloLocoXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-29</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1W99</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>CRDFCEN</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>HLYHD</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>67013</ResourceGroupId>
        <FleetId>67</FleetId>
        <Vehicle><VehicleId>67013</VehicleId><TypeOfVehicle>L</TypeOfVehicle></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  assert.equal(parseConsistXml(soloLocoXml)[0].carriageCount, 0);

  // 4. Class 323 4-car allocation rejected while 3-car is accepted
  const make323 = (n: number) => `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-29</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>2R23</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>BHAMNWS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>REDDICH</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>323201</ResourceGroupId>
        <FleetId>323/2</FleetId>
        ${Array.from({ length: n }, (_, i) => `<Vehicle><VehicleId>6400${i}</VehicleId><NumberOfSeats>70</NumberOfSeats><Length>23000</Length></Vehicle>`).join("")}
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  assert.equal(parseConsistXml(make323(3))[0].carriageCount, 3);
  assert.equal(parseConsistXml(make323(4))[0].carriageCount, 0);
});

test("parseConsistXml maps LNER G91/M (NL/BN) to Class 91, TfW LHC/S (HD) to Class 67, and ignores non-Class SpecificType codes", () => {
  const lner225Xml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-30</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1D31</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <ResponsibleRU>GR</ResponsibleRU>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>KNGX</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>LEEDS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>NL26</ResourceGroupId>
        <FleetId>G91/M</FleetId>
        <Vehicle><VehicleId>10301</VehicleId><SpecificType>501</SpecificType><NumberOfSeats>60</NumberOfSeats></Vehicle>
        <Vehicle><VehicleId>11301</VehicleId><SpecificType>501</SpecificType><NumberOfSeats>60</NumberOfSeats></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const lnerRes = parseConsistXml(lner225Xml);
  assert.equal(lnerRes.length, 1);
  assert.equal(lnerRes[0].trainClass, "Class 91");

  const tfwMk4Xml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-30</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1W65</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <ResponsibleRU>AW</ResponsibleRU>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>CRDFCEN</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>MNCRPIC</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>HD07</ResourceGroupId>
        <FleetId>LHC/S</FleetId>
        <Vehicle><VehicleId>12101</VehicleId><SpecificType>202</SpecificType><NumberOfSeats>64</NumberOfSeats></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const tfwRes = parseConsistXml(tfwMk4Xml);
  assert.equal(tfwRes.length, 1);
  assert.equal(tfwRes[0].trainClass, "Class 67");

  // Unrecognized FleetId with bare numeric SpecificType must not invent Class 501
  const unknownFleetXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-11-30</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1Z01</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>KNGX</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>LEEDS</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>CUSTOM1</ResourceGroupId>
        <FleetId>OTHER</FleetId>
        <Vehicle><VehicleId>99001</VehicleId><SpecificType>501</SpecificType><NumberOfSeats>50</NumberOfSeats></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const customRes = parseConsistXml(unknownFleetXml);
  assert.equal(customRes[0].trainClass, "OTHER");
});

test("parseConsistXml retains Class 450 carriage count when partial GEMINI seats fail plausibility", () => {
  const partial450Xml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-12-01</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>2P20</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <ResponsibleRU>SW</ResponsibleRU>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>WATRLOO</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>PRTSMTH</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>450012</ResourceGroupId>
        <FleetId>450</FleetId>
        <Vehicle><VehicleId>63201</VehicleId><NumberOfSeats>40</NumberOfSeats><Length>20000</Length></Vehicle>
        <Vehicle><VehicleId>64201</VehicleId><NumberOfSeats>40</NumberOfSeats><Length>20000</Length></Vehicle>
        <Vehicle><VehicleId>68201</VehicleId><NumberOfSeats>40</NumberOfSeats><Length>20000</Length></Vehicle>
        <Vehicle><VehicleId>63251</VehicleId><NumberOfSeats>40</NumberOfSeats><Length>20000</Length></Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const res = parseConsistXml(partial450Xml);
  assert.equal(res.length, 1);
  assert.equal(res[0].trainClass, "Class 450");
  assert.equal(res[0].carriageCount, 4);
  assert.equal(res[0].totalSeats, 0);
});

test("parseConsistXml excludes loco/Mk4 ResourceGroup defects when combined with a DMU ResourceGroup", () => {
  const mixedXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-12-02</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1W63</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <ResponsibleRU>AW</ResponsibleRU>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>CRDFCEN</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>HLYHD</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>197011</ResourceGroupId>
        <FleetId>197/0</FleetId>
        <Vehicle><VehicleId>197011</VehicleId><NumberOfSeats>102</NumberOfSeats><Length>46000</Length></Vehicle>
      </ResourceGroup>
      <ResourceGroup>
        <ResourceGroupId>HD04</ResourceGroupId>
        <FleetId>LHC/S</FleetId>
        <Vehicle>
          <VehicleId>12219</VehicleId>
          <NumberOfSeats>60</NumberOfSeats>
          <Length>23000</Length>
          <Defect><DefectCode>UW</DefectCode><DefectDescription>DISC 75MM CRACK</DefectDescription><DefectStatus>O</DefectStatus></Defect>
        </Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const mixed = parseConsistXml(mixedXml);
  assert.equal(mixed.length, 1);
  assert.equal(mixed[0].trainClass, "Class 197");
  assert.equal(mixed[0].defectCount, 0);

  const pureLocoXml = `<?xml version="1.0" encoding="UTF-8"?>
  <PassengerTrainConsistMessage>
    <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-12-02</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
    <OperationalTrainNumberIdentifier><OperationalTrainNumber>1V91</OperationalTrainNumber></OperationalTrainNumberIdentifier>
    <ResponsibleRU>AW</ResponsibleRU>
    <Allocation>
      <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>HLYHD</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
      <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>CRDFCEN</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
      <ResourceGroup>
        <ResourceGroupId>67008</ResourceGroupId>
        <FleetId>67</FleetId>
        <Vehicle><VehicleId>67008</VehicleId><TypeOfVehicle>L</TypeOfVehicle></Vehicle>
      </ResourceGroup>
      <ResourceGroup>
        <ResourceGroupId>HD04</ResourceGroupId>
        <FleetId>LHC/S</FleetId>
        <Vehicle>
          <VehicleId>12219</VehicleId>
          <NumberOfSeats>60</NumberOfSeats>
          <Length>23000</Length>
          <Defect><DefectCode>UW</DefectCode><DefectDescription>DISC 75MM CRACK</DefectDescription><DefectStatus>O</DefectStatus></Defect>
        </Vehicle>
      </ResourceGroup>
    </Allocation>
  </PassengerTrainConsistMessage>`;
  const pureLoco = parseConsistXml(pureLocoXml);
  assert.equal(pureLoco.length, 1);
  assert.equal(pureLoco[0].trainClass, "Class 67");
  assert.equal(pureLoco[0].defectCount, 1);
});

test("parseConsistXml excludes Stadler FLIRT power-pack modules from carriage counts (Class 755/756/231)", () => {
  const makeFlirtXml = (fleetId: string, unit: string, coachSeats: number[], useShortPowerPackNoSeats = false) => {
    const coaches = coachSeats
      .map((s, i) => `<Vehicle><VehicleId>V${i}</VehicleId>${useShortPowerPackNoSeats ? "" : `<NumberOfSeats>${s}</NumberOfSeats>`}<Length>18500</Length></Vehicle>`)
      .join("");
    const powerPack = `<Vehicle><VehicleId>PP1</VehicleId><NumberOfSeats>0</NumberOfSeats><Length>7500</Length></Vehicle>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
    <PassengerTrainConsistMessage>
      <TrainOperationalIdentification><TransportOperationalIdentifiers><StartDate>2026-12-02</StartDate></TransportOperationalIdentifiers></TrainOperationalIdentification>
      <OperationalTrainNumberIdentifier><OperationalTrainNumber>2J10</OperationalTrainNumber></OperationalTrainNumberIdentifier>
      <Allocation>
        <TrainOriginLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>NRWICH</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainOriginLocation>
        <TrainDestLocation><LocationSubsidiaryIdentification><LocationSubsidiaryCode>CAMBDGE</LocationSubsidiaryCode></LocationSubsidiaryIdentification></TrainDestLocation>
        <ResourceGroup><ResourceGroupId>${unit}</ResourceGroupId><FleetId>${fleetId}</FleetId>${coaches}${powerPack}</ResourceGroup>
      </Allocation>
    </PassengerTrainConsistMessage>`;
  };

  const c755_3 = parseConsistXml(makeFlirtXml("755/3", "755301", [48, 48, 48]));
  assert.equal(c755_3[0].trainClass, "Class 755");
  assert.equal(c755_3[0].carriageCount, 3);
  assert.equal(c755_3[0].totalSeats, 144);

  const c755_4 = parseConsistXml(makeFlirtXml("755/4", "755401", [50, 52, 50, 50]));
  assert.equal(c755_4[0].trainClass, "Class 755");
  assert.equal(c755_4[0].carriageCount, 4);
  assert.equal(c755_4[0].totalSeats, 202);

  const c231 = parseConsistXml(makeFlirtXml("231/0", "231001", [42, 44, 42, 42]));
  assert.equal(c231[0].trainClass, "Class 231");
  assert.equal(c231[0].carriageCount, 4);
  assert.equal(c231[0].totalSeats, 170);

  // Fallback when no coach carries seats: short power pack <= 12m is still excluded
  const c756NoSeats = parseConsistXml(makeFlirtXml("756/1", "756101", [0, 0, 0, 0], true));
  assert.equal(c756NoSeats[0].trainClass, "Class 756");
  assert.equal(c756NoSeats[0].carriageCount, 4);
});

test("normalizeTrainClass maps Chiltern MK5/A rakes (CH08) to Class 68", () => {
  assert.equal(normalizeTrainClass("MK5/A", ["CH08"], []), "Class 68");
  assert.equal(normalizeTrainClass("MK5A", ["68020", "CH08"], []), "Class 68");
});
