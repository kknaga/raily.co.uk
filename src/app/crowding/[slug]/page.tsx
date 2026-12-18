import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import { CorridorCrowdingExplorer } from "@/components/CorridorCrowdingExplorer";
import { PinButton } from "@/components/PinButton";
import {
  buildCorridorSlug,
  getCorridorCrowdingHistory,
  getCorridorLiveCrowding,
  resolveCorridorFromSlug,
} from "@/lib/queries/crowding";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) return { title: "Corridor Crowding Not Found" };

  const title = `${resolved.from.name} to ${resolved.to.name} Train Crowding`;
  const description = `Live per-carriage crowding, coach fill percentages, and historical busyness by time of day, day of week, and month from ${resolved.from.name} to ${resolved.to.name}.`;
  const canonicalSlug = buildCorridorSlug(resolved.from.name, resolved.to.name);
  const url = `/crowding/${canonicalSlug}`;

  return {
    title,
    description,
    alternates: { canonical: url },
    ...buildSocialMetadata({ title, description, url }),
  };
}

export default async function CorridorCrowdingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) notFound();

  const fromCode = resolved.from.crs ?? resolved.from.tiploc;
  const toCode = resolved.to.crs ?? resolved.to.tiploc;

  const [live, history] = await Promise.all([
    getCorridorLiveCrowding({
      fromQuery: fromCode,
      toQuery: toCode,
      limit: 18,
    }),
    getCorridorCrowdingHistory({
      fromQuery: fromCode,
      toQuery: toCode,
    }),
  ]);

  if (!live) notFound();

  const reverseSlug = buildCorridorSlug(live.to.name, live.from.name);

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <Link href="/crowding" className="hover:text-[var(--text-primary)]">
              Crowding
            </Link>
            <span>/</span>
            <Link
              href={`/station/${encodeURIComponent(live.from.code)}`}
              className="crs-plate hover:border-[var(--rail-blue)]"
            >
              {live.from.crs ?? live.from.tiploc}
            </Link>
            <span>→</span>
            <Link
              href={`/station/${encodeURIComponent(live.to.code)}`}
              className="crs-plate hover:border-[var(--rail-blue)]"
            >
              {live.to.crs ?? live.to.tiploc}
            </Link>
          </div>

          <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
            {live.from.name} → {live.to.name} Crowding
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PinButton
            item={{
              kind: "journey",
              fromCode: live.from.code,
              fromName: live.from.name,
              toCode: live.to.code,
              toName: live.to.name,
              isDefault: true,
            }}
          />

          <Link
            href={`/crowding/${reverseSlug}`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-8"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reverse</span>
          </Link>

          <Link
            href={`/journey?from=${encodeURIComponent(live.from.code)}&to=${encodeURIComponent(live.to.code)}`}
            className="inline-flex min-h-10 items-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--rail-blue)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-8"
          >
            Full day &amp; Delay Repay →
          </Link>
        </div>
      </div>

      <CorridorCrowdingExplorer initialLive={live} initialHistory={history} />

      <AdSlot id="corridor-crowding-mid" placement="mid" />
    </div>
  );
}
