import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { CorridorCrowdingHistory } from "@/components/CorridorCrowdingHistory";
import { CorridorHistoryBodySkeleton } from "@/components/PageSkeletons";
import {
  buildCorridorSlug,
  getCorridorCrowdingHistory,
  resolveCorridorFromSlug,
} from "@/lib/queries/crowding";
import { absoluteUrl, buildSocialMetadata, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) return { title: "Route History Not Found" };

  const title = `${resolved.from.name} to ${resolved.to.name} Route Crowding History`;
  const description = `Aggregate route crowding across trips by time of day, day of week, month, and busiest departures from ${resolved.from.name} to ${resolved.to.name}.`;
  const canonicalSlug = buildCorridorSlug(resolved.from.name, resolved.to.name);
  const url = `/crowding/${canonicalSlug}/history`;

  return {
    title,
    description,
    alternates: { canonical: url },
    ...buildSocialMetadata({ title, description, url }),
  };
}

async function CorridorHistoryContent({
  fromCode,
  toCode,
}: {
  fromCode: string;
  toCode: string;
}) {
  const history = await getCorridorCrowdingHistory({
    fromQuery: fromCode,
    toQuery: toCode,
  });

  if (!history) notFound();

  return <CorridorCrowdingHistory initialData={history} />;
}

export default async function CorridorHistoryPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const resolved = resolveCorridorFromSlug(slug);
  if (!resolved) notFound();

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
        <CorridorHistoryContent fromCode={fromCode} toCode={toCode} />
      </Suspense>
      <AdSlot id="corridor-history-mid" placement="mid" />
    </div>
  );
}
