import { getTiplocsForStationCode } from "@/lib/rail/stations";

export interface CrowdingCity {
  id: string;
  label: string;
  crsCodes: readonly string[];
  extraTiplocs?: readonly string[];
}

export const DEFAULT_CROWDING_CITY_ID = "london";

export const CROWDING_CITIES: readonly CrowdingCity[] = [
  {
    id: "london",
    label: "London",
    crsCodes: [
      "PAD",
      "VIC",
      "CHX",
      "LBG",
      "LST",
      "CST",
      "KGX",
      "STP",
      "BFR",
      "ZFD",
      "MOG",
      "WAE",
      "SRA",
      "CLJ",
      "EUS",
      "WAT",
      "MYB",
      "FST",
      "ZLW",
      "CTK",
      "ECR",
      "VXH",
      "HHY",
      "WIJ",
    ],
    extraTiplocs: [
      "BONDST",
      "TOTCTRD",
      "CANWHRF",
      "WCHAPXR",
      "FRNDXR",
      "PADTLL",
      "LIVSTLL",
      "ABWDXR",
      "WOLWXR",
      "CUSTMHS",
      "EALINGB",
      "STFD",
      "LEWISHM",
    ],
  },
  { id: "brighton", label: "Brighton", crsCodes: ["BTN", "HOV", "PRT"] },
  { id: "reading", label: "Reading", crsCodes: ["RDG"] },
  { id: "cambridge", label: "Cambridge", crsCodes: ["CBG", "CMB"] },
  { id: "oxford", label: "Oxford", crsCodes: ["OXF", "OXP"] },
  { id: "canterbury", label: "Canterbury", crsCodes: ["CBW", "CBE"] },
  { id: "ashford", label: "Ashford", crsCodes: ["AFK"] },
  { id: "dover", label: "Dover", crsCodes: ["DVP"] },
  { id: "hastings", label: "Hastings", crsCodes: ["HGS", "SLQ"] },
  { id: "luton", label: "Luton", crsCodes: ["LUT", "LTN"] },
  { id: "bedford", label: "Bedford", crsCodes: ["BDM"] },
  { id: "peterborough", label: "Peterborough", crsCodes: ["PBO"] },
  { id: "gatwick", label: "Gatwick Airport", crsCodes: ["GTW"] },
  { id: "heathrow", label: "Heathrow Airport", crsCodes: ["HXX", "HAF", "HWV"] },
  { id: "birmingham", label: "Birmingham", crsCodes: ["BMO", "BHM", "BSW"] },
];

const cityById = new Map<string, CrowdingCity>(
  CROWDING_CITIES.map((city) => [city.id, city]),
);

const tiplocsCache = new Map<string, string[]>();

export function resolveCrowdingCity(cityId?: string | null): CrowdingCity {
  const normalized = cityId?.trim().toLowerCase();
  if (normalized) {
    const match = cityById.get(normalized);
    if (match) return match;
  }
  return cityById.get(DEFAULT_CROWDING_CITY_ID) ?? CROWDING_CITIES[0];
}

export function getCityTiplocs(city: CrowdingCity): string[] {
  const cached = tiplocsCache.get(city.id);
  if (cached) return cached;

  const set = new Set<string>();
  for (const crs of city.crsCodes) {
    for (const tiploc of getTiplocsForStationCode(crs)) {
      const clean = tiploc.trim().toUpperCase();
      if (clean) set.add(clean);
    }
  }
  if (city.extraTiplocs) {
    for (const tiploc of city.extraTiplocs) {
      const clean = tiploc.trim().toUpperCase();
      if (clean) set.add(clean);
    }
  }

  const list = Array.from(set);
  tiplocsCache.set(city.id, list);
  return list;
}
