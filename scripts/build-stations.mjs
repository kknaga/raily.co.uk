import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * Curated fallback & major GB TIPLOC -> station/CRS mappings so build works offline
 * and guarantees key termini/junction TIPLOCs resolve cleanly.
 */
const CURATED_TIPLOCS = {
  ABERDN: { name: "Aberdeen", crs: "ABD" },
  ACHILCK: { name: "Achnashellach", crs: "ACH" },
  ACTONML: { name: "Acton Main Line", crs: "AML" },
  ALDRSHO: { name: "Aldershot", crs: "AHT" },
  ALNMTH: { name: "Alnmouth", crs: "ALM" },
  ALTRCHM: { name: "Altrincham", crs: "ALT" },
  ASHFDKY: { name: "Ashford International", crs: "AFK" },
  ASHFDSY: { name: "Ashford (Surrey)", crs: "AFS" },
  AYLESBY: { name: "Aylesbury", crs: "AYS" },
  AYR: { name: "Ayr", crs: "AYR" },
  BANBURY: { name: "Banbury", crs: "BAN" },
  BANGOR: { name: "Bangor (Gwynedd)", crs: "BNG" },
  BARKING: { name: "Barking", crs: "BKG" },
  BARNETB: { name: "Barnetby", crs: "BTB" },
  BARNSTPL: { name: "Barnstaple", crs: "BNP" },
  BARRWHN: { name: "Barrow-in-Furness", crs: "BIF" },
  BASING: { name: "Basingstoke", crs: "BSK" },
  BATHSPA: { name: "Bath Spa", crs: "BTH" },
  BEDFORD: { name: "Bedford", crs: "BDM" },
  BERWICK: { name: "Berwick-upon-Tweed", crs: "BWK" },
  BEVERLY: { name: "Beverley", crs: "BEV" },
  BEXHILL: { name: "Bexhill", crs: "BEX" },
  BHMNEW: { name: "Birmingham New Street", crs: "BHM" },
  BHMMOOR: { name: "Birmingham Moor Street", crs: "BMO" },
  BHMSNOW: { name: "Birmingham Snow Hill", crs: "BSW" },
  BICESTN: { name: "Bicester North", crs: "BCS" },
  BICESTV: { name: "Bicester Village", crs: "BIT" },
  BIRKNHC: { name: "Birkenhead Central", crs: "BKC" },
  BISHOPS: { name: "Bishops Stortford", crs: "BIS" },
  BLCKBLN: { name: "Blackburn", crs: "BBN" },
  BLCKPLN: { name: "Blackpool North", crs: "BPN" },
  BLETCHY: { name: "Bletchley", crs: "BLY" },
  BODMINP: { name: "Bodmin Parkway", crs: "BOD" },
  BOGNORR: { name: "Bognor Regis", crs: "BOG" },
  BOLTON: { name: "Bolton", crs: "BON" },
  BOSTON: { name: "Boston", crs: "BSN" },
  BOURNEM: { name: "Bournemouth", crs: "BMH" },
  BRADFDJ: { name: "Bradford Interchange", crs: "BDI" },
  BRADFDF: { name: "Bradford Forster Square", crs: "BDQ" },
  BRAINT: { name: "Braintree", crs: "BTR" },
  BRGHTN: { name: "Brighton", crs: "BTN" },
  BRIDGND: { name: "Bridgend", crs: "BGN" },
  BRIDGWT: { name: "Bridgwater", crs: "BWT" },
  BRKNHED: { name: "Birkenhead Hamilton Square", crs: "BKQ" },
  BROCKNH: { name: "Brockenhurst", crs: "BCU" },
  BROMLEY: { name: "Bromley South", crs: "BMS" },
  BROXBRN: { name: "Broxbourne", crs: "BXB" },
  BRSTPKW: { name: "Bristol Parkway", crs: "BPW" },
  BRSTTM: { name: "Bristol Temple Meads", crs: "BRI" },
  BURNLYC: { name: "Burnley Central", crs: "BNC" },
  BURTON: { name: "Burton-on-Trent", crs: "BUT" },
  BURYST: { name: "Bury St Edmunds", crs: "BSE" },
  BUXTON: { name: "Buxton", crs: "BUX" },
  CAMBDGE: { name: "Cambridge", crs: "CBG" },
  CAMBDGN: { name: "Cambridge North", crs: "CMB" },
  CANNST: { name: "London Cannon Street", crs: "CST" },
  CANTRBE: { name: "Canterbury East", crs: "CBE" },
  CANTRBW: { name: "Canterbury West", crs: "CBW" },
  CARLISL: { name: "Carlisle", crs: "CAR" },
  CARMRTH: { name: "Carmarthen", crs: "CMN" },
  CHATHAM: { name: "Chatham", crs: "CTM" },
  CHELMDF: { name: "Chelmsford", crs: "CHM" },
  CHLMSFD: { name: "Chelmsford", crs: "CHM" },
  CHLTNHM: { name: "Cheltenham Spa", crs: "CNM" },
  CHESTER: { name: "Chester", crs: "CTR" },
  CHSTFLD: { name: "Chesterfield", crs: "CHD" },
  CHICHST: { name: "Chichester", crs: "CCH" },
  CHIPNHM: { name: "Chippenham", crs: "CPM" },
  CHRX: { name: "London Charing Cross", crs: "CHX" },
  CLACTON: { name: "Clacton-on-Sea", crs: "CLT" },
  CLPHMJC: { name: "Clapham Junction", crs: "CLJ" },
  CLPHMJN: { name: "Clapham Junction", crs: "CLJ" },
  COLCHST: { name: "Colchester", crs: "COL" },
  CORBY: { name: "Corby", crs: "COR" },
  COVNTY: { name: "Coventry", crs: "COV" },
  CRAWLEY: { name: "Crawley", crs: "CRW" },
  CRDFCEN: { name: "Cardiff Central", crs: "CDF" },
  CRDFQNS: { name: "Cardiff Queen Street", crs: "CDQ" },
  CREWE: { name: "Crewe", crs: "CRE" },
  DARLNGT: { name: "Darlington", crs: "DAR" },
  DARTFD: { name: "Dartford", crs: "DFD" },
  DERBY: { name: "Derby", crs: "DBY" },
  DRBY: { name: "Derby", crs: "DBY" },
  DIDCOTP: { name: "Didcot Parkway", crs: "DID" },
  DONC: { name: "Doncaster", crs: "DON" },
  DONCASTR: { name: "Doncaster", crs: "DON" },
  DORCHTS: { name: "Dorchester South", crs: "DCH" },
  DORKING: { name: "Dorking", crs: "DKG" },
  DOVERP: { name: "Dover Priory", crs: "DVP" },
  DRHM: { name: "Durham", crs: "DHM" },
  DUMFRIS: { name: "Dumfries", crs: "DMF" },
  DUNBAR: { name: "Dunbar", crs: "DUN" },
  DUNDEE: { name: "Dundee", crs: "DEE" },
  EALNGBD: { name: "Ealing Broadway", crs: "EAL" },
  EASTBRN: { name: "Eastbourne", crs: "EBN" },
  ECRD: { name: "East Croydon", crs: "ECR" },
  EDINBUR: { name: "Edinburgh Waverley", crs: "EDB" },
  ELGIN: { name: "Elgin", crs: "ELG" },
  ELY: { name: "Ely", crs: "ELY" },
  EPSOM: { name: "Epsom", crs: "EPS" },
  EUSTON: { name: "London Euston", crs: "EUS" },
  EXETRC: { name: "Exeter Central", crs: "EXC" },
  EXETRSD: { name: "Exeter St Davids", crs: "EXD" },
  FALMTHD: { name: "Falmouth Docks", crs: "FAL" },
  FARNBRM: { name: "Farnborough (Main)", crs: "FNB" },
  FARRING: { name: "Farringdon", crs: "ZFD" },
  FAVRSHM: { name: "Faversham", crs: "FAV" },
  FENCHRS: { name: "London Fenchurch Street", crs: "FST" },
  FOLKSTC: { name: "Folkestone Central", crs: "FKC" },
  FRTWLLM: { name: "Fort William", crs: "FTW" },
  GATWICK: { name: "Gatwick Airport", crs: "GTW" },
  GTWK: { name: "Gatwick Airport", crs: "GTW" },
  GILLGHM: { name: "Gillingham (Kent)", crs: "GLM" },
  GLGC: { name: "Glasgow Central", crs: "GLC" },
  GLGQ: { name: "Glasgow Queen Street", crs: "GLQ" },
  GLOUCTR: { name: "Gloucester", crs: "GCR" },
  GRANTHM: { name: "Grantham", crs: "GRA" },
  GRAVSND: { name: "Gravesend", crs: "GRV" },
  GRIMSBY: { name: "Grimsby Town", crs: "GMB" },
  GLDFRD: { name: "Guildford", crs: "GLD" },
  GUILDFD: { name: "Guildford", crs: "GLD" },
  HALIFAX: { name: "Halifax", crs: "HFX" },
  HARROGT: { name: "Harrogate", crs: "HGT" },
  HARWICH: { name: "Harwich International", crs: "HPQ" },
  HASTING: { name: "Hastings", crs: "HGS" },
  HAVANT: { name: "Havant", crs: "HAV" },
  HAYMRKT: { name: "Haymarket", crs: "HYM" },
  HAYWDSH: { name: "Haywards Heath", crs: "HHE" },
  HEATHR4: { name: "Heathrow Terminal 4", crs: "HAF" },
  HEATHR5: { name: "Heathrow Terminal 5", crs: "HWV" },
  HTRWAP: { name: "Heathrow Terminals 2 & 3", crs: "HXX" },
  HRFRD: { name: "Hereford", crs: "HFD" },
  HIGHWYM: { name: "High Wycombe", crs: "HWY" },
  HITCHIN: { name: "Hitchin", crs: "HIT" },
  HOLYHD: { name: "Holyhead", crs: "HHD" },
  HORSHAM: { name: "Horsham", crs: "HRH" },
  HUDRSFD: { name: "Huddersfield", crs: "HUD" },
  HULL: { name: "Hull", crs: "HUL" },
  HUNTGDN: { name: "Huntingdon", crs: "HUN" },
  ILFORD: { name: "Ilford", crs: "IFD" },
  INVRNSS: { name: "Inverness", crs: "INV" },
  IPSWICH: { name: "Ipswich", crs: "IPS" },
  KILMRNK: { name: "Kilmarnock", crs: "KMK" },
  KINGSLN: { name: "Kings Lynn", crs: "KLN" },
  KINGSTN: { name: "Kingston", crs: "KNG" },
  KNGX: { name: "London King's Cross", crs: "KGX" },
  KIRKCLD: { name: "Kirkcaldy", crs: "KDY" },
  KYLELCH: { name: "Kyle of Lochalsh", crs: "KYL" },
  LANCASTR: { name: "Lancaster", crs: "LAN" },
  LEAMSP: { name: "Leamington Spa", crs: "LMS" },
  LDS: { name: "Leeds", crs: "LDS" },
  LEEDS: { name: "Leeds", crs: "LDS" },
  LEICSTR: { name: "Leicester", crs: "LEI" },
  LEWES: { name: "Lewes", crs: "LWS" },
  LEWISHM: { name: "Lewisham", crs: "LEW" },
  LICHFDT: { name: "Lichfield Trent Valley", crs: "LTV" },
  LINCOLN: { name: "Lincoln", crs: "LCN" },
  LIVRLIM: { name: "Liverpool Lime Street", crs: "LIV" },
  LIVRCEN: { name: "Liverpool Central", crs: "LVC" },
  LIVST: { name: "London Liverpool Street", crs: "LST" },
  LLANDUD: { name: "Llandudno", crs: "LLD" },
  LLANDJN: { name: "Llandudno Junction", crs: "LLJ" },
  LLANELL: { name: "Llanelli", crs: "LLE" },
  LNDBRDG: { name: "London Bridge", crs: "LBG" },
  LONDBDG: { name: "London Bridge", crs: "LBG" },
  LONDNBG: { name: "London Bridge", crs: "LBG" },
  LOUGHB: { name: "Loughborough", crs: "LBO" },
  LOWSTFT: { name: "Lowestoft", crs: "LWT" },
  LUTON: { name: "Luton", crs: "LUT" },
  LUTONAP: { name: "Luton Airport Parkway", crs: "LTN" },
  MACCLSF: { name: "Macclesfield", crs: "MAC" },
  MAIDSTE: { name: "Maidstone East", crs: "MDE" },
  MALLAIG: { name: "Mallaig", crs: "MLG" },
  MANAIRP: { name: "Manchester Airport", crs: "MIA" },
  MANOXFD: { name: "Manchester Oxford Road", crs: "MCO" },
  MANPIC: { name: "Manchester Piccadilly", crs: "MAN" },
  MANVIC: { name: "Manchester Victoria", crs: "MCV" },
  MARGATE: { name: "Margate", crs: "MAR" },
  MARYLBN: { name: "London Marylebone", crs: "MYB" },
  MIDLSBR: { name: "Middlesbrough", crs: "MBR" },
  MILTONK: { name: "Milton Keynes Central", crs: "MKC" },
  MORGATE: { name: "Moorgate", crs: "MOG" },
  MOTHERW: { name: "Motherwell", crs: "MTH" },
  NEATH: { name: "Neath", crs: "NTH" },
  NEWARKN: { name: "Newark Northgate", crs: "NNG" },
  NEWBRY: { name: "Newbury", crs: "NBY" },
  NEWCAST: { name: "Newcastle", crs: "NCL" },
  NWCSTLE: { name: "Newcastle", crs: "NCL" },
  NEWPORT: { name: "Newport (South Wales)", crs: "NWP" },
  NEWQUAY: { name: "Newquay", crs: "NQY" },
  NEWTNAB: { name: "Newton Abbot", crs: "NTA" },
  NORTHTN: { name: "Northampton", crs: "NMP" },
  NRWCH: { name: "Norwich", crs: "NRW" },
  NOTTM: { name: "Nottingham", crs: "NOT" },
  NUNEATN: { name: "Nuneaton", crs: "NUN" },
  OBAN: { name: "Oban", crs: "OBN" },
  ORPNGTN: { name: "Orpington", crs: "ORP" },
  OXFD: { name: "Oxford", crs: "OXF" },
  OXENHOL: { name: "Oxenholme Lake District", crs: "OXN" },
  PADTON: { name: "London Paddington", crs: "PAD" },
  PAIGNTN: { name: "Paignton", crs: "PGN" },
  PAISLYG: { name: "Paisley Gilmour Street", crs: "PYG" },
  PENRITH: { name: "Penrith North Lakes", crs: "PNR" },
  PENZNCE: { name: "Penzance", crs: "PNZ" },
  PERTH: { name: "Perth", crs: "PTH" },
  PETERBO: { name: "Peterborough", crs: "PBO" },
  PLYMTH: { name: "Plymouth", crs: "PLY" },
  POOLE: { name: "Poole", crs: "POO" },
  PORTSMH: { name: "Portsmouth Harbour", crs: "PMH" },
  PRESTON: { name: "Preston", crs: "PRE" },
  PWLLHLI: { name: "Pwllheli", crs: "PWL" },
  RAMSGTE: { name: "Ramsgate", crs: "RAM" },
  RDNGSTN: { name: "Reading", crs: "RDG" },
  REDHILL: { name: "Redhill", crs: "RDH" },
  RETFORD: { name: "Retford", crs: "RET" },
  RHYL: { name: "Rhyl", crs: "RHL" },
  RICHMND: { name: "Richmond", crs: "RMD" },
  ROCHSTR: { name: "Rochester", crs: "RTR" },
  ROMFORD: { name: "Romford", crs: "RMF" },
  RUGBY: { name: "Rugby", crs: "RUG" },
  RUNCORN: { name: "Runcorn", crs: "RUN" },
  SALISBY: { name: "Salisbury", crs: "SAL" },
  SCARBRO: { name: "Scarborough", crs: "SCA" },
  SCUNTHP: { name: "Scunthorpe", crs: "SCU" },
  SEVENOK: { name: "Sevenoaks", crs: "SEV" },
  SVNOAKS: { name: "Sevenoaks", crs: "SEV" },
  SHFFLD: { name: "Sheffield", crs: "SHF" },
  SHENFLD: { name: "Shenfield", crs: "SNF" },
  SHREWSB: { name: "Shrewsbury", crs: "SHR" },
  SKIPTON: { name: "Skipton", crs: "SKI" },
  SLOUGH: { name: "Slough", crs: "SLO" },
  SOTON: { name: "Southampton Central", crs: "SOU" },
  SOTONAP: { name: "Southampton Airport Parkway", crs: "SOA" },
  SOUTHND: { name: "Southend Central", crs: "SOC" },
  STALBNS: { name: "St Albans City", crs: "SAC" },
  STANSTD: { name: "Stansted Airport", crs: "SSD" },
  STERTH: { name: "St Erth", crs: "SER" },
  STEVNGE: { name: "Stevenage", crs: "SVG" },
  STFD: { name: "Stratford", crs: "SRA" },
  STRATFD: { name: "Stratford", crs: "SRA" },
  STIRLNG: { name: "Stirling", crs: "STG" },
  STIVES: { name: "St Ives", crs: "SIV" },
  STCKPRT: { name: "Stockport", crs: "SPT" },
  STOKOT: { name: "Stoke-on-Trent", crs: "SOT" },
  STPANCR: { name: "London St Pancras International", crs: "STP" },
  STPX: { name: "London St Pancras International", crs: "STP" },
  STPXBOX: { name: "London St Pancras International", crs: "STP" },
  SUNDERL: { name: "Sunderland", crs: "SUN" },
  SURBITN: { name: "Surbiton", crs: "SUR" },
  SWANSEA: { name: "Swansea", crs: "SWA" },
  SWINDON: { name: "Swindon", crs: "SWI" },
  TAMWRTH: { name: "Tamworth", crs: "TAM" },
  TAUNTON: { name: "Taunton", crs: "TAU" },
  TELFORD: { name: "Telford Central", crs: "TFC" },
  THRSK: { name: "Thirsk", crs: "THI" },
  THREEBG: { name: "Three Bridges", crs: "TBD" },
  THURSO: { name: "Thurso", crs: "THS" },
  TIVRTON: { name: "Tiverton Parkway", crs: "TVP" },
  TONBRDG: { name: "Tonbridge", crs: "TON" },
  TORQUAY: { name: "Torquay", crs: "TQY" },
  TOTNES: { name: "Totnes", crs: "TOT" },
  TRURO: { name: "Truro", crs: "TRU" },
  TUNBRDG: { name: "Tunbridge Wells", crs: "TBW" },
  TWCKNHM: { name: "Twickenham", crs: "TWI" },
  UXBRDG: { name: "Uxbridge", crs: null },
  VICTRIA: { name: "London Victoria", crs: "VIC" },
  VICTRIC: { name: "London Victoria", crs: "VIC" },
  VICTRIE: { name: "London Victoria", crs: "VIC" },
  WAKEWST: { name: "Wakefield Westgate", crs: "WKF" },
  WARRBGQ: { name: "Warrington Bank Quay", crs: "WBQ" },
  WATFDJN: { name: "Watford Junction", crs: "WFJ" },
  WATRLMN: { name: "London Waterloo", crs: "WAT" },
  WATRLOO: { name: "London Waterloo", crs: "WAT" },
  WEYMTH: { name: "Weymouth", crs: "WEY" },
  WICK: { name: "Wick", crs: "WCK" },
  WIGANW: { name: "Wigan North Western", crs: "WGN" },
  WIMBLED: { name: "Wimbledon", crs: "WIM" },
  WINCHSR: { name: "Winchester", crs: "WIN" },
  WOKING: { name: "Woking", crs: "WOK" },
  WOLVHM: { name: "Wolverhampton", crs: "WVH" },
  WORCSTS: { name: "Worcester Shrub Hill", crs: "WOS" },
  WORCHFD: { name: "Worcester Foregate Street", crs: "WOF" },
  WORTHNG: { name: "Worthing", crs: "WRH" },
  WREXHAM: { name: "Wrexham General", crs: "WRX" },
  YORK: { name: "York", crs: "YRK" },
};

async function tryFetchJson(url) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function main() {
  const stations = { ...CURATED_TIPLOCS };

  // 1. Try fasteroute/national-rail-stations (contains TIPLOC + CRS + stationName)
  const fasteroute = await tryFetchJson(
    "https://raw.githubusercontent.com/fasteroute/national-rail-stations/master/stations.json",
  );
  if (Array.isArray(fasteroute)) {
    for (const row of fasteroute) {
      const tiploc =
        typeof row?.tiploc === "string" ? row.tiploc.trim().toUpperCase() : "";
      const name =
        typeof row?.stationName === "string"
          ? row.stationName.trim()
          : typeof row?.name === "string"
            ? row.name.trim()
            : "";
      const crs =
        typeof row?.crsCode === "string"
          ? row.crsCode.trim().toUpperCase()
          : typeof row?.crs === "string"
            ? row.crs.trim().toUpperCase()
            : null;
      if (tiploc && name && !stations[tiploc]) {
        stations[tiploc] = { name, crs: crs || null };
      }
    }
  }

  // 2. Try OpenTrainTimes / CORPUS or community TIPLOC JSON extracts if available
  const corpus = await tryFetchJson(
    "https://raw.githubusercontent.com/openraildata/corpus-data/main/corpus.json",
  );
  if (corpus && typeof corpus === "object") {
    const list = Array.isArray(corpus)
      ? corpus
      : Array.isArray(corpus.TIPLOCDATA)
        ? corpus.TIPLOCDATA
        : [];
    for (const entry of list) {
      const tiploc =
        typeof entry?.TIPLOC === "string"
          ? entry.TIPLOC.trim().toUpperCase()
          : "";
      const name =
        typeof entry?.NLCDESC === "string" ? entry.NLCDESC.trim() : "";
      const crs =
        typeof entry?.["3ALPHA"] === "string" && entry["3ALPHA"].trim()
          ? entry["3ALPHA"].trim().toUpperCase()
          : null;
      if (tiploc && name && crs && !stations[tiploc]) {
        stations[tiploc] = { name, crs };
      }
    }
  }

  // Sort deterministically for clean diffs
  const sorted = {};
  for (const key of Object.keys(stations).sort()) {
    sorted[key] = stations[key];
  }

  const outPath = resolve(process.cwd(), "src/data/stations.json");
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(sorted, null, 2) + "\n", "utf8");
  console.log(
    `[build-stations] Wrote ${Object.keys(sorted).length} TIPLOC station mappings to ${outPath}`,
  );
}

main().catch((err) => {
  console.error("[build-stations] Failed:", err);
  process.exit(1);
});
