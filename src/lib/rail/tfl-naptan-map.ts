export interface TflStationMapping {
  crs: string;
  tiplocs: string[];
  /** TfL Underground/Hub NaPTAN that returns live crowding via api.tfl.gov.uk/crowding/{naptan}/Live */
  tflLiveNaptan: string | null;
  /** TfL / Rail NaPTAN used in NUMBAT 2025 workbooks (or station name match) */
  numbatNames: string[];
  name: string;
}

/**
 * Curated mapping between GB National Rail CRS/TIPLOCs and TfL Live Crowding
 * NaPTAN IDs (which cover London Underground & major Elizabeth line / National
 * Rail interchange hubs) plus TfL NUMBAT 2025 station names.
 */
export const TFL_STATION_MAPPINGS: TflStationMapping[] = [
  {
    crs: "LST",
    tiplocs: ["LIVST", "LIVSTLL"],
    tflLiveNaptan: "940GZZLULVT",
    numbatNames: ["Liverpool Street", "Liverpool Street LU", "Liverpool Street EL"],
    name: "London Liverpool Street",
  },
  {
    crs: "PAD",
    tiplocs: ["PADTON", "PADTLL"],
    tflLiveNaptan: "940GZZLUPAC",
    numbatNames: ["Paddington", "Paddington LU", "Paddington EL", "Paddington (H&C)", "Paddington (Dist)"],
    name: "London Paddington",
  },
  {
    crs: "ZFD",
    tiplocs: ["FRNDNLT", "FRNDXR", "FNTLSR"],
    tflLiveNaptan: "940GZZLUFCN",
    numbatNames: ["Farringdon", "Farringdon LU", "Farringdon EL"],
    name: "Farringdon",
  },
  {
    crs: "ZLW",
    tiplocs: ["WCHAPXR"],
    tflLiveNaptan: "940GZZLUWPL",
    numbatNames: ["Whitechapel", "Whitechapel LU", "Whitechapel EL"],
    name: "Whitechapel",
  },
  {
    crs: "BDS",
    tiplocs: ["BONDST"],
    tflLiveNaptan: "940GZZLUBND",
    numbatNames: ["Bond Street", "Bond Street LU", "Bond Street EL"],
    name: "Bond Street",
  },
  {
    crs: "TCR",
    tiplocs: ["TCTRD", "TCTR"],
    tflLiveNaptan: "940GZZLUTCR",
    numbatNames: ["Tottenham Court Road", "Tottenham Court Road LU", "Tottenham Court Road EL"],
    name: "Tottenham Court Road",
  },
  {
    crs: "SRA",
    tiplocs: ["STFD", "STFODLL"],
    tflLiveNaptan: "940GZZLUSTD",
    numbatNames: ["Stratford", "Stratford LU", "Stratford EL"],
    name: "Stratford",
  },
  {
    crs: "EAL",
    tiplocs: ["EALINGB"],
    tflLiveNaptan: "940GZZLUEBY",
    numbatNames: ["Ealing Broadway", "Ealing Broadway LU", "Ealing Broadway EL"],
    name: "Ealing Broadway",
  },
  {
    crs: "STL",
    tiplocs: ["STHALL"],
    tflLiveNaptan: null,
    numbatNames: ["Southall", "Southall EL"],
    name: "Southall",
  },
  {
    crs: "WEA",
    tiplocs: ["WEALING"],
    tflLiveNaptan: null,
    numbatNames: ["West Ealing", "West Ealing EL"],
    name: "West Ealing",
  },
  {
    crs: "HAN",
    tiplocs: ["HANWELL"],
    tflLiveNaptan: null,
    numbatNames: ["Hanwell", "Hanwell EL"],
    name: "Hanwell",
  },
  {
    crs: "AML",
    tiplocs: ["ACTONML"],
    tflLiveNaptan: null,
    numbatNames: ["Acton Main Line", "Acton Main Line EL"],
    name: "Acton Main Line",
  },
  {
    crs: "HAY",
    tiplocs: ["HAYESAH"],
    tflLiveNaptan: null,
    numbatNames: ["Hayes & Harlington", "Hayes and Harlington"],
    name: "Hayes & Harlington",
  },
  {
    crs: "WDT",
    tiplocs: ["WDRYTN"],
    tflLiveNaptan: null,
    numbatNames: ["West Drayton"],
    name: "West Drayton",
  },
  {
    crs: "ABW",
    tiplocs: ["ABWDXR", "ABWD"],
    tflLiveNaptan: null,
    numbatNames: ["Abbey Wood", "Abbey Wood EL"],
    name: "Abbey Wood",
  },
  {
    crs: "WOO",
    tiplocs: ["WOLWXR"],
    tflLiveNaptan: null,
    numbatNames: ["Woolwich", "Woolwich EL"],
    name: "Woolwich",
  },
  {
    crs: "CUS",
    tiplocs: ["CUSTMHS"],
    tflLiveNaptan: null,
    numbatNames: ["Custom House", "Custom House EL"],
    name: "Custom House",
  },
  {
    crs: "CWX",
    tiplocs: ["CANWHRF"],
    tflLiveNaptan: "940GZZLUCYF",
    numbatNames: ["Canary Wharf", "Canary Wharf LU", "Canary Wharf EL"],
    name: "Canary Wharf",
  },
  {
    crs: "ILF",
    tiplocs: ["ILFORD"],
    tflLiveNaptan: null,
    numbatNames: ["Ilford"],
    name: "Ilford",
  },
  {
    crs: "RMF",
    tiplocs: ["ROMFORD"],
    tflLiveNaptan: null,
    numbatNames: ["Romford"],
    name: "Romford",
  },
  {
    crs: "SNF",
    tiplocs: ["SHENFLD"],
    tflLiveNaptan: null,
    numbatNames: ["Shenfield"],
    name: "Shenfield",
  },
  {
    crs: "HXX",
    tiplocs: ["HTRWAPT"],
    tflLiveNaptan: "940GZZLUHRC",
    numbatNames: ["Heathrow Terminals 2 & 3", "Heathrow Terminals 123", "Heathrow T2 & 3"],
    name: "Heathrow Terminals 2 & 3",
  },
  {
    crs: "HAF",
    tiplocs: ["HTRWTM4"],
    tflLiveNaptan: "940GZZLUHR4",
    numbatNames: ["Heathrow Terminal 4"],
    name: "Heathrow Terminal 4",
  },
  {
    crs: "HWV",
    tiplocs: ["HTRWTM5"],
    tflLiveNaptan: "940GZZLUHR5",
    numbatNames: ["Heathrow Terminal 5"],
    name: "Heathrow Terminal 5",
  },
  {
    crs: "WAT",
    tiplocs: ["WATRLOO", "WATRLMN", "WATRLOW"],
    tflLiveNaptan: "940GZZLUWLO",
    numbatNames: ["Waterloo", "Waterloo LU"],
    name: "London Waterloo",
  },
  {
    crs: "EUS",
    tiplocs: ["EUSTON"],
    tflLiveNaptan: "940GZZLUEUS",
    numbatNames: ["Euston", "Euston LU"],
    name: "London Euston",
  },
  {
    crs: "KGX",
    tiplocs: ["KNGX"],
    tflLiveNaptan: "940GZZLUKSX",
    numbatNames: ["King's Cross St. Pancras", "Kings Cross St Pancras"],
    name: "London King's Cross",
  },
  {
    crs: "STP",
    tiplocs: ["STPX", "STPADOM", "STPANCI", "STPXBOX"],
    tflLiveNaptan: "940GZZLUKSX",
    numbatNames: ["King's Cross St. Pancras", "Kings Cross St Pancras"],
    name: "London St Pancras International",
  },
  {
    crs: "VIC",
    tiplocs: ["VICTRIA", "VICTRIC", "VICTRIE"],
    tflLiveNaptan: "940GZZLUVIC",
    numbatNames: ["Victoria", "Victoria LU"],
    name: "London Victoria",
  },
  {
    crs: "LBG",
    tiplocs: ["LNDNBDG", "LNDNBDC", "LNDNBDE"],
    tflLiveNaptan: "940GZZLULNB",
    numbatNames: ["London Bridge", "London Bridge LU"],
    name: "London Bridge",
  },
  {
    crs: "CHX",
    tiplocs: ["CHRX"],
    tflLiveNaptan: "940GZZLUCHX",
    numbatNames: ["Charing Cross", "Charing Cross LU"],
    name: "London Charing Cross",
  },
  {
    crs: "CST",
    tiplocs: ["CANONST"],
    tflLiveNaptan: "940GZZLUCST",
    numbatNames: ["Cannon Street", "Cannon Street LU"],
    name: "London Cannon Street",
  },
  {
    crs: "BFR",
    tiplocs: ["BLFR"],
    tflLiveNaptan: "940GZZLUBKF",
    numbatNames: ["Blackfriars", "Blackfriars LU"],
    name: "London Blackfriars",
  },
  {
    crs: "MYB",
    tiplocs: ["MARYLBN"],
    tflLiveNaptan: "940GZZLUMYB",
    numbatNames: ["Marylebone", "Marylebone LU"],
    name: "London Marylebone",
  },
  {
    crs: "MOG",
    tiplocs: ["MOORGTE"],
    tflLiveNaptan: "940GZZLUMGT",
    numbatNames: ["Moorgate", "Moorgate LU"],
    name: "Moorgate",
  },
  {
    crs: "FST",
    tiplocs: ["FENCHRS"],
    tflLiveNaptan: "940GZZLUTWH",
    numbatNames: ["Tower Hill"],
    name: "London Fenchurch Street",
  },
  {
    crs: "VXH",
    tiplocs: ["VAUXHLM", "VAUXHLW"],
    tflLiveNaptan: "940GZZLUVXL",
    numbatNames: ["Vauxhall", "Vauxhall LU"],
    name: "Vauxhall",
  },
  {
    crs: "WIM",
    tiplocs: ["WIMBLDN", "WDON"],
    tflLiveNaptan: "940GZZLUWIM",
    numbatNames: ["Wimbledon", "Wimbledon LU"],
    name: "Wimbledon",
  },
  {
    crs: "RMD",
    tiplocs: ["RICHMND", "RICHNLL"],
    tflLiveNaptan: "940GZZLURMD",
    numbatNames: ["Richmond", "Richmond LU"],
    name: "Richmond",
  },
  {
    crs: "HHY",
    tiplocs: ["HGHI", "HIGHBYA", "HIGHBYE"],
    tflLiveNaptan: "940GZZLUHAI",
    numbatNames: ["Highbury & Islington", "Highbury and Islington"],
    name: "Highbury & Islington",
  },
  {
    crs: "FPK",
    tiplocs: ["FINSBPK"],
    tflLiveNaptan: "940GZZLUFPK",
    numbatNames: ["Finsbury Park", "Finsbury Park LU"],
    name: "Finsbury Park",
  },
  {
    crs: "BHM",
    tiplocs: ["BHAMNWS"],
    tflLiveNaptan: null,
    numbatNames: [],
    name: "Birmingham New Street",
  },
];

const BY_TIPLOC = new Map<string, TflStationMapping>();
const BY_CRS = new Map<string, TflStationMapping>();

for (const m of TFL_STATION_MAPPINGS) {
  BY_CRS.set(m.crs.toUpperCase(), m);
  for (const t of m.tiplocs) {
    BY_TIPLOC.set(t.toUpperCase(), m);
  }
}

export function resolveTflMapping(codeOrTiploc: string): TflStationMapping | null {
  const clean = codeOrTiploc.trim().toUpperCase();
  return BY_TIPLOC.get(clean) ?? BY_CRS.get(clean) ?? null;
}

export function getLiveTflMappings(): TflStationMapping[] {
  return TFL_STATION_MAPPINGS.filter((m) => Boolean(m.tflLiveNaptan));
}
