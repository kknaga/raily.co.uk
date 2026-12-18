import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import { CorridorCrowdingHistory } from "@/components/CorridorCrowdingHistory";
import { CrowdingLegendPopover } from "@/components/CrowdingLegendPopover";
import { PinButton } from "@/components/PinButton";
import { RecordVisit } from "@/components/RecordVisit";
import {
  buildCorridorSlug,
  getCorridorCrowdingHistory,
  getStationCrowdingDetail,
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
  if (!resolved) return { title: "Corridor History Not Found" };

  const title = `${resolved.from.name} to ${resolved.to.name} Historical Crowding & Carriages`;
  const description = `Historical per-carriage crowding matrix by time of day, day of week, year, and station-by-station progression from ${resolved.from.name} to ${resolved.to.name}.`;
  const canonicalSlug = buildCorridorSlug(resolved.from.name, resolved.to.name);
  const url = `/crowding/${canonicalSlug}/history`;

  return {
    title,
    description,
    alternates: { canonical: url },
    ...buildSocialMetadata({ title, description, url }),
  };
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
  const reverseSlug = buildCorridorSlug(resolved.to.name, resolved.from.name);

  const [history, originDetail, destDetail] = await Promise.all([
    getCorridorCrowdingHistory({ fromQuery: fromCode, toQuery: toCode }),
    getStationCrowdingDetail({ stationQuery: fromCode }),
    getStationCrowdingDetail({ stationQuery: toCode }),
  ]);

  if (!history) notFound();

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
        name: `${history.from.name} to ${history.to.name}`,
        item: absoluteUrl(`/crowding/${corridorSlug}`),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: "History",
        item: absoluteUrl(`/crowding/${corridorSlug}/history`),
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
          fromCode: history.from.code,
          fromName: history.from.name,
          toCode: history.to.code,
          toName: history.to.name,
        }}
      />

      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            <Link
              href={`/station/${encodeURIComponent(history.from.code)}`}
              className="hover:opacity-75"
            >
              {history.from.name}
            </Link>{" "}
            →{" "}
            <Link
              href={`/station/${encodeURIComponent(history.to.code)}`}
              className="hover:opacity-75"
            >
              {history.to.name}
            </Link>
          </h1>

          <div className="flex shrink-0 items-center gap-1.5">
            <CrowdingLegendPopover />
            <Link
              href={`/crowding/${reverseSlug}/history`}
              aria-label="Reverse direction history"
              title="Reverse direction history"
              className="inline-flex h-10 w-10 items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            <PinButton
              item={{
                kind: "journey",
                fromCode: history.from.code,
                fromName: history.from.name,
                toCode: history.to.code,
                toName: history.to.name,
                isDefault: true,
              }}
            />
          </div>
        </div>

        <nav
          aria-label="Route sections"
          className="flex items-center gap-6 border-b border-[var(--border-subtle)] text-sm"
        >
          <Link
            href={`/crowding/${corridorSlug}`}
            className="border-b-2 border-transparent pb-2.5 font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
          >
            Live trains
          </Link>
          <span className="border-b-2 border-[var(--train-ink)] pb-2.5 font-medium text-[var(--text-primary)]">
            History &amp; carriages
          </span>
        </nav>
      </div>

      <CorridorCrowdingHistory
        initialData={history}
        initialOriginDetail={originDetail}
        initialDestDetail={destDetail}
      />

      <AdSlot id="corridor-history-mid" placement="mid" />
    </div>
  );
}
