import type { Metadata } from "next";
import { AdSlot } from "@/components/AdSlot";
import { BusiestTrainsNowSection } from "@/components/BusiestTrainsNowSection";
import { NetworkStatsExplorer } from "@/components/NetworkStatsExplorer";
import { getBusiestTrainsNow } from "@/lib/queries/busiest-now";
import { getNetworkCrowdingStats } from "@/lib/queries/stats";
import { getSiteCityById } from "@/lib/rail/cities";
import { getServerSiteCityId } from "@/lib/rail/city-cookie";
import { absoluteUrl, buildSocialMetadata, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UK Rail Crowding & Reliability Statistics | raily.co.uk",
  description:
    "Explore UK-wide rail crowding and reliability statistics: most crowded trains, hybrid-work demand curves, crunch hours, Sunday cancellations, and operator league tables.",
  alternates: { canonical: "/stats" },
  ...buildSocialMetadata({
    title: "UK Rail Crowding & Reliability Statistics | raily.co.uk",
    description:
      "Explore UK-wide rail crowding and reliability statistics across operators, days of the week, hours, and major stations.",
    url: "/stats",
  }),
};

export default async function NetworkStatsPage() {
  const cityId = await getServerSiteCityId();
  const activeCity = getSiteCityById(cityId);
  const [initialData, initialBusiest] = await Promise.all([
    getNetworkCrowdingStats({ city: cityId }),
    getBusiestTrainsNow(cityId, 6),
  ]);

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
          {activeCity
            ? `${activeCity.label} Rail Crowding & Reliability Statistics`
            : "UK Rail Crowding & Reliability Statistics"}
        </h1>
        <p className="text-xs text-[var(--text-muted)]">
          Filterable metrics across operators, weekdays, hours of the day, and{" "}
          {activeCity ? `${activeCity.label} stations` : "major stations"}.
        </p>
      </section>

      <BusiestTrainsNowSection key={cityId} initialData={initialBusiest} />

      <NetworkStatsExplorer key={cityId} initialData={initialData} />

      <AdSlot id="stats-mid" placement="mid" />
    </div>
  );
}
