import { permanentRedirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function StationsRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string; q?: string }>;
}) {
  const { window, q } = await searchParams;
  const sp = new URLSearchParams({ tab: "stations" });
  if (window) sp.set("window", window);
  if (q?.trim()) sp.set("q", q.trim());
  permanentRedirect(`/reliability?${sp.toString()}`);
}
