import { permanentRedirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function JourneysRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window } = await searchParams;
  const sp = new URLSearchParams({ tab: "routes", sort: "duration" });
  if (window) sp.set("window", window);
  permanentRedirect(`/reliability?${sp.toString()}`);
}
