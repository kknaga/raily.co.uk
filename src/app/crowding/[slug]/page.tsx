import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import { CorridorCrowdingExplorer } from "@/components/CorridorCrowdingExplorer";
import { PinButton } from "@/components/PinButton";
import { RecordVisit } from "@/components/RecordVisit";
import {
  buildCorridorSlug,
  getCorridorCrowdingHistory,
  getCorridorLiveCrowding,
  getStationCrowdingDetail,
  resolveCorridorFromSlug,
} from "@/lib/queries/crowding";
import { buildSocialMetadata, serializeJsonLd, absoluteUrl } from "@/lib/seo";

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
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ date?: string; at?: string }>;
}) {
  const [{ slug }, { date, at }] = await Promise.all([params, searchParams]);
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) notFound();

  const fromCode = resolved.from.crs ?? resolved.from.tiploc;
  const toCode = resolved.to.crs ?? resolved.to.tiploc;

  const [live, history, originDetail, destDetail] = await Promise.all([
    getCorridorLiveCrowding({
      fromQuery: fromCode,
      toQuery: toCode,
      date: date ?? null,
      atTime: at ?? null,
      limit: 18,
    }),
    getCorridorCrowdingHistory({
      fromQuery: fromCode,
      toQuery: toCode,
    }),
    getStationCrowdingDetail({ stationQuery: fromCode }),
    getStationCrowdingDetail({ stationQuery: toCode }),
  ]);

  if (!live) notFound();

  const reverseSlug = buildCorridorSlug(live.to.name, live.from.name);
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "raily.co.uk",
        item: absoluteUrl("/"),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Crowding",
        item: absoluteUrl("/crowding"),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: `${live.from.name} to ${live.to.name}`,
        item: absoluteUrl(`/crowding/${live.corridorSlug}`),
      },
    ],
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbLd) }}
      />
      <RecordVisit
        item={{
          kind: "journey",
          fromCode: live.from.code,
          fromName: live.from.name,
          toCode: live.to.code,
          toName: live.to.name,
        }}
      />

      <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          <Link
            href={`/station/${encodeURIComponent(live.from.code)}`}
            className="hover:opacity-75"
          >
            {live.from.name}
          </Link>{" "}
          →{" "}
          <Link
            href={`/station/${encodeURIComponent(live.to.code)}`}
            className="hover:opacity-75"
          >
            {live.to.name}
          </Link>
        </h1>

        <div className="flex shrink-0 items-center gap-1.5">
          <Link
            href={`/crowding/${reverseSlug}`}
            aria-label="Reverse direction"
            title="Reverse direction"
            className="inline-flex h-10 w-10 items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
          >
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
          </Link>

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
        </div>
      </div>

      <CorridorCrowdingExplorer
        initialLive={live}
        initialHistory={history}
        initialOriginDetail={originDetail}
        initialDestDetail={destDetail}
        initialDate={date ?? null}
        initialAtTime={at ?? null}
      />

      <AdSlot id="corridor-crowding-mid" placement="mid" />

      <div className="border-t border-[var(--border-subtle)] pt-5 text-xs">
        <Link
          href={`/journey?from=${encodeURIComponent(live.from.code)}&to=${encodeURIComponent(live.to.code)}`}
          className="text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] hover:underline"
        >
          Timetable &amp; Delay Repay →
        </Link>
      </div>
    </div>
  );
}
