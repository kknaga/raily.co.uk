import { permanentRedirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function CancellationsRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window } = await searchParams;
  const sp = new URLSearchParams({ tab: "routes", sort: "cancellations" });
  if (window) sp.set("window", window);
  permanentRedirect(`/reliability?${sp.toString()}`);
}
