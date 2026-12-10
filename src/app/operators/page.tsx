import { permanentRedirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function OperatorsRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window } = await searchParams;
  const sp = new URLSearchParams({ tab: "operators" });
  if (window) sp.set("window", window);
  permanentRedirect(`/reliability?${sp.toString()}`);
}
