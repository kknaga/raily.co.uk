import type { Metadata } from "next";
import { AdSlot } from "@/components/AdSlot";
import { NetworkStatsExplorer } from "@/components/NetworkStatsExplorer";
import { getNetworkCrowdingStats } from "@/lib/queries/stats";
import { absoluteUrl, buildSocialMetadata, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UK Rail Crowding Statistics | Network Patterns & Busiest Lines",
  description:
    "Explore UK-wide rail crowding statistics: weekday WFH demand curves, seasonal peaks, busiest and quietest commuter lines, coach-to-coach spreads, and station drop-offs.",
  alternates: { canonical: "/stats" },
  ...buildSocialMetadata({
    title: "UK Rail Crowding Statistics | Network Patterns & Busiest Lines",
    description:
      "Explore UK-wide rail crowding statistics across operators, days of the week, time bands, and stations.",
    url: "/stats",
  }),
};

export default async function NetworkStatsPage() {
  const initialData = await getNetworkCrowdingStats();

  const datasetLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "UK National Rail Network Crowding Statistics",
    description:
      "Aggregated passenger crowding across UK train operators, routes, days of the week, months, and individual carriages.",
    url: absoluteUrl("/stats"),
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(datasetLd) }}
      />

      <section className="space-y-1.5 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
          Network Crowding Statistics
        </h1>
        <p className="text-xs text-[var(--text-muted)]">
          Filterable patterns across operators, days of the week, seasons, and individual carriages.
        </p>
      </section>

      <NetworkStatsExplorer initialData={initialData} />

      <AdSlot id="stats-mid" placement="mid" />
    </div>
  );
}
