import {
  computeDelayRepay,
  resolveOperator,
  type DelayRepayTier,
} from "./operators";

export type FormationDeltaStatus = "short" | "strengthened" | "normal";

export interface FormationDeltaResult {
  status: FormationDeltaStatus;
  actualCarriages: number;
  usualCarriages: number;
  delta: number;
  samples: number;
}

export function classifyFormationDelta(
  actualCarriages: number | null | undefined,
  usualCarriages: number | null | undefined,
  samples: number,
): FormationDeltaResult | null {
  if (
    !Number.isFinite(samples) ||
    samples < 3 ||
    actualCarriages == null ||
    usualCarriages == null ||
    actualCarriages <= 0 ||
    usualCarriages <= 0
  ) {
    return null;
  }

  const delta = actualCarriages - usualCarriages;
  const status: FormationDeltaStatus =
    delta < 0 ? "short" : delta > 0 ? "strengthened" : "normal";

  return {
    status,
    actualCarriages,
    usualCarriages,
    delta,
    samples,
  };
}

export type TicketType = "single" | "return";

export interface DelayRepayEstimate {
  eligible: boolean;
  tier: DelayRepayTier;
  scheme: string;
  thresholdMin: 15 | 30 | 60;
  refundPct: number | null;
  estimatedGbp: number | null;
  note: string | null;
}

export function computeDelayRepayEstimate({
  delayMin,
  isCancelled,
  tocCode,
  ticketPriceGbp = null,
  ticketType = "single",
}: {
  delayMin: number | null | undefined;
  isCancelled: boolean;
  tocCode: string;
  ticketPriceGbp?: number | null;
  ticketType?: TicketType;
}): DelayRepayEstimate {
  const op = resolveOperator(tocCode);
  const dr = computeDelayRepay(delayMin, isCancelled, tocCode);

  if (!dr.eligible) {
    return {
      eligible: false,
      tier: dr.tier,
      scheme: op.compensationScheme,
      thresholdMin: op.delayRepayMin,
      refundPct: null,
      estimatedGbp: null,
      note: null,
    };
  }

  if (!op.participatesInDelayRepay) {
    return {
      eligible: true,
      tier: dr.tier,
      scheme: op.compensationScheme,
      thresholdMin: op.delayRepayMin,
      refundPct: null,
      estimatedGbp: null,
      note: isCancelled
        ? `Refund or claim under ${op.compensationScheme}`
        : `Claim under ${op.compensationScheme}`,
    };
  }

  if (isCancelled || dr.tier === "cancelled") {
    return {
      eligible: true,
      tier: "cancelled",
      scheme: op.compensationScheme,
      thresholdMin: op.delayRepayMin,
      refundPct: null,
      estimatedGbp: null,
      note: "Depends on replacement arrival delay or full refund if abandoned",
    };
  }

  let refundPct: number | null = null;
  if (dr.tier === "15") {
    refundPct = ticketType === "return" ? 12.5 : 25;
  } else if (dr.tier === "30") {
    refundPct = ticketType === "return" ? 25 : 50;
  } else if (dr.tier === "60") {
    refundPct = ticketType === "return" ? 50 : 100;
  } else if (dr.tier === "120") {
    refundPct = 100;
  }

  const validFare =
    ticketPriceGbp != null &&
    Number.isFinite(ticketPriceGbp) &&
    ticketPriceGbp > 0
      ? ticketPriceGbp
      : null;

  const estimatedGbp =
    validFare != null && refundPct != null
      ? Number(((validFare * refundPct) / 100).toFixed(2))
      : null;

  return {
    eligible: true,
    tier: dr.tier,
    scheme: op.compensationScheme,
    thresholdMin: op.delayRepayMin,
    refundPct,
    estimatedGbp,
    note: null,
  };
}

export function buildClaimSummaryText(params: {
  serviceDate: string;
  fromName: string;
  toName: string;
  operatorName: string;
  headcode: string | null;
  uid: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  actualArrival: string | null;
  delayMin: number | null;
  isCancelled: boolean;
  reasonText: string | null;
  tierLabel: string;
}): string {
  const lines = [
    `Date: ${params.serviceDate}`,
    `Journey: ${params.fromName} -> ${params.toName}`,
    `Operator: ${params.operatorName}`,
    `Service: ${params.headcode ? `${params.headcode} (` : ""}UID ${params.uid}${params.headcode ? ")" : ""}`,
    `Scheduled: ${params.scheduledDeparture} -> ${params.scheduledArrival}`,
    `Actual arrival: ${params.isCancelled ? "Cancelled" : (params.actualArrival ?? "-")}`,
    `Arrival delay: ${params.isCancelled ? "Cancelled" : params.delayMin != null ? `+${params.delayMin} min` : "-"}`,
    `Qualification: ${params.tierLabel}`,
  ];
  if (params.reasonText) {
    lines.push(`Reported cause: ${params.reasonText}`);
  }
  return lines.join("\n");
}
