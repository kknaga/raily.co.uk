export type CityRegion =
  | "London & South East"
  | "North"
  | "Midlands & East"
  | "South & West"
  | "Scotland & Wales"
  | "Airports";

export interface CityQuickCorridor {
  slug: string;
  label: string;
}

export interface SiteCity {
  id: string;
  label: string;
  code: string;
  region: CityRegion;
  stationSummary: string;
  crsCodes: readonly string[];
  extraTiplocs?: readonly string[];
  featured?: boolean;
  primaryStations: ReadonlyArray<{ code: string; name: string }>;
  quickCorridors?: readonly CityQuickCorridor[];
}

export const ALL_UK_CITY_ID = "all";
export const CITY_COOKIE_NAME = "raily_city";
export const CITY_STORAGE_KEY = "raily:city:v1";
export const CITY_CHANGE_EVENT = "raily:city-change";
export const OPEN_CITY_PICKER_EVENT = "raily:open-city-picker";

export const CITY_REGIONS: readonly CityRegion[] = [
  "London & South East",
  "North",
  "Midlands & East",
  "South & West",
  "Scotland & Wales",
  "Airports",
];

export const SITE_CITIES: readonly SiteCity[] = [
  {
    id: "london",
    label: "London",
    code: "LON",
    region: "London & South East",
    stationSummary: "All 24 termini & Elizabeth line",
    featured: true,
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
    primaryStations: [
      { code: "PAD", name: "London Paddington" },
      { code: "LST", name: "London Liverpool Street" },
      { code: "LBG", name: "London Bridge" },
      { code: "VIC", name: "London Victoria" },
      { code: "WAT", name: "London Waterloo" },
      { code: "KGX", name: "London Kings Cross" },
    ],
    quickCorridors: [
      {
        slug: "southall-to-london-liverpool-street",
        label: "Southall → London Liverpool Street",
      },
      {
        slug: "london-bridge-to-london-charing-cross",
        label: "London Bridge → London Charing Cross",
      },
      {
        slug: "london-paddington-to-london-liverpool-street",
        label: "London Paddington → London Liverpool Street",
      },
      {
        slug: "east-croydon-to-london-bridge",
        label: "East Croydon → London Bridge",
      },
    ],
  },
  {
    id: "manchester",
    label: "Manchester",
    code: "MAN",
    region: "North",
    stationSummary: "Piccadilly, Victoria, Oxford Rd",
    featured: true,
    crsCodes: ["MAN", "MCV", "MCO", "MIA"],
    primaryStations: [
      { code: "MAN", name: "Manchester Piccadilly" },
      { code: "MCV", name: "Manchester Victoria" },
      { code: "MCO", name: "Manchester Oxford Road" },
      { code: "MIA", name: "Manchester Airport" },
    ],
    quickCorridors: [
      {
        slug: "manchester-piccadilly-to-leeds",
        label: "Manchester Piccadilly → Leeds",
      },
      {
        slug: "manchester-piccadilly-to-liverpool-lime-street",
        label: "Manchester Piccadilly → Liverpool Lime Street",
      },
      {
        slug: "manchester-piccadilly-to-london-euston",
        label: "Manchester Piccadilly → London Euston",
      },
    ],
  },
  {
    id: "birmingham",
    label: "Birmingham",
    code: "BHM",
    region: "Midlands & East",
    stationSummary: "New St, Moor St, Snow Hill",
    featured: true,
    crsCodes: ["BHM", "BMO", "BSW"],
    primaryStations: [
      { code: "BHM", name: "Birmingham New Street" },
      { code: "BMO", name: "Birmingham Moor Street" },
      { code: "BSW", name: "Birmingham Snow Hill" },
    ],
    quickCorridors: [
      {
        slug: "birmingham-new-street-to-london-euston",
        label: "Birmingham New Street → London Euston",
      },
      {
        slug: "birmingham-new-street-to-manchester-piccadilly",
        label: "Birmingham New Street → Manchester Piccadilly",
      },
      {
        slug: "birmingham-new-street-to-coventry",
        label: "Birmingham New Street → Coventry",
      },
    ],
  },
  {
    id: "edinburgh",
    label: "Edinburgh",
    code: "EDB",
    region: "Scotland & Wales",
    stationSummary: "Waverley & Haymarket",
    featured: true,
    crsCodes: ["EDB", "HYM"],
    primaryStations: [
      { code: "EDB", name: "Edinburgh" },
      { code: "HYM", name: "Haymarket" },
    ],
    quickCorridors: [
      {
        slug: "edinburgh-to-glasgow-queen-street",
        label: "Edinburgh → Glasgow Queen Street",
      },
      {
        slug: "edinburgh-to-london-kings-cross",
        label: "Edinburgh → London Kings Cross",
      },
    ],
  },
  {
    id: "glasgow",
    label: "Glasgow",
    code: "GLA",
    region: "Scotland & Wales",
    stationSummary: "Central & Queen Street",
    featured: true,
    crsCodes: ["GLC", "GLQ"],
    primaryStations: [
      { code: "GLC", name: "Glasgow Central" },
      { code: "GLQ", name: "Glasgow Queen Street" },
    ],
    quickCorridors: [
      {
        slug: "glasgow-queen-street-to-edinburgh",
        label: "Glasgow Queen Street → Edinburgh",
      },
      {
        slug: "glasgow-central-to-london-euston",
        label: "Glasgow Central → London Euston",
      },
    ],
  },
  {
    id: "leeds",
    label: "Leeds",
    code: "LDS",
    region: "North",
    stationSummary: "Leeds City",
    featured: true,
    crsCodes: ["LDS"],
    primaryStations: [{ code: "LDS", name: "Leeds" }],
    quickCorridors: [
      {
        slug: "leeds-to-manchester-piccadilly",
        label: "Leeds → Manchester Piccadilly",
      },
      {
        slug: "leeds-to-london-kings-cross",
        label: "Leeds → London Kings Cross",
      },
      {
        slug: "leeds-to-york",
        label: "Leeds → York",
      },
    ],
  },
  {
    id: "bristol",
    label: "Bristol",
    code: "BRI",
    region: "South & West",
    stationSummary: "Temple Meads & Parkway",
    featured: true,
    crsCodes: ["BRI", "BPW"],
    primaryStations: [
      { code: "BRI", name: "Bristol Temple Meads" },
      { code: "BPW", name: "Bristol Parkway" },
    ],
    quickCorridors: [
      {
        slug: "bristol-temple-meads-to-london-paddington",
        label: "Bristol Temple Meads → London Paddington",
      },
      {
        slug: "bristol-temple-meads-to-bath-spa",
        label: "Bristol Temple Meads → Bath Spa",
      },
    ],
  },
  {
    id: "brighton",
    label: "Brighton",
    code: "BTN",
    region: "London & South East",
    stationSummary: "Brighton, Hove, Preston Park",
    featured: true,
    crsCodes: ["BTN", "HOV", "PRP"],
    primaryStations: [
      { code: "BTN", name: "Brighton" },
      { code: "HOV", name: "Hove" },
      { code: "PRP", name: "Preston Park" },
    ],
    quickCorridors: [
      {
        slug: "brighton-to-london-victoria",
        label: "Brighton → London Victoria",
      },
      {
        slug: "brighton-to-london-bridge",
        label: "Brighton → London Bridge",
      },
    ],
  },
  {
    id: "liverpool",
    label: "Liverpool",
    code: "LIV",
    region: "North",
    stationSummary: "Lime Street & Central",
    featured: true,
    crsCodes: ["LIV", "LVC", "LVJ"],
    primaryStations: [
      { code: "LIV", name: "Liverpool Lime Street" },
      { code: "LVC", name: "Liverpool Central" },
      { code: "LVJ", name: "James Street" },
    ],
    quickCorridors: [
      {
        slug: "liverpool-lime-street-to-manchester-piccadilly",
        label: "Liverpool Lime Street → Manchester Piccadilly",
      },
      {
        slug: "liverpool-lime-street-to-london-euston",
        label: "Liverpool Lime Street → London Euston",
      },
    ],
  },
  {
    id: "newcastle",
    label: "Newcastle",
    code: "NCL",
    region: "North",
    stationSummary: "Newcastle Central",
    featured: true,
    crsCodes: ["NCL"],
    primaryStations: [{ code: "NCL", name: "Newcastle" }],
    quickCorridors: [
      {
        slug: "newcastle-to-edinburgh",
        label: "Newcastle → Edinburgh",
      },
      {
        slug: "newcastle-to-london-kings-cross",
        label: "Newcastle → London Kings Cross",
      },
    ],
  },
  {
    id: "reading",
    label: "Reading",
    code: "RDG",
    region: "London & South East",
    stationSummary: "Reading",
    featured: true,
    crsCodes: ["RDG"],
    primaryStations: [{ code: "RDG", name: "Reading" }],
    quickCorridors: [
      {
        slug: "reading-to-london-paddington",
        label: "Reading → London Paddington",
      },
      {
        slug: "reading-to-london-liverpool-street",
        label: "Reading → London Liverpool Street",
      },
    ],
  },
  {
    id: "cardiff",
    label: "Cardiff",
    code: "CDF",
    region: "Scotland & Wales",
    stationSummary: "Cardiff Central & Queen St",
    featured: true,
    crsCodes: ["CDF", "CDQ"],
    primaryStations: [
      { code: "CDF", name: "Cardiff Central" },
      { code: "CDQ", name: "Cardiff Queen Street" },
    ],
    quickCorridors: [
      {
        slug: "cardiff-central-to-bristol-temple-meads",
        label: "Cardiff Central → Bristol Temple Meads",
      },
      {
        slug: "cardiff-central-to-london-paddington",
        label: "Cardiff Central → London Paddington",
      },
    ],
  },
  // Additional UK cities & airports
  {
    id: "sheffield",
    label: "Sheffield",
    code: "SHF",
    region: "North",
    stationSummary: "Sheffield",
    crsCodes: ["SHF"],
    primaryStations: [{ code: "SHF", name: "Sheffield" }],
  },
  {
    id: "york",
    label: "York",
    code: "YRK",
    region: "North",
    stationSummary: "York",
    crsCodes: ["YRK"],
    primaryStations: [{ code: "YRK", name: "York" }],
  },
  {
    id: "preston",
    label: "Preston",
    code: "PRE",
    region: "North",
    stationSummary: "Preston",
    crsCodes: ["PRE"],
    primaryStations: [{ code: "PRE", name: "Preston" }],
  },
  {
    id: "cambridge",
    label: "Cambridge",
    code: "CBG",
    region: "Midlands & East",
    stationSummary: "Cambridge & Cambridge North",
    crsCodes: ["CBG", "CMB"],
    primaryStations: [
      { code: "CBG", name: "Cambridge" },
      { code: "CMB", name: "Cambridge North" },
    ],
  },
  {
    id: "nottingham",
    label: "Nottingham",
    code: "NOT",
    region: "Midlands & East",
    stationSummary: "Nottingham",
    crsCodes: ["NOT"],
    primaryStations: [{ code: "NOT", name: "Nottingham" }],
  },
  {
    id: "leicester",
    label: "Leicester",
    code: "LEI",
    region: "Midlands & East",
    stationSummary: "Leicester",
    crsCodes: ["LEI"],
    primaryStations: [{ code: "LEI", name: "Leicester" }],
  },
  {
    id: "coventry",
    label: "Coventry",
    code: "COV",
    region: "Midlands & East",
    stationSummary: "Coventry",
    crsCodes: ["COV"],
    primaryStations: [{ code: "COV", name: "Coventry" }],
  },
  {
    id: "norwich",
    label: "Norwich",
    code: "NRW",
    region: "Midlands & East",
    stationSummary: "Norwich",
    crsCodes: ["NRW"],
    primaryStations: [{ code: "NRW", name: "Norwich" }],
  },
  {
    id: "peterborough",
    label: "Peterborough",
    code: "PBO",
    region: "Midlands & East",
    stationSummary: "Peterborough",
    crsCodes: ["PBO"],
    primaryStations: [{ code: "PBO", name: "Peterborough" }],
  },
  {
    id: "milton-keynes",
    label: "Milton Keynes",
    code: "MKC",
    region: "Midlands & East",
    stationSummary: "Milton Keynes Central",
    crsCodes: ["MKC"],
    primaryStations: [{ code: "MKC", name: "Milton Keynes Central" }],
  },
  {
    id: "oxford",
    label: "Oxford",
    code: "OXF",
    region: "South & West",
    stationSummary: "Oxford & Oxford Parkway",
    crsCodes: ["OXF", "OXP"],
    primaryStations: [
      { code: "OXF", name: "Oxford" },
      { code: "OXP", name: "Oxford Parkway" },
    ],
  },
  {
    id: "southampton",
    label: "Southampton",
    code: "SOU",
    region: "South & West",
    stationSummary: "Southampton Central",
    crsCodes: ["SOU"],
    primaryStations: [{ code: "SOU", name: "Southampton Central" }],
  },
  {
    id: "exeter",
    label: "Exeter",
    code: "EXD",
    region: "South & West",
    stationSummary: "St Davids & Central",
    crsCodes: ["EXD", "EXC"],
    primaryStations: [
      { code: "EXD", name: "Exeter St Davids" },
      { code: "EXC", name: "Exeter Central" },
    ],
  },
  {
    id: "bath",
    label: "Bath",
    code: "BTH",
    region: "South & West",
    stationSummary: "Bath Spa",
    crsCodes: ["BTH"],
    primaryStations: [{ code: "BTH", name: "Bath Spa" }],
  },
  {
    id: "plymouth",
    label: "Plymouth",
    code: "PLY",
    region: "South & West",
    stationSummary: "Plymouth",
    crsCodes: ["PLY"],
    primaryStations: [{ code: "PLY", name: "Plymouth" }],
  },
  {
    id: "swansea",
    label: "Swansea",
    code: "SWA",
    region: "Scotland & Wales",
    stationSummary: "Swansea",
    crsCodes: ["SWA"],
    primaryStations: [{ code: "SWA", name: "Swansea" }],
  },
  {
    id: "aberdeen",
    label: "Aberdeen",
    code: "ABD",
    region: "Scotland & Wales",
    stationSummary: "Aberdeen",
    crsCodes: ["ABD"],
    primaryStations: [{ code: "ABD", name: "Aberdeen" }],
  },
  {
    id: "luton",
    label: "Luton",
    code: "LUT",
    region: "London & South East",
    stationSummary: "Luton & Airport Parkway",
    crsCodes: ["LUT", "LTN"],
    primaryStations: [
      { code: "LUT", name: "Luton" },
      { code: "LTN", name: "Luton Airport Parkway" },
    ],
  },
  {
    id: "bedford",
    label: "Bedford",
    code: "BDM",
    region: "London & South East",
    stationSummary: "Bedford",
    crsCodes: ["BDM"],
    primaryStations: [{ code: "BDM", name: "Bedford" }],
  },
  {
    id: "canterbury",
    label: "Canterbury",
    code: "CBW",
    region: "London & South East",
    stationSummary: "Canterbury West & East",
    crsCodes: ["CBW", "CBE"],
    primaryStations: [
      { code: "CBW", name: "Canterbury West" },
      { code: "CBE", name: "Canterbury East" },
    ],
  },
  {
    id: "ashford",
    label: "Ashford",
    code: "AFK",
    region: "London & South East",
    stationSummary: "Ashford International",
    crsCodes: ["AFK"],
    primaryStations: [{ code: "AFK", name: "Ashford International" }],
  },
  {
    id: "dover",
    label: "Dover",
    code: "DVP",
    region: "London & South East",
    stationSummary: "Dover Priory",
    crsCodes: ["DVP"],
    primaryStations: [{ code: "DVP", name: "Dover Priory" }],
  },
  {
    id: "hastings",
    label: "Hastings",
    code: "HGS",
    region: "London & South East",
    stationSummary: "Hastings & St Leonards",
    crsCodes: ["HGS", "SLQ"],
    primaryStations: [
      { code: "HGS", name: "Hastings" },
      { code: "SLQ", name: "St Leonards Warrior Square" },
    ],
  },
  {
    id: "gatwick",
    label: "Gatwick Airport",
    code: "GTW",
    region: "Airports",
    stationSummary: "Gatwick Airport",
    crsCodes: ["GTW"],
    primaryStations: [{ code: "GTW", name: "Gatwick Airport" }],
  },
  {
    id: "heathrow",
    label: "Heathrow Airport",
    code: "HXX",
    region: "Airports",
    stationSummary: "Terminals 2/3, 4 & 5",
    crsCodes: ["HXX", "HAF", "HWV"],
    primaryStations: [
      { code: "HXX", name: "Heathrow Terminals 2 & 3 Rail" },
      { code: "HAF", name: "Heathrow Terminal 4 Rail" },
      { code: "HWV", name: "Heathrow Terminal 5 Rail" },
    ],
  },
];

const cityById = new Map<string, SiteCity>(
  SITE_CITIES.map((city) => [city.id, city]),
);

export function parseSiteCityId(raw?: string | null): string {
  const normalized = raw?.trim().toLowerCase();
  if (!normalized || normalized === ALL_UK_CITY_ID) return ALL_UK_CITY_ID;
  return cityById.has(normalized) ? normalized : ALL_UK_CITY_ID;
}

export function getSiteCityById(cityId?: string | null): SiteCity | null {
  const id = parseSiteCityId(cityId);
  if (id === ALL_UK_CITY_ID) return null;
  return cityById.get(id) ?? null;
}

function readCookieValue(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const raw = trimmed.slice(prefix.length);
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

export function readSiteCityId(): string {
  if (typeof window === "undefined") return ALL_UK_CITY_ID;
  try {
    const fromCookie = readCookieValue(CITY_COOKIE_NAME);
    if (fromCookie != null && fromCookie.trim() !== "") {
      return parseSiteCityId(fromCookie);
    }
  } catch {
    // Ignore cookie errors
  }
  try {
    const fromStorage = window.localStorage.getItem(CITY_STORAGE_KEY);
    if (fromStorage != null && fromStorage.trim() !== "") {
      return parseSiteCityId(fromStorage);
    }
  } catch {
    // Ignore storage errors
  }
  return ALL_UK_CITY_ID;
}

export function writeSiteCityId(cityId: string): string {
  const next = parseSiteCityId(cityId);
  if (typeof window === "undefined") return next;
  try {
    if (next === ALL_UK_CITY_ID) {
      document.cookie = `${CITY_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
    } else {
      document.cookie = `${CITY_COOKIE_NAME}=${encodeURIComponent(next)}; path=/; max-age=31536000; SameSite=Lax`;
    }
  } catch {
    // Ignore cookie restrictions
  }
  try {
    if (next === ALL_UK_CITY_ID) {
      window.localStorage.removeItem(CITY_STORAGE_KEY);
    } else {
      window.localStorage.setItem(CITY_STORAGE_KEY, next);
    }
  } catch {
    // Ignore storage restrictions
  }
  window.dispatchEvent(new CustomEvent(CITY_CHANGE_EVENT, { detail: next }));
  return next;
}

export function subscribeSiteCity(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handleStorage = (e: StorageEvent) => {
    if (e.key === CITY_STORAGE_KEY || e.key === null) cb();
  };
  window.addEventListener(CITY_CHANGE_EVENT, cb);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(CITY_CHANGE_EVENT, cb);
    window.removeEventListener("storage", handleStorage);
  };
}

export function requestOpenCityPicker(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(OPEN_CITY_PICKER_EVENT));
}
