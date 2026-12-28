export type AnalyticsParamValue = string | number | boolean | null | undefined;
export type AnalyticsParams = Record<string, AnalyticsParamValue>;

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
  }
}

export function buildAnalyticsPayload(
  event: string,
  params?: AnalyticsParams,
): Record<string, string | number | boolean> {
  const payload: Record<string, string | number | boolean> = { event };
  if (!params) return payload;
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      payload[key] = value;
    }
  }
  return payload;
}

export function trackEvent(event: string, params?: AnalyticsParams): void {
  if (typeof window === "undefined") return;
  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(buildAnalyticsPayload(event, params));
  } catch {
    // Ignore restricted environments or blocked GTM layers
  }
}
