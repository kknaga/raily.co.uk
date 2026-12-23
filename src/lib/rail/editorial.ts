import { formatDuration } from "@/lib/format";
import type { TimeWindow } from "@/lib/queries/leaderboards";
import type {
  OperatorProfileData,
  RouteProfileData,
  TrainClassProfileData,
} from "@/lib/queries/profiles";
import { formatFormationBreakdown, formatFormationHeadline } from "./formations";

function windowLabel(window: TimeWindow): string {
  switch (window) {
    case "24h":
      return "the past 24 hours";
    case "7d":
      return "the past 7 days";
    case "30d":
      return "the past 30 days";
    case "90d":
      return "the past 90 days";
  }
}

function formatPct(val: number): string {
  return `${val.toFixed(1)}%`;
}

function punctualityTierNote(ppmPct: number): string {
  if (ppmPct >= 92) return "strong overall reliability";
  if (ppmPct >= 85) return "steady overall punctuality";
  if (ppmPct >= 75) return "moderate punctuality with regular delays";
  return "elevated disruption compared with typical UK rail benchmarks";
}

function joinNaturalList(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

export function buildRouteEditorial(
  profile: RouteProfileData,
  window: TimeWindow,
): string[] {
  const { route, primaryOperator, cadence, summary, topReasons } = profile;
  const period = windowLabel(window);
  const ppmLimit = primaryOperator.ppmThresholdMin === 10 ? "10" : "5";

  if (summary.evaluatedRuns === 0) {
    const cadenceDesc =
      cadence.totalTrips > 0
        ? ` Today's timetable lists ${cadence.totalTrips} scheduled ${cadence.totalTrips === 1 ? "departure" : "departures"} (${cadence.cadenceLabel}).`
        : "";
    return [
      `Direct services from ${route.originName} to ${route.destName} are operated primarily by ${primaryOperator.name}.${cadenceDesc} No concluded services have been recorded in ${period} yet for this time window—switch to 7d or 30d above to review longer-term punctuality and cancellation history.`,
      `Under ${primaryOperator.name}'s ${primaryOperator.compensationScheme} policy, passengers arriving ${primaryOperator.delayRepayMin} or more minutes late at ${route.destName} due to delays or cancellations may be eligible to claim compensation within 28 days of travel.`,
    ];
  }

  const parts1: string[] = [];
  parts1.push(
    `Over ${period}, ${summary.evaluatedRuns.toLocaleString("en-GB")} concluded ${primaryOperator.name} services ran from ${route.originName} to ${route.destName}, achieving ${formatPct(summary.ppmPct)} PPM (arriving within ${ppmLimit} minutes of schedule) and ${formatPct(summary.onTime3mPct)} within 3 minutes—indicating ${punctualityTierNote(summary.ppmPct)}.`,
  );

  parts1.push(
    `Average arrival delay across concluded runs was ${summary.avgDelayMin.toFixed(1)} minutes (worst recorded +${summary.maxDelayMin}m), with a ${formatPct(summary.cancelRatePct)} weighted cancellation rate (${summary.cancelledRuns} full and ${summary.partCancelledRuns} part cancellations).`,
  );

  const parts2: string[] = [];
  if (cadence.totalTrips > 0) {
    const durNote =
      summary.avgDurationMin != null
        ? ` with a typical end-to-end journey time of ${formatDuration(summary.avgDurationMin)}`
        : "";
    parts2.push(
      `The selected day's timetable features ${cadence.totalTrips} scheduled ${cadence.totalTrips === 1 ? "departure" : "departures"} (${cadence.cadenceLabel})${durNote}.`,
    );
  } else if (summary.avgDurationMin != null) {
    parts2.push(
      `Completed end-to-end journeys on this route average ${formatDuration(summary.avgDurationMin)}.`,
    );
  }

  if (summary.commonClasses.length > 0) {
    const formationNote =
      summary.avgCarriages != null
        ? ` (typically ${summary.avgCarriages} carriages${summary.avgSeats ? ` and ${summary.avgSeats} seats` : ""})`
        : "";
    parts2.push(
      `Services are commonly worked by ${joinNaturalList(summary.commonClasses.slice(0, 3))}${formationNote}.`,
    );
  }

  if (topReasons.length > 0) {
    const lead = topReasons[0];
    parts2.push(
      `The most frequent recorded cause of disruption in this window was "${lead.description}" (${lead.sharePct}% of attributed incidents).`,
    );
  }

  parts2.push(
    `${formatPct(summary.delayRepayRatePct)} of concluded services (${summary.drEligibleRuns.toLocaleString("en-GB")} runs) met ${primaryOperator.shortName}'s ${primaryOperator.delayRepayMin}+ minute ${primaryOperator.compensationScheme} threshold.`,
  );

  return [parts1.join(" "), parts2.join(" ")];
}

export function buildOperatorEditorial(
  profile: OperatorProfileData,
  window: TimeWindow,
): string[] {
  const { operator, summary, topDelayedRoutes, topPunctualRoutes, reasons } =
    profile;
  const period = windowLabel(window);

  if (summary.evaluatedRuns === 0) {
    return [
      `${operator.name} (${operator.code}) has no concluded services recorded in ${period} for this selected window. Switch to 7d or 30d above to review full route rankings, cancellation trends, and primary disruption causes.`,
      `${operator.name} participates in ${operator.compensationScheme} with a ${operator.delayRepayMin}-minute minimum delay threshold for eligible passenger claims.`,
    ];
  }

  const p1: string[] = [
    `Across ${period}, ${operator.name} (${operator.code}) recorded ${summary.evaluatedRuns.toLocaleString("en-GB")} concluded services out of ${summary.totalRuns.toLocaleString("en-GB")} scheduled, posting ${formatPct(summary.ppmPct)} PPM (<${operator.ppmThresholdMin}m) and ${formatPct(summary.onTime3mPct)} arriving within 3 minutes.`,
    `The operator's average delay stood at ${summary.avgDelayMin.toFixed(1)} minutes (maximum +${summary.maxDelayMin}m), alongside a ${formatPct(summary.cancelRatePct)} weighted cancellation rate (${summary.cancelledRuns.toLocaleString("en-GB")} full and ${summary.partCancelledRuns.toLocaleString("en-GB")} part cancellations).`,
  ];

  const p2: string[] = [];
  if (topDelayedRoutes.length > 0 && topPunctualRoutes.length > 0) {
    const worst = topDelayedRoutes[0];
    const best = topPunctualRoutes[0];
    p2.push(
      `Route performance varied across the network: ${worst.originName} to ${worst.destName} averaged ${worst.avgDelayMin.toFixed(1)}m delay (${formatPct(worst.ppmPct)} PPM), whereas ${best.originName} to ${best.destName} achieved ${formatPct(best.ppmPct)} PPM.`,
    );
  }

  if (reasons.length > 0) {
    const topCause = reasons[0];
    p2.push(
      `The leading reported disruption cause was "${topCause.description}" (${topCause.sharePct}% of attributed incidents).`,
    );
  }

  p2.push(
    `In total, ${summary.drEligibleRuns.toLocaleString("en-GB")} concluded ${operator.shortName} services qualified under its ${operator.delayRepayMin}+ minute ${operator.compensationScheme} threshold.`,
  );

  return [p1.join(" "), p2.join(" ")];
}

export function buildTrainClassEditorial(
  profile: TrainClassProfileData,
  window: TimeWindow,
): string[] {
  const { trainClass, operators, summary, topRoutes } = profile;
  const period = windowLabel(window);
  const opNames = joinNaturalList(operators.slice(0, 4).map((o) => o.shortName));
  const formationHeadline = formatFormationHeadline(summary.formations);
  const formationDetail = formatFormationBreakdown(summary.formations);

  const p1: string[] = [];
  if (summary.evaluatedRuns > 0) {
    p1.push(
      `Over ${period}, ${trainClass} rolling stock completed ${summary.evaluatedRuns.toLocaleString("en-GB")} concluded passenger services${opNames ? ` with ${opNames}` : ""}, recording ${formatPct(summary.ppmPct)} PPM and ${formatPct(summary.onTime3mPct)} within 3 minutes.`,
      `Services averaged ${summary.avgDelayMin.toFixed(1)} minutes delay with a ${formatPct(summary.cancelRatePct)} weighted cancellation rate (${summary.cancelledRuns.toLocaleString("en-GB")} full and ${summary.partCancelledRuns.toLocaleString("en-GB")} part cancellations).`,
    );
  } else {
    p1.push(
      `${trainClass} units${opNames ? ` operated by ${opNames}` : ""} have no concluded services in ${period} for the selected filter—try switching to the 7d or 30d window above for historical fleet performance.`,
    );
  }

  const p2: string[] = [];
  if (formationDetail) {
    p2.push(
      `Network Rail Consist allocations show ${formationHeadline} configurations (${formationDetail}).`,
    );
  } else if (summary.avgCarriages != null) {
    p2.push(
      `Observed formations average ${summary.avgCarriages} carriages${summary.avgSeats ? ` and ${summary.avgSeats} fixed seats` : ""}.`,
    );
  }

  if (topRoutes.length > 0) {
    const routeSummary = joinNaturalList(
      topRoutes.slice(0, 2).map((r) => `${r.originName} to ${r.destName}`),
    );
    p2.push(
      `Principal corridors worked by this fleet include ${routeSummary}.`,
    );
  }

  if (summary.totalDefects > 0) {
    p2.push(
      `Across the window, ${summary.runsWithDefects.toLocaleString("en-GB")} runs carried open WebGemini maintenance log entries (note that operators vary in closing historical backlog entries).`,
    );
  }

  return p2.length > 0 ? [p1.join(" "), p2.join(" ")] : [p1.join(" ")];
}
