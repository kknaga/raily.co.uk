import "dotenv/config";
import { closeDb } from "@/db";
import { parseConsistXml } from "@/lib/feeds/consist-parser";
import { parseDarwinMessage } from "@/lib/feeds/darwin-parser";
import { refreshDailyRollups } from "@/worker/aggregator";
import { flushBatchToDb, updateHeartbeat } from "@/worker/flusher";
import { TrainStateStore } from "@/worker/state-store";

interface SampleRouteSpec {
  uidBase: string;
  headcodePrefix: string;
  toc: string;
  origin: string;
  stops: string[];
  dest: string;
  depHour: number;
  durationMin: number;
  fleetId: string;
  carriages: number;
  seatsPerCoach: number;
  lengthMmPerCoach: number;
  maxSpeedMph: number;
  publishesLoading?: boolean;
}

const ROUTES: SampleRouteSpec[] = [
  {
    uidBase: "G10",
    headcodePrefix: "1A",
    toc: "GW",
    origin: "PADTON",
    stops: ["RDNGSTN", "DIDCOTP"],
    dest: "BRSTTM",
    depHour: 8,
    durationMin: 105,
    fleetId: "800/0",
    carriages: 9,
    seatsPerCoach: 72,
    lengthMmPerCoach: 26000,
    maxSpeedMph: 125,
    publishesLoading: true,
  },
  {
    uidBase: "G20",
    headcodePrefix: "1C",
    toc: "GW",
    origin: "PADTON",
    stops: ["RDNGSTN", "EXETRSD", "PLYMTH"],
    dest: "PENZNCE",
    depHour: 10,
    durationMin: 315,
    fleetId: "802/1",
    carriages: 9,
    seatsPerCoach: 70,
    lengthMmPerCoach: 26000,
    maxSpeedMph: 125,
    publishesLoading: true,
  },
  {
    uidBase: "G30",
    headcodePrefix: "2A",
    toc: "GW",
    origin: "STERTH",
    stops: [],
    dest: "STIVES",
    depHour: 11,
    durationMin: 11,
    fleetId: "150/2",
    carriages: 2,
    seatsPerCoach: 68,
    lengthMmPerCoach: 20000,
    maxSpeedMph: 75,
  },
  {
    uidBase: "V10",
    headcodePrefix: "1H",
    toc: "VT",
    origin: "EUSTON",
    stops: ["MILTONK", "RUGBY", "STCKPRT"],
    dest: "MANPIC",
    depHour: 9,
    durationMin: 128,
    fleetId: "390/1",
    carriages: 11,
    seatsPerCoach: 55,
    lengthMmPerCoach: 23900,
    maxSpeedMph: 125,
  },
  {
    uidBase: "V20",
    headcodePrefix: "1S",
    toc: "VT",
    origin: "EUSTON",
    stops: ["PRESTON", "LANCASTR", "CARLISL"],
    dest: "GLGC",
    depHour: 7,
    durationMin: 272,
    fleetId: "390/1",
    carriages: 11,
    seatsPerCoach: 55,
    lengthMmPerCoach: 23900,
    maxSpeedMph: 125,
  },
  {
    uidBase: "E10",
    headcodePrefix: "1S",
    toc: "EC",
    origin: "KNGX",
    stops: ["PETERBO", "YORK", "NWCSTLE"],
    dest: "EDINBUR",
    depHour: 9,
    durationMin: 264,
    fleetId: "801/2",
    carriages: 9,
    seatsPerCoach: 68,
    lengthMmPerCoach: 26000,
    maxSpeedMph: 125,
  },
  {
    uidBase: "E20",
    headcodePrefix: "1W",
    toc: "EC",
    origin: "KNGX",
    stops: ["YORK", "NWCSTLE", "EDINBUR", "DUNDEE"],
    dest: "ABERDN",
    depHour: 10,
    durationMin: 425,
    fleetId: "800/1",
    carriages: 9,
    seatsPerCoach: 68,
    lengthMmPerCoach: 26000,
    maxSpeedMph: 125,
  },
  {
    uidBase: "T10",
    headcodePrefix: "9S",
    toc: "TL",
    origin: "BRGHTN",
    stops: ["GTWK", "ECRD", "LNDBRDG", "STPX"],
    dest: "BEDFORD",
    depHour: 8,
    durationMin: 138,
    fleetId: "700/1",
    carriages: 12,
    seatsPerCoach: 56,
    lengthMmPerCoach: 20200,
    maxSpeedMph: 100,
    publishesLoading: true,
  },
  {
    uidBase: "S10",
    headcodePrefix: "1W",
    toc: "SW",
    origin: "WATRLMN",
    stops: ["CLPHMJC", "WOKING", "BASING", "WINCHSR"],
    dest: "SOTON",
    depHour: 12,
    durationMin: 79,
    fleetId: "444/0",
    carriages: 10,
    seatsPerCoach: 64,
    lengthMmPerCoach: 23500,
    maxSpeedMph: 100,
    publishesLoading: true,
  },
  {
    uidBase: "X10",
    headcodePrefix: "1V",
    toc: "XC",
    origin: "EDINBUR",
    stops: ["NWCSTLE", "YORK", "LDS", "SHFFLD", "BHMNEW"],
    dest: "PLYMTH",
    depHour: 6,
    durationMin: 525,
    fleetId: "221/1",
    carriages: 5,
    seatsPerCoach: 58,
    lengthMmPerCoach: 23000,
    maxSpeedMph: 125,
  },
  {
    uidBase: "N10",
    headcodePrefix: "1E",
    toc: "TP",
    origin: "MANVIC",
    stops: ["HUDRSFD", "LDS"],
    dest: "YORK",
    depHour: 14,
    durationMin: 72,
    fleetId: "185/1",
    carriages: 3,
    seatsPerCoach: 58,
    lengthMmPerCoach: 23700,
    maxSpeedMph: 100,
  },
  {
    uidBase: "L10",
    headcodePrefix: "2N",
    toc: "SE",
    origin: "CHRX",
    stops: ["LNDBRDG", "SVNOAKS", "TONBRDG"],
    dest: "ASHFDKY",
    depHour: 15,
    durationMin: 78,
    fleetId: "375/9",
    carriages: 8,
    seatsPerCoach: 60,
    lengthMmPerCoach: 20400,
    maxSpeedMph: 100,
    publishesLoading: true,
  },
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatHm(totalMinutes: number): string {
  const m = ((totalMinutes % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

async function main(): Promise<void> {
  console.log("[seed-sample] Seeding realistic sample UK rail runs...");
  const store = new TrainStateStore();
  const dates: string[] = [];
  const now = new Date();
  for (let d = 0; d < 7; d++) {
    const dt = new Date(now.getTime() - d * 86_400_000);
    dates.push(dt.toISOString().slice(0, 10));
  }

  const cancelReasons = [112, 106, 155, 163, 503];
  const lateReasons = [102, 109, 136, 155, 166, 178, 114];

  let count = 0;
  for (let dayIdx = 0; dayIdx < dates.length; dayIdx++) {
    const ssd = dates[dayIdx];
    const ssdCompact = ssd.replaceAll("-", "");

    for (let rIdx = 0; rIdx < ROUTES.length; rIdx++) {
      const spec = ROUTES[rIdx];
      // Two departures per day per route
      for (let trip = 0; trip < 2; trip++) {
        count += 1;
        const depBaseMin = (spec.depHour + trip * 4) * 60 + ((rIdx * 7) % 45);
        const uid = `${spec.uidBase}${trip}${rIdx}`;
        const rid = `${ssdCompact}${700000 + count}`;
        const headcode = `${spec.headcodePrefix}${10 + ((rIdx * 3 + trip) % 85)}`;

        const seedVal = (dayIdx * 31 + rIdx * 17 + trip * 13) % 100;
        const isCancelled = seedVal >= 93;
        const isPartCancelled = !isCancelled && seedVal >= 89 && spec.stops.length > 0;
        let delayMin = 0;
        if (!isCancelled) {
          if (seedVal >= 85) delayMin = 34 + (seedVal % 35);
          else if (seedVal >= 72) delayMin = 16 + (seedVal % 14);
          else if (seedVal >= 52) delayMin = 4 + (seedVal % 10);
          else delayMin = seedVal % 3;
        }

        const allPoints = [spec.origin, ...spec.stops, spec.dest];
        const stepMin = spec.durationMin / Math.max(allPoints.length - 1, 1);

        const orNode = {
          tpl: spec.origin,
          ptd: formatHm(depBaseMin),
          wtd: formatHm(depBaseMin),
          can: isCancelled,
        };
        const ipNodes = spec.stops.map((tpl, idx) => {
          const t = Math.round(depBaseMin + stepMin * (idx + 1));
          return {
            tpl,
            pta: formatHm(t),
            ptd: formatHm(t + 2),
            wta: formatHm(t),
            wtd: formatHm(t + 2),
            can: isCancelled || (isPartCancelled && idx === spec.stops.length - 1),
          };
        });
        const dtNode = {
          tpl: spec.dest,
          pta: formatHm(depBaseMin + spec.durationMin),
          wta: formatHm(depBaseMin + spec.durationMin),
          can: isCancelled,
        };

        const schedEnvelope = JSON.stringify({
          messageType: "bytes",
          bytes: JSON.stringify({
            ts: `${ssd}T${formatHm(Math.max(depBaseMin - 30, 0))}:00Z`,
            version: "18.0",
            uR: {
              schedule: {
                rid,
                uid,
                trainId: headcode,
                ssd,
                toc: spec.toc,
                isPassengerSvc: true,
                cancelReason:
                  isCancelled || isPartCancelled
                    ? cancelReasons[count % cancelReasons.length]
                    : undefined,
                OR: orNode,
                IP: ipNodes.length === 1 ? ipNodes[0] : ipNodes,
                DT: dtNode,
              },
            },
          }),
        });

        const parsedSched = parseDarwinMessage(schedEnvelope);
        if (parsedSched) store.applyDarwinEvents(parsedSched);

        if (!isCancelled) {
          const locations = allPoints.map((tpl, idx) => {
            const schedM = Math.round(depBaseMin + stepMin * idx);
            const progDelay = Math.round(
              (delayMin * (idx + 1)) / allPoints.length,
            );
            const isOrigin = idx === 0;
            const isDest = idx === allPoints.length - 1;
            return {
              tpl,
              pta: isOrigin ? undefined : formatHm(schedM),
              ptd: isDest ? undefined : formatHm(schedM + (isOrigin ? 0 : 2)),
              plat: String(((idx + rIdx) % 8) + 1),
              length: spec.carriages,
              arr: isOrigin
                ? undefined
                : { at: formatHm(schedM + progDelay), src: "Darwin" },
              dep: isDest
                ? undefined
                : {
                    at: formatHm(schedM + (isOrigin ? 0 : 2) + progDelay),
                    src: "Darwin",
                  },
            };
          });

          const tsEnvelope = JSON.stringify({
            messageType: "bytes",
            bytes: JSON.stringify({
              ts: new Date().toISOString(),
              version: "18.0",
              uR: {
                TS: {
                  rid,
                  uid,
                  ssd,
                  LateReason:
                    delayMin >= 3
                      ? lateReasons[count % lateReasons.length]
                      : undefined,
                  Location: locations,
                },
              },
            }),
          });
          const parsedTs = parseDarwinMessage(tsEnvelope);
          if (parsedTs) store.applyDarwinEvents(parsedTs);

          // Add live loading telemetry for today's runs on loading-enabled TOCs
          if (dayIdx === 0 && spec.publishesLoading) {
            const baseLoad = 38 + ((rIdx * 17 + trip * 19) % 58);
            const coaches = Array.from(
              { length: Math.min(spec.carriages, 10) },
              (_, cIdx) => ({
                coachNumber: String.fromCharCode(65 + cIdx),
                loadingPct: Math.min(
                  115,
                  Math.max(15, baseLoad + ((cIdx % 4) - 1) * 9),
                ),
              }),
            );
            const loadMsg = JSON.stringify({
              ts: new Date().toISOString(),
              version: "18.0",
              uR: {
                formationLoading: {
                  rid,
                  tpl: spec.stops[0] ?? spec.origin,
                  coachLoading: coaches.map((c) => ({
                    coachNumber: c.coachNumber,
                    value: c.loadingPct,
                  })),
                },
              },
            });
            const parsedLoad = parseDarwinMessage(loadMsg);
            if (parsedLoad) store.applyDarwinEvents(parsedLoad);
          }
        }

        // Consist XML matching the Darwin run
        const fleetPrefix = spec.fleetId.split("/")[0];
        const unitNum = `${fleetPrefix}${100 + ((rIdx * 11 + trip) % 80)}`;
        const hasDefect = count % 9 === 0;
        const vehiclesXml = Array.from({ length: spec.carriages }, (_, vIdx) => {
          const vehicleId = `${fleetPrefix}${vIdx + 1}${pad2(count % 90)}`;
          const defectXml =
            hasDefect && vIdx === 0
              ? `<Defect><DefectCode>HVAC-04</DefectCode><DefectDescription>Saloon air conditioning reduced output</DefectDescription><DefectStatus>OPEN</DefectStatus></Defect>`
              : "";
          return `
            <Vehicle>
              <VehicleId>${vehicleId}</VehicleId>
              <TypeOfVehicle>PassengerCoach</TypeOfVehicle>
              <ResourcePosition>${vIdx + 1}</ResourcePosition>
              <SpecificType>Class ${fleetPrefix}</SpecificType>
              <Length>${spec.lengthMmPerCoach}</Length>
              <Weight>42</Weight>
              <NumberOfSeats>${spec.seatsPerCoach}</NumberOfSeats>
              <MaximumSpeed>${spec.maxSpeedMph}</MaximumSpeed>
              ${defectXml}
            </Vehicle>`;
        }).join("");

        const consistXml = `<?xml version="1.0" encoding="UTF-8"?>
<PassengerTrainConsistMessage>
  <TrainOperationalIdentification>
    <TransportOperationalIdentifiers>
      <Core>${uid}${ssdCompact}</Core>
      <StartDate>${ssd}</StartDate>
    </TransportOperationalIdentifiers>
  </TrainOperationalIdentification>
  <OperationalTrainNumberIdentifier>
    <OperationalTrainNumber>${headcode}</OperationalTrainNumber>
  </OperationalTrainNumberIdentifier>
  <ResponsibleRU>${spec.toc}</ResponsibleRU>
  <Allocation>
    <TrainOriginLocation>
      <LocationSubsidiaryIdentification>
        <LocationSubsidiaryCode>${spec.origin}</LocationSubsidiaryCode>
      </LocationSubsidiaryIdentification>
    </TrainOriginLocation>
    <TrainDestLocation>
      <LocationSubsidiaryIdentification>
        <LocationSubsidiaryCode>${spec.dest}</LocationSubsidiaryCode>
      </LocationSubsidiaryIdentification>
    </TrainDestLocation>
    <ResourceGroup>
      <ResourceGroupId>${unitNum}</ResourceGroupId>
      <FleetId>${spec.fleetId}</FleetId>
      ${vehiclesXml}
    </ResourceGroup>
  </Allocation>
</PassengerTrainConsistMessage>`;

        const parsedConsist = parseConsistXml(consistXml);
        if (parsedConsist.length > 0) {
          store.applyConsistAllocations(parsedConsist);
        }
      }
    }
  }

  const batch = store.drainDirtyBatch();
  const flushed = await flushBatchToDb(batch);
  await refreshDailyRollups(dates);
  await Promise.all([
    updateHeartbeat("darwin", {
      status: "sample_seeded",
      lastMessageAt: new Date(),
      messagesProcessed: flushed.runsFlushed * 2,
      activeInMemory: 0,
      lastError: null,
    }),
    updateHeartbeat("consist", {
      status: "sample_seeded",
      lastMessageAt: new Date(),
      messagesProcessed: flushed.consistsFlushed,
      activeInMemory: 0,
      lastError: null,
    }),
  ]);

  console.log(
    `[seed-sample] Done: ${flushed.runsFlushed} runs, ${flushed.stopsFlushed} stops, ${flushed.consistsFlushed} consist allocations across ${dates.length} days.`,
  );
  await closeDb();
}

main().catch(async (err) => {
  console.error("[seed-sample] Failed:", err);
  await closeDb();
  process.exit(1);
});
