export const DEFAULT_ADSENSE_CLIENT = "ca-pub-6251319436489063";

export type AdPlacement = "top" | "mid" | "bottom";

/**
 * Returns the configured Google AdSense publisher client ID (`ca-pub-...`),
 * falling back to the shared publisher ID, or null if invalid.
 */
export function getAdSenseClient(): string | null {
  const raw =
    process.env.NEXT_PUBLIC_ADSENSE_CLIENT?.trim() || DEFAULT_ADSENSE_CLIENT;
  return /^ca-pub-\d{10,20}$/.test(raw) ? raw : null;
}
