import { notFound } from "next/navigation";
import { CorridorShell } from "@/components/CorridorShell";
import {
  buildCorridorSlug,
  resolveCorridorFromSlug,
} from "@/lib/queries/crowding";

export default async function CorridorLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>;
  children: React.ReactNode;
}) {
  const { slug } = await params;
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) notFound();

  const fromCode = resolved.from.crs ?? resolved.from.tiploc;
  const toCode = resolved.to.crs ?? resolved.to.tiploc;
  const corridorSlug = buildCorridorSlug(resolved.from.name, resolved.to.name);
  const reverseSlug = buildCorridorSlug(resolved.to.name, resolved.from.name);

  return (
    <CorridorShell
      fromCode={fromCode}
      fromName={resolved.from.name}
      toCode={toCode}
      toName={resolved.to.name}
      corridorSlug={corridorSlug}
      reverseSlug={reverseSlug}
    >
      {children}
    </CorridorShell>
  );
}
