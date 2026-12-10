import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function PunctualityRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window } = await searchParams;
  const sp = new URLSearchParams({ tab: "operators" });
  if (window) sp.set("window", window);
  redirect(`/reliability?${sp.toString()}`);
}
