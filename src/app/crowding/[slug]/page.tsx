import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import { CorridorLivePicker } from "@/components/CorridorLivePicker";
import { CrowdingLegendPopover } from "@/components/CrowdingLegendPopover";
import { PinButton } from "@/components/PinButton";
import { RecordVisit } from "@/components/RecordVisit";
import { buildCorridorSlug, resolveCorridorFromSlug } from "@/lib/queries/crowding";
import {
  getCorridorLiveOnlyTrips,
  resolveLiveTripsBatch,
} from "@/lib/queries/live-trips";
import {
  filterTripsForCorridor,
  parseTripsCookie,
  TRIPS_COOKIE_NAME,
} from "@/lib/saved-rail";
import { absoluteUrl, buildSocialMetadata, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) return { title: "Corridor Crowding Not Found" };

  const title = `${resolved.from.name} to ${resolved.to.name} Live Train Crowding`;
  const description = `Live per-carriage crowding, real-time train locations, and upcoming departures from ${resolved.from.name} to ${resolved.to.name}.`;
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
  const [{ slug }, { date, at }, cookieStore] = await Promise.all([
    params,
    searchParams,
    cookies(),
  ]);
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) notFound();

  const fromCode = resolved.from.crs ?? resolved.from.tiploc;
  const toCode = resolved.to.crs ?? resolved.to.tiploc;

  const routeSpecs = filterTripsForCorridor(
    parseTripsCookie(cookieStore.get(TRIPS_COOKIE_NAME)?.value),
    fromCode,
    toCode,
  );

  const [liveCorridor, initialPinnedTrips] = await Promise.all([
    getCorridorLiveOnlyTrips({
      fromQuery: fromCode,
      toQuery: toCode,
      date: date ?? null,
      atTime: at ?? null,
      windowMode: "block",
    }),
    routeSpecs.length > 0
      ? resolveLiveTripsBatch(routeSpecs)
      : Promise.resolve([]),
  ]);

  if (!liveCorridor) notFound();

  const corridorSlug = buildCorridorSlug(
    liveCorridor.from.name,
    liveCorridor.to.name,
  );
  const reverseSlug = buildCorridorSlug(
    liveCorridor.to.name,
    liveCorridor.from.name,
  );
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
        name: `${liveCorridor.from.name} to ${liveCorridor.to.name}`,
        item: absoluteUrl(`/crowding/${corridorSlug}`),
      },
    ],
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbLd) }}
      />
      <RecordVisit
        item={{
          kind: "journey",
          fromCode: liveCorridor.from.code,
          fromName: liveCorridor.from.name,
          toCode: liveCorridor.to.code,
          toName: liveCorridor.to.name,
        }}
      />

      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            <Link
              href={`/station/${encodeURIComponent(liveCorridor.from.code)}`}
              className="hover:opacity-75"
            >
              {liveCorridor.from.name}
            </Link>{" "}
            →{" "}
            <Link
              href={`/station/${encodeURIComponent(liveCorridor.to.code)}`}
              className="hover:opacity-75"
            >
              {liveCorridor.to.name}
            </Link>
          </h1>

          <div className="flex shrink-0 items-center gap-1.5">
            <CrowdingLegendPopover />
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
                fromCode: liveCorridor.from.code,
                fromName: liveCorridor.from.name,
                toCode: liveCorridor.to.code,
                toName: liveCorridor.to.name,
              }}
            />
          </div>
        </div>

        <nav
          aria-label="Route sections"
          className="flex items-center gap-6 border-b border-[var(--border-subtle)] text-sm"
        >
          <span className="border-b-2 border-[var(--train-ink)] pb-2.5 font-medium text-[var(--text-primary)]">
            Live trains
          </span>
          <Link
            href={`/crowding/${corridorSlug}/history`}
            className="border-b-2 border-transparent pb-2.5 font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
          >
            Route history
          </Link>
        </nav>
      </div>

      <CorridorLivePicker
        initialCorridor={liveCorridor}
        initialPinnedTrips={initialPinnedTrips}
        initialDate={date ?? null}
        initialAtTime={at ?? null}
      />

      <AdSlot id="corridor-crowding-mid" placement="mid" />

      <div className="border-t border-[var(--border-subtle)] pt-5 text-xs">
        <Link
          href={`/journey?from=${encodeURIComponent(liveCorridor.from.code)}&to=${encodeURIComponent(liveCorridor.to.code)}`}
          className="text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] hover:underline"
        >
          Timetable &amp; Delay Repay →
        </Link>
      </div>
    </div>
  );
}
