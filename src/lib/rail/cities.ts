import { getTiplocsForStationCode, resolveStationByCode } from "@/lib/rail/stations";
import {
  ALL_UK_CITY_ID,
  CITY_COOKIE_NAME,
  SITE_CITIES,
  getSiteCityById,
  parseSiteCityId,
  type SiteCity,
} from "./city-catalog";

export {
  ALL_UK_CITY_ID,
  CITY_COOKIE_NAME,
  SITE_CITIES,
  getSiteCityById,
  parseSiteCityId,
  type SiteCity,
};

export type CrowdingCity = SiteCity;

export const DEFAULT_CROWDING_CITY_ID = "london";

export const CROWDING_CITIES: readonly CrowdingCity[] = SITE_CITIES;

const cityById = new Map<string, SiteCity>(
  SITE_CITIES.map((city) => [city.id, city]),
);

const tiplocsCache = new Map<string, string[]>();
const crsSetCache = new Map<string, Set<string>>();
const matchTermsCache = new Map<string, string[]>();

export function resolveCrowdingCity(cityId?: string | null): CrowdingCity {
  const normalized = cityId?.trim().toLowerCase();
  if (normalized) {
    const match = cityById.get(normalized);
    if (match) return match;
  }
  return cityById.get(DEFAULT_CROWDING_CITY_ID) ?? SITE_CITIES[0];
}

export function getCityTiplocs(
  city: Pick<SiteCity, "id" | "crsCodes" | "extraTiplocs">,
): string[] {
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

export function getCityCrsSet(city: SiteCity): Set<string> {
  const cached = crsSetCache.get(city.id);
  if (cached) return cached;

  const set = new Set(city.crsCodes.map((c) => c.trim().toUpperCase()));
  crsSetCache.set(city.id, set);
  return set;
}

export function getCityMatchTerms(city: SiteCity): string[] {
  const cached = matchTermsCache.get(city.id);
  if (cached) return cached;

  const terms = new Set<string>();
  const add = (value?: string | null) => {
    const clean = value?.trim().toLowerCase();
    if (clean && clean.length >= 3) terms.add(clean);
  };

  add(city.label);
  for (const st of city.primaryStations) {
    add(st.name);
  }
  for (const crs of city.crsCodes) {
    const resolved = resolveStationByCode(crs);
    if (resolved) add(resolved.name);
  }

  const list = Array.from(terms);
  matchTermsCache.set(city.id, list);
  return list;
}

export function matchesCityRouteOrService(
  city: SiteCity,
  fields: {
    originName?: string;
    destName?: string;
    corridorSlug?: string;
  },
): boolean {
  const origin = fields.originName?.trim().toLowerCase() ?? "";
  const dest = fields.destName?.trim().toLowerCase() ?? "";
  const slug = fields.corridorSlug?.trim().toLowerCase() ?? "";
  const slugParts = slug.split("-to-");
  const slugNorms = slugParts.map((p) => p.replace(/-/g, " ").trim());

  const terms = getCityMatchTerms(city);
  const labelNorm = city.label.trim().toLowerCase();

  for (const term of terms) {
    if (origin && (origin === term || origin.includes(term))) return true;
    if (dest && (dest === term || dest.includes(term))) return true;
    if (term === labelNorm && slugNorms.some((s) => s.includes(term))) return true;
  }

  return false;
}
