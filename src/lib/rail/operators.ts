export type DelayRepayTier = "none" | "15" | "30" | "60" | "120" | "cancelled";
export type PpmSector = "long_distance" | "lse" | "regional" | "scotland";

export interface RailOperator {
  code: string;
  name: string;
  shortName: string;
  delayRepayMin: 15 | 30 | 60;
  ppmSector: PpmSector;
  ppmThresholdMin: 5 | 10;
  claimUrl: string;
  accentHex: string;
  publishesLoading: boolean;
  logoPath: string | null;
  participatesInDelayRepay: boolean;
  compensationScheme: string;
}

/**
 * Non-National-Rail, international, heritage, or placeholder TOC codes
 * excluded from GB National Rail punctuality leaderboards and Delay Repay
 * eligibility (e.g. SJ = South Yorkshire Supertram, LT = London Underground,
 * TW = Tyne & Wear Metro, ES = Eurostar, UNK = unknown).
 */
export const EXCLUDED_TOC_CODES = [
  "UNK",
  "SJ",
  "NY",
  "WR",
  "SP",
  "LS",
  "ZZ",
  "LT",
  "TW",
  "ES",
] as const;

const EXCLUDED_TOC_SET = new Set<string>(EXCLUDED_TOC_CODES);

export function isExcludedToc(tocCode: string | null | undefined): boolean {
  const code = (tocCode ?? "").trim().toUpperCase();
  return !code || EXCLUDED_TOC_SET.has(code);
}

/**
 * Legacy or non-Darwin TOC aliases mapped to their active Darwin PushPort
 * 2-letter TOC code.
 */
export const TOC_ALIASES: Record<string, string> = {
  GA: "LE",
  EC: "GR",
  LN: "LM",
  WM: "LM",
  TF: "AW",
};

export function canonicalizeTocCode(tocCode: string | null | undefined): string {
  const code = (tocCode ?? "").trim().toUpperCase();
  if (!code) return "UNK";
  return TOC_ALIASES[code] ?? code;
}

export function getTocCodesForCanonical(tocCode: string | null | undefined): string[] {
  const canonical = canonicalizeTocCode(tocCode);
  const codes = new Set<string>([canonical]);
  for (const [alias, target] of Object.entries(TOC_ALIASES)) {
    if (target === canonical) {
      codes.add(alias);
    }
  }
  return Array.from(codes);
}

const UK_DATE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Returns the YYYY-MM-DD calendar date in Europe/London local time.
 */
export function getTodayUkDateStr(now: Date = new Date()): string {
  return UK_DATE_FMT.format(now);
}

/**
 * Adds or subtracts whole calendar days from a YYYY-MM-DD UK date string
 * safely across GMT/BST daylight saving transitions.
 */
export function addCalendarDays(dateStr: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const dt = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays),
  );
  return dt.toISOString().slice(0, 10);
}

export function offsetUkDateStr(offsetDays: number, now: Date = new Date()): string {
  return addCalendarDays(getTodayUkDateStr(now), offsetDays);
}

/**
 * Returns true when a service is scheduled for a future UK date or its
 * scheduled departure is still in the future relative to `now`.
 */
export function isFutureService(
  serviceDate: string,
  scheduledDeparture: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  const todayUk = getTodayUkDateStr(now);
  if (serviceDate > todayUk) {
    return true;
  }
  if (scheduledDeparture) {
    const depMs =
      scheduledDeparture instanceof Date
        ? scheduledDeparture.getTime()
        : Date.parse(scheduledDeparture);
    if (Number.isFinite(depMs) && depMs > now.getTime()) {
      return true;
    }
  }
  return false;
}

/**
 * TOC codes evaluated at the 10-minute (<10m) ORR PPM threshold (Long Distance
 * franchised + open-access operators, plus Caledonian Sleeper).
 */
export const LONG_DISTANCE_TOC_CODES = [
  "VT",
  "GR",
  "EC",
  "XC",
  "EM",
  "GW",
  "TP",
  "CS",
  "GC",
  "HT",
  "LD",
  "LF",
] as const;

const LONG_DISTANCE_SET = new Set<string>(LONG_DISTANCE_TOC_CODES);

export function isLongDistanceOperator(tocCode: string | null | undefined): boolean {
  const code = canonicalizeTocCode(tocCode);
  return LONG_DISTANCE_SET.has(code);
}

const OPERATORS: Record<string, RailOperator> = {
  VT: {
    code: "VT",
    name: "Avanti West Coast",
    shortName: "Avanti",
    delayRepayMin: 15,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.avantiwestcoast.co.uk/help/delay-repay",
    accentHex: "#004650",
    publishesLoading: false,
    logoPath: "/logos/operators/avanti-west-coast.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  CC: {
    code: "CC",
    name: "c2c",
    shortName: "c2c",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.c2c-online.co.uk/help-feedback/delay-repay/",
    accentHex: "#B5007D",
    publishesLoading: false,
    logoPath: "/logos/operators/c2c.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  CS: {
    code: "CS",
    name: "Caledonian Sleeper",
    shortName: "Sleeper",
    delayRepayMin: 30,
    ppmSector: "scotland",
    ppmThresholdMin: 10,
    claimUrl: "https://www.sleeper.scot/help-support/after-your-trip/",
    accentHex: "#1C355E",
    publishesLoading: false,
    logoPath: "/logos/operators/caledonian-sleeper.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  CH: {
    code: "CH",
    name: "Chiltern Railways",
    shortName: "Chiltern",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.chilternrailways.co.uk/delayrepay15",
    accentHex: "#00B2E3",
    publishesLoading: false,
    logoPath: "/logos/operators/chiltern-railways.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  XC: {
    code: "XC",
    name: "CrossCountry",
    shortName: "CrossCountry",
    delayRepayMin: 30,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.crosscountrytrains.co.uk/customer-service/delay-repay",
    accentHex: "#660F21",
    publishesLoading: false,
    logoPath: "/logos/operators/crosscountry.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  EM: {
    code: "EM",
    name: "East Midlands Railway",
    shortName: "EMR",
    delayRepayMin: 15,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.eastmidlandsrailway.co.uk/delay-repay",
    accentHex: "#4E244F",
    publishesLoading: false,
    logoPath: "/logos/operators/east-midlands-railway.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  XR: {
    code: "XR",
    name: "Elizabeth line",
    shortName: "Elizabeth line",
    delayRepayMin: 30,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://tfl.gov.uk/fares/refunds-and-replacements/overground-and-elizabeth-line-delays",
    accentHex: "#6950A1",
    publishesLoading: false,
    logoPath: "/logos/operators/elizabeth-line.svg",
    participatesInDelayRepay: false,
    compensationScheme: "TfL Service Delay Refunds",
  },
  ES: {
    code: "ES",
    name: "Eurostar",
    shortName: "Eurostar",
    delayRepayMin: 60,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.eurostar.com/uk-en/travel-info/service-information/claiming-compensation",
    accentHex: "#003B5C",
    publishesLoading: false,
    logoPath: "/logos/operators/eurostar.svg",
    participatesInDelayRepay: false,
    compensationScheme: "Eurostar Compensation",
  },
  GX: {
    code: "GX",
    name: "Gatwick Express",
    shortName: "Gatwick Express",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.gatwickexpress.com/help-and-support/delay-repay-compensation",
    accentHex: "#D71920",
    publishesLoading: true,
    logoPath: "/logos/operators/gatwick-express.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  GC: {
    code: "GC",
    name: "Grand Central",
    shortName: "Grand Central",
    delayRepayMin: 60,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://compensation.grandcentralrail.com/",
    accentHex: "#F58220",
    publishesLoading: false,
    logoPath: "/logos/operators/grand-central.svg",
    participatesInDelayRepay: false,
    compensationScheme: "Charter Compensation",
  },
  GN: {
    code: "GN",
    name: "Great Northern",
    shortName: "Great Northern",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.greatnorthernrail.com/help-and-support/delay-repay-compensation",
    accentHex: "#0073CF",
    publishesLoading: true,
    logoPath: "/logos/operators/great-northern.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  GW: {
    code: "GW",
    name: "Great Western Railway",
    shortName: "GWR",
    delayRepayMin: 15,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.gwr.com/help-and-support/refunds-and-compensation/delay-repay",
    accentHex: "#0A493E",
    publishesLoading: true,
    logoPath: "/logos/operators/gwr.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  LE: {
    code: "LE",
    name: "Greater Anglia",
    shortName: "Greater Anglia",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.greateranglia.co.uk/about-us/our-performance/delay-repay",
    accentHex: "#D70428",
    publishesLoading: false,
    logoPath: "/logos/operators/greater-anglia.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  HX: {
    code: "HX",
    name: "Heathrow Express",
    shortName: "Heathrow Express",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.heathrowexpress.com/help-centre",
    accentHex: "#532E63",
    publishesLoading: false,
    logoPath: "/logos/operators/heathrow-express.svg",
    participatesInDelayRepay: false,
    compensationScheme: "Delay Compensation Scheme",
  },
  HT: {
    code: "HT",
    name: "Hull Trains",
    shortName: "Hull Trains",
    delayRepayMin: 30,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.hulltrains.co.uk/support-and-contact/refunds-and-compensation",
    accentHex: "#DE005C",
    publishesLoading: false,
    logoPath: "/logos/operators/hull-trains.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  IL: {
    code: "IL",
    name: "Island Line",
    shortName: "Island Line",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.southwesternrailway.com/contact-and-help/delay-repay",
    accentHex: "#0092CB",
    publishesLoading: false,
    logoPath: "/logos/operators/island-line.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  GR: {
    code: "GR",
    name: "London North Eastern Railway",
    shortName: "LNER",
    delayRepayMin: 30,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.lner.co.uk/support/delay-repay/",
    accentHex: "#CE0E2D",
    publishesLoading: false,
    logoPath: "/logos/operators/lner.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  LM: {
    code: "LM",
    name: "West Midlands Trains",
    shortName: "WMR / LNR",
    delayRepayMin: 15,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://www.londonnorthwesternrailway.co.uk/about-us/delay-repay",
    accentHex: "#005E5D",
    publishesLoading: true,
    logoPath: "/logos/operators/london-northwestern-railway.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  LO: {
    code: "LO",
    name: "London Overground",
    shortName: "Overground",
    delayRepayMin: 30,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://tfl.gov.uk/fares/refunds-and-replacements/overground-and-elizabeth-line-delays",
    accentHex: "#EE7C0E",
    publishesLoading: true,
    logoPath: "/logos/operators/london-overground.svg",
    participatesInDelayRepay: false,
    compensationScheme: "TfL Service Delay Refunds",
  },
  LT: {
    code: "LT",
    name: "London Underground",
    shortName: "Underground",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://tfl.gov.uk/fares/refunds-and-replacements/tube-and-dlr-delays",
    accentHex: "#DC241F",
    publishesLoading: false,
    logoPath: "/logos/operators/london-underground.svg",
    participatesInDelayRepay: false,
    compensationScheme: "TfL Service Delay Refunds",
  },
  LD: {
    code: "LD",
    name: "Lumo (East Coast)",
    shortName: "Lumo EC",
    delayRepayMin: 30,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.lumo.co.uk/help/delay-repay",
    accentHex: "#1E32FA",
    publishesLoading: false,
    logoPath: "/logos/operators/lumo.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  LF: {
    code: "LF",
    name: "Lumo (West Coast)",
    shortName: "Lumo WC",
    delayRepayMin: 30,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.lumo.co.uk/help/delay-repay",
    accentHex: "#1E32FA",
    publishesLoading: false,
    logoPath: "/logos/operators/lumo.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  ME: {
    code: "ME",
    name: "Merseyrail",
    shortName: "Merseyrail",
    delayRepayMin: 30,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://www.merseyrail.org/about-us/performance-information/compensation-and-complaints-performance/",
    accentHex: "#FFD100",
    publishesLoading: false,
    logoPath: "/logos/operators/merseyrail.svg",
    participatesInDelayRepay: false,
    compensationScheme: "Passenger's Charter",
  },
  NT: {
    code: "NT",
    name: "Northern",
    shortName: "Northern",
    delayRepayMin: 15,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://www.northernrailway.co.uk/delayrepay",
    accentHex: "#0B2D6D",
    publishesLoading: false,
    logoPath: "/logos/operators/northern.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  SR: {
    code: "SR",
    name: "ScotRail",
    shortName: "ScotRail",
    delayRepayMin: 30,
    ppmSector: "scotland",
    ppmThresholdMin: 5,
    claimUrl: "https://www.scotrail.co.uk/plan-your-journey/our-delay-repay-guarantee",
    accentHex: "#1A3768",
    publishesLoading: false,
    logoPath: "/logos/operators/scotrail.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  SW: {
    code: "SW",
    name: "South Western Railway",
    shortName: "SWR",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.southwesternrailway.com/contact-and-help/delay-repay",
    accentHex: "#0092CB",
    publishesLoading: true,
    logoPath: "/logos/operators/south-western-railway.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  SE: {
    code: "SE",
    name: "Southeastern",
    shortName: "Southeastern",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://delayrepay.southeasternrailway.co.uk/",
    accentHex: "#002B5C",
    publishesLoading: true,
    logoPath: "/logos/operators/southeastern.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  SN: {
    code: "SN",
    name: "Southern",
    shortName: "Southern",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.southernrailway.com/help-and-support/delay-repay-compensation",
    accentHex: "#007B3D",
    publishesLoading: true,
    logoPath: "/logos/operators/southern.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  TL: {
    code: "TL",
    name: "Thameslink",
    shortName: "Thameslink",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.thameslinkrailway.com/help-and-support/delay-repay",
    accentHex: "#E9428A",
    publishesLoading: true,
    logoPath: "/logos/operators/thameslink.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  TP: {
    code: "TP",
    name: "TransPennine Express",
    shortName: "TPE",
    delayRepayMin: 15,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.tpexpress.co.uk/help/delay-repay-compensation",
    accentHex: "#00A1DE",
    publishesLoading: false,
    logoPath: "/logos/operators/transpennine-express.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  AW: {
    code: "AW",
    name: "Transport for Wales",
    shortName: "TfW",
    delayRepayMin: 15,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://tfw.wales/help-and-contact/rail/delay-repay",
    accentHex: "#E4002B",
    publishesLoading: false,
    logoPath: "/logos/operators/transport-for-wales.svg",
    participatesInDelayRepay: true,
    compensationScheme: "Delay Repay",
  },
  TW: {
    code: "TW",
    name: "Tyne and Wear Metro",
    shortName: "Tyne & Wear Metro",
    delayRepayMin: 15,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://refund-portal.nexus.org.uk/",
    accentHex: "#FFB81C",
    publishesLoading: false,
    logoPath: "/logos/operators/tyne-and-wear-metro.svg",
    participatesInDelayRepay: false,
    compensationScheme: "Metro Refunds",
  },
};

export function resolveOperator(tocCode: string | null | undefined): RailOperator {
  const code = canonicalizeTocCode(tocCode);
  if (code && OPERATORS[code]) {
    return {
      ...OPERATORS[code],
      participatesInDelayRepay:
        OPERATORS[code].participatesInDelayRepay && !isExcludedToc(code),
    };
  }
  return {
    code: code || "UNK",
    name: code ? `Operator ${code}` : "Unknown Operator",
    shortName: code || "UNK",
    delayRepayMin: 15,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://www.nationalrail.co.uk/help-and-assistance/compensation-and-refunds/",
    accentHex: "#003875",
    publishesLoading: false,
    logoPath: null,
    participatesInDelayRepay: false,
    compensationScheme: "National Rail Conditions of Travel",
  };
}

export function getAllOperators(): RailOperator[] {
  return Object.values(OPERATORS)
    .filter((op) => !isExcludedToc(op.code))
    .map((op) => ({ ...op }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getCanonicalOperators(): RailOperator[] {
  const seen = new Set<string>();
  const list: RailOperator[] = [];
  for (const op of Object.values(OPERATORS)) {
    if (isExcludedToc(op.code)) continue;
    if (!seen.has(op.name)) {
      seen.add(op.name);
      list.push({ ...op });
    }
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export function computeDelayRepay(
  delayMin: number | null | undefined,
  isCancelled: boolean,
  tocCode: string,
): { tier: DelayRepayTier; eligible: boolean; thresholdMin: number } {
  const op = resolveOperator(tocCode);
  const thresholdMin = op.delayRepayMin;

  if (isExcludedToc(tocCode)) {
    return {
      tier: "none",
      eligible: false,
      thresholdMin,
    };
  }

  if (isCancelled) {
    return {
      tier: "cancelled",
      eligible: op.participatesInDelayRepay,
      thresholdMin,
    };
  }

  if (delayMin == null || !Number.isFinite(delayMin) || delayMin < 15) {
    return {
      tier: "none",
      eligible: false,
      thresholdMin,
    };
  }

  let tier: DelayRepayTier = "15";
  if (delayMin >= 120) {
    tier = "120";
  } else if (delayMin >= 60) {
    tier = "60";
  } else if (delayMin >= 30) {
    tier = "30";
  }

  return {
    tier,
    eligible: delayMin >= thresholdMin,
    thresholdMin,
  };
}
