import { cookies } from "next/headers";
import { CITY_COOKIE_NAME, parseSiteCityId } from "./city-catalog";

export async function getServerSiteCityId(): Promise<string> {
  const cookieStore = await cookies();
  return parseSiteCityId(cookieStore.get(CITY_COOKIE_NAME)?.value);
}
