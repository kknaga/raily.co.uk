import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { CorridorCrowdingHistory } from "@/components/CorridorCrowdingHistory";
import type { CrowdingChartView } from "@/components/crowdingChartHelpers";
import { CorridorHistoryBodySkeleton } from "@/components/PageSkeletons";
import {
  buildCorridorSlug,
  getCorridorCrowdingHistory,
  resolveCorridorFromSlug,
} from "@/lib/queries/crowding";
import { absoluteUrl, buildSocialMetadata, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

type HistorySearchParams = {
  dow?: string;
  timeBand?: string;
  year?: string;
  month?: string;
  view?: string;
  trips?: string;
};

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<HistorySearchParams>;
}): Promise<Metadata> {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) return { title: "Route History Not Found" };

  const title = `${resolved.from.name} to ${resolved.to.name} Route Crowding History`;
  const description = `Aggregate route crowding across trips by time of day, day of week, month, and busiest departures from ${resolved.from.name} to ${resolved.to.name}.`;
  const canonicalSlug = buildCorridorSlug(resolved.from.name, resolved.to.name);
  const url = `/crowding/${canonicalSlug}/history`;
  const hasFilters = Boolean(
    sp.dow || sp.timeBand || sp.year || sp.month || sp.view || sp.trips,
  );

  return {
    title,
    description,
    ...(hasFilters ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical: url },
    ...buildSocialMetadata({ title, description, url }),
  };
}

async function CorridorHistoryContent({
  fromCode,
  toCode,
  dow,
  timeBand,
  month,
  initialView,
  initialTripTab,
}: {
  fromCode: string;
  toCode: string;
  dow: string;
  timeBand: string;
  month: string;
  initialView: CrowdingChartView;
  initialTripTab: "busiest" | "quietest" | "schedule";
}) {
  const history = await getCorridorCrowdingHistory({
    fromQuery: fromCode,
    toQuery: toCode,
    dow,
    timeBand,
    month,
  });

  if (!history) notFound();

  return (
    <CorridorCrowdingHistory
      initialData={history}
      initialView={initialView}
      initialTripTab={initialTripTab}
    />
  );
}

export default async function CorridorHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<HistorySearchParams>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) notFound();

  const fromCode = resolved.from.crs ?? resolved.from.tiploc;
  const toCode = resolved.to.crs ?? resolved.to.tiploc;
  const corridorSlug = buildCorridorSlug(resolved.from.name, resolved.to.name);

  const dow = sp.dow?.trim() || "all";
  const timeBand = sp.timeBand?.trim() || "all";
  const month = sp.year?.trim() || sp.month?.trim() || "all";
  const initialView: CrowdingChartView =
    sp.view === "week" || sp.view === "year" ? sp.view : "day";
  const initialTripTab: "busiest" | "quietest" | "schedule" =
    sp.trips === "quietest" || sp.trips === "schedule" ? sp.trips : "busiest";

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
        name: `${resolved.from.name} to ${resolved.to.name}`,
        item: absoluteUrl(`/crowding/${corridorSlug}`),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: "Route history",
        item: absoluteUrl(`/crowding/${corridorSlug}/history`),
      },
    ],
  };

  return (
    <div className="space-y-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbLd) }}
      />
      <Suspense key={corridorSlug} fallback={<CorridorHistoryBodySkeleton />}>
        <CorridorHistoryContent
          fromCode={fromCode}
          toCode={toCode}
          dow={dow}
          timeBand={timeBand}
          month={month}
          initialView={initialView}
          initialTripTab={initialTripTab}
        />
      </Suspense>
      <AdSlot id="corridor-history-mid" placement="mid" />
    </div>
  );
}
