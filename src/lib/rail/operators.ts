export type DelayRepayTier = "none" | "15" | "30" | "60" | "120";
export type PpmSector = "long_distance" | "lse" | "regional";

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
}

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
  "ES",
] as const;

const LONG_DISTANCE_SET = new Set<string>(LONG_DISTANCE_TOC_CODES);

export function isLongDistanceOperator(tocCode: string | null | undefined): boolean {
  const code = (tocCode ?? "").trim().toUpperCase();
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
  },
  CS: {
    code: "CS",
    name: "Caledonian Sleeper",
    shortName: "Sleeper",
    delayRepayMin: 30,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.sleeper.scot/delay-repay/",
    accentHex: "#1C355E",
    publishesLoading: false,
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
  },
  XR: {
    code: "XR",
    name: "Elizabeth line",
    shortName: "Elizabeth line",
    delayRepayMin: 30,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://tfl.gov.uk/fares/refunds-and-replacements",
    accentHex: "#6950A1",
    publishesLoading: false,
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
  },
  GX: {
    code: "GX",
    name: "Gatwick Express",
    shortName: "Gatwick Express",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.gatwickexpress.com/help-and-support/delay-repay",
    accentHex: "#D71920",
    publishesLoading: true,
  },
  GC: {
    code: "GC",
    name: "Grand Central",
    shortName: "Grand Central",
    delayRepayMin: 60,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.grandcentralrail.com/help/delay-repay",
    accentHex: "#F58220",
    publishesLoading: false,
  },
  GN: {
    code: "GN",
    name: "Great Northern",
    shortName: "Great Northern",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.greatnorthernrail.com/help-and-support/delay-repay",
    accentHex: "#0073CF",
    publishesLoading: true,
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
  },
  GA: {
    code: "GA",
    name: "Greater Anglia",
    shortName: "Greater Anglia",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.greateranglia.co.uk/about-us/our-performance/delay-repay",
    accentHex: "#D70428",
    publishesLoading: false,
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
  },
  HX: {
    code: "HX",
    name: "Heathrow Express",
    shortName: "Heathrow Express",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.heathrowexpress.com/customer-support/delay-repay",
    accentHex: "#532E63",
    publishesLoading: false,
  },
  HT: {
    code: "HT",
    name: "Hull Trains",
    shortName: "Hull Trains",
    delayRepayMin: 30,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.hulltrains.co.uk/customer-service/delay-repay",
    accentHex: "#DE005C",
    publishesLoading: false,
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
  },
  GR: {
    code: "GR",
    name: "London North Eastern Railway",
    shortName: "LNER",
    delayRepayMin: 30,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.lner.co.uk/support/refunds-and-delay-repay/",
    accentHex: "#CE0E2D",
    publishesLoading: false,
  },
  EC: {
    code: "EC",
    name: "London North Eastern Railway",
    shortName: "LNER",
    delayRepayMin: 30,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.lner.co.uk/support/refunds-and-delay-repay/",
    accentHex: "#CE0E2D",
    publishesLoading: false,
  },
  LM: {
    code: "LM",
    name: "London Northwestern Railway",
    shortName: "LNR",
    delayRepayMin: 15,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://www.londonnorthwesternrailway.co.uk/about-us/delay-repay",
    accentHex: "#005E5D",
    publishesLoading: true,
  },
  LN: {
    code: "LN",
    name: "London Northwestern Railway",
    shortName: "LNR",
    delayRepayMin: 15,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://www.londonnorthwesternrailway.co.uk/about-us/delay-repay",
    accentHex: "#005E5D",
    publishesLoading: true,
  },
  LO: {
    code: "LO",
    name: "London Overground",
    shortName: "Overground",
    delayRepayMin: 30,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://tfl.gov.uk/fares/refunds-and-replacements",
    accentHex: "#EE7C0E",
    publishesLoading: false,
  },
  LD: {
    code: "LD",
    name: "Lumo",
    shortName: "Lumo",
    delayRepayMin: 30,
    ppmSector: "long_distance",
    ppmThresholdMin: 10,
    claimUrl: "https://www.lumo.co.uk/plan-your-journey/delay-repay",
    accentHex: "#1E32FA",
    publishesLoading: false,
  },
  ME: {
    code: "ME",
    name: "Merseyrail",
    shortName: "Merseyrail",
    delayRepayMin: 30,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://www.merseyrail.org/contact-us/refunds-and-compensation/",
    accentHex: "#FFD100",
    publishesLoading: false,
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
  },
  SR: {
    code: "SR",
    name: "ScotRail",
    shortName: "ScotRail",
    delayRepayMin: 30,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://www.scotrail.co.uk/plan-your-journey/our-delay-repay-guarantee",
    accentHex: "#1A3768",
    publishesLoading: false,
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
  },
  SE: {
    code: "SE",
    name: "Southeastern",
    shortName: "Southeastern",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.southeasternrailway.co.uk/help/refunds-and-compensation/delay-repay",
    accentHex: "#002B5C",
    publishesLoading: true,
  },
  SN: {
    code: "SN",
    name: "Southern",
    shortName: "Southern",
    delayRepayMin: 15,
    ppmSector: "lse",
    ppmThresholdMin: 5,
    claimUrl: "https://www.southernrailway.com/help-and-support/delay-repay",
    accentHex: "#007B3D",
    publishesLoading: true,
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
  },
  TF: {
    code: "TF",
    name: "Transport for Wales",
    shortName: "TfW",
    delayRepayMin: 15,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://tfw.wales/help-and-contact/rail/delay-repay",
    accentHex: "#E4002B",
    publishesLoading: false,
  },
  WM: {
    code: "WM",
    name: "West Midlands Railway",
    shortName: "WMR",
    delayRepayMin: 15,
    ppmSector: "regional",
    ppmThresholdMin: 5,
    claimUrl: "https://www.westmidlandsrailway.co.uk/about-us/delay-repay",
    accentHex: "#F38020",
    publishesLoading: true,
  },
};

export function resolveOperator(tocCode: string | null | undefined): RailOperator {
  const code = (tocCode ?? "").trim().toUpperCase();
  if (code && OPERATORS[code]) {
    return OPERATORS[code];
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
  };
}

export function getAllOperators(): RailOperator[] {
  const seen = new Set<string>();
  const list: RailOperator[] = [];
  for (const op of Object.values(OPERATORS)) {
    if (!seen.has(op.code)) {
      seen.add(op.code);
      list.push(op);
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

  if (isCancelled) {
    return {
      tier: "60",
      eligible: true,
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
