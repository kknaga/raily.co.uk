import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { CorridorLivePicker } from "@/components/CorridorLivePicker";
import { CorridorLiveBodySkeleton } from "@/components/PageSkeletons";
import {
  buildCorridorSlug,
  resolveCorridorFromSlug,
} from "@/lib/queries/crowding";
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
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    tab?: string;
    date?: string;
    at?: string;
    sel?: string;
    window?: string;
  }>;
}): Promise<Metadata> {
  const [{ slug }, { tab, date, at, sel, window: rawWindow }] =
    await Promise.all([params, searchParams]);
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) return { title: "Corridor Crowding Not Found" };

  const title = `${resolved.from.name} to ${resolved.to.name} Live Train Crowding`;
  const description = `Live per-carriage crowding, real-time train locations, and upcoming departures from ${resolved.from.name} to ${resolved.to.name}.`;
  const canonicalSlug = buildCorridorSlug(resolved.from.name, resolved.to.name);
  const url = `/crowding/${canonicalSlug}`;
  const shouldNoindex = Boolean(tab || date || at || sel || rawWindow);

  return {
    title,
    description,
    ...(shouldNoindex ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical: url },
    ...buildSocialMetadata({ title, description, url }),
  };
}

async function CorridorLiveContent({
  fromCode,
  toCode,
  date,
  at,
  selectAt,
}: {
  fromCode: string;
  toCode: string;
  date: string | null;
  at: string | null;
  selectAt: string | null;
}) {
  const cookieStore = await cookies();
  const routeSpecs = filterTripsForCorridor(
    parseTripsCookie(cookieStore.get(TRIPS_COOKIE_NAME)?.value),
    fromCode,
    toCode,
  );

  const [liveCorridor, initialPinnedTrips] = await Promise.all([
    getCorridorLiveOnlyTrips({
      fromQuery: fromCode,
      toQuery: toCode,
      date,
      atTime: at,
      windowMode: "block",
    }),
    routeSpecs.length > 0
      ? resolveLiveTripsBatch(routeSpecs)
      : Promise.resolve([]),
  ]);

  if (!liveCorridor) notFound();

  return (
    <CorridorLivePicker
      initialCorridor={liveCorridor}
      initialPinnedTrips={initialPinnedTrips}
      initialDate={date}
      initialAtTime={at}
      initialSelectAt={selectAt}
    />
  );
}

export default async function CorridorCrowdingPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    tab?: string;
    date?: string;
    at?: string;
    sel?: string;
  }>;
}) {
  const [{ slug }, { tab, date, at, sel }] = await Promise.all([
    params,
    searchParams,
  ]);
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) notFound();

  const isReliabilityTab = tab === "reliability";
  const liveDate = isReliabilityTab ? null : (date ?? null);
  const liveAt = isReliabilityTab ? null : (at ?? null);
  const liveSelectAt = !isReliabilityTab && sel === "1" ? (at ?? null) : null;

  const fromCode = resolved.from.crs ?? resolved.from.tiploc;
  const toCode = resolved.to.crs ?? resolved.to.tiploc;
  const corridorSlug = buildCorridorSlug(resolved.from.name, resolved.to.name);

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
        name: `${resolved.from.name} to ${resolved.to.name}`,
        item: absoluteUrl(`/crowding/${corridorSlug}`),
      },
    ],
  };

  return (
    <div className="space-y-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbLd) }}
      />
      <Suspense
        key={`${corridorSlug}:${liveDate ?? ""}:${liveAt ?? ""}`}
        fallback={<CorridorLiveBodySkeleton />}
      >
        <CorridorLiveContent
          fromCode={fromCode}
          toCode={toCode}
          date={liveDate}
          at={liveAt}
          selectAt={liveSelectAt}
        />
      </Suspense>
      <AdSlot id="corridor-crowding-mid" placement="mid" />
    </div>
  );
}
