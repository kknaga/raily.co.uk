import { replaceHistoryStatePreservingCustom } from "./corridor-view-state";

export type UrlParamUpdates = Record<string, string | null | undefined>;

/**
 * Computes a relative path+search+hash URL by applying param updates to `currentHref`.
 * Passing `null`, `undefined`, or `""` deletes the parameter.
 */
export function buildUpdatedUrl(
  currentHref: string,
  updates: UrlParamUpdates,
): string {
  const url = new URL(currentHref, "https://raily.co.uk");
  for (const [key, value] of Object.entries(updates)) {
    if (value == null || value === "") {
      url.searchParams.delete(key);
    } else {
      url.searchParams.set(key, value);
    }
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Replaces the current browser URL query parameters in-place without triggering
 * a full navigation, preserving custom history state fields (such as corridor
 * snapshot keys) and letting Next.js keep `useSearchParams()` in sync.
 */
export function replaceUrlParams(updates: UrlParamUpdates): void {
  if (typeof window === "undefined") return;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const next = buildUpdatedUrl(window.location.href, updates);
  if (next === current) return;
  replaceHistoryStatePreservingCustom(undefined, next);
}

/**
 * Builds a path with non-empty query parameters in a deterministic order.
 */
export function buildPathWithParams(
  basePath: string,
  params: Record<string, string | null | undefined>,
): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") {
      sp.set(key, value);
    }
  }
  const qs = sp.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}
