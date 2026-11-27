import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MetricCard } from "@/components/MetricCard";
import { RouteRunsTable } from "@/components/ProfileTables";
import { WindowTabs } from "@/components/WindowTabs";
import { formatDuration } from "@/lib/format";
import { parseTimeWindow } from "@/lib/queries/leaderboards";
import { getRouteProfile } from "@/lib/queries/profiles";
import { absoluteUrl, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const profile = await getRouteProfile(slug, "30d");
  if (!profile) {
    return { title: "Route Not Found" };
  }

  const title = `${profile.route.originName} to ${profile.route.destName} Train Delays & Reliability`;
  const description = `Punctuality (${profile.summary.onTime3mPct}% on time), average delay (${profile.summary.avgDelayMin}m), cancellation rate (${profile.summary.cancelRatePct}%), Delay Repay eligibility, and recent trains from ${profile.route.originName} to ${profile.route.destName}.`;

  return {
    title,
    description,
    alternates: { canonical: `/route/${profile.route.slug}` },
    openGraph: { title, description, url: `/route/${profile.route.slug}` },
  };
}

export default async function RouteProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ window?: string }>;
}) {
  const [{ slug }, { window: rawWindow }] = await Promise.all([
    params,
    searchParams,
  ]);
  const window = parseTimeWindow(rawWindow);
  const profile = await getRouteProfile(slug, window);
  if (!profile) notFound();

  const { route, primaryOperator, summary, recentRuns } = profile;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: absoluteUrl("/"),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: `${route.originName} to ${route.destName}`,
        item: absoluteUrl(`/route/${route.slug}`),
      },
    ],
  };

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <Link href="/" className="hover:text-[var(--text-primary)]">
              Home
            </Link>
            <span>/</span>
            <Link
              href={`/operator/${primaryOperator.code}`}
              className="hover:text-[var(--text-primary)]"
            >
              {primaryOperator.name}
            </Link>
            <span>/</span>
            <span className="font-mono">
              {route.originCrs ?? route.originTiploc} →{" "}
              {route.destCrs ?? route.destTiploc}
            </span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {route.originName} → {route.destName}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Operated primarily by{" "}
            <Link
              href={`/operator/${primaryOperator.code}`}
              className="font-medium text-[var(--text-primary)] underline underline-offset-2"
            >
              {primaryOperator.name}
            </Link>{" "}
            (Delay Repay {primaryOperator.delayRepayMin}+ min)
            {summary.commonClasses.length > 0
              ? ` · Typical rolling stock: ${summary.commonClasses.join(", ")}`
              : ""}
          </p>
        </div>

        <WindowTabs basePath={`/route/${route.slug}`} current={window} />
      </div>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="On Time (≤3m)"
          value={`${summary.onTime3mPct.toFixed(1)}%`}
          subtext={`PPM (≤5m): ${summary.onTime5mPct.toFixed(1)}% · ${summary.totalRuns} runs`}
        />
        <MetricCard
          label="Average Delay"
          value={`${summary.avgDelayMin.toFixed(1)} min`}
          subtext={`Worst delay: +${summary.maxDelayMin}m · Cancelled: ${summary.cancelRatePct.toFixed(1)}%`}
        />
        <MetricCard
          label="Delay Repay Eligible"
          value={summary.drEligibleRuns.toLocaleString()}
          subtext={`15+: ${summary.dr15Runs} · 30+: ${summary.dr30Runs} · 60+: ${summary.dr60Runs}`}
        />
        <MetricCard
          label="Usual Train & Duration"
          value={formatDuration(summary.avgDurationMin)}
          subtext={
            summary.avgCarriages
              ? `${summary.avgCarriages} carriages${summary.avgSeats ? ` · ${summary.avgSeats} seats` : ""}`
              : "Formation data pending"
          }
        />
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold tracking-tight">
            Recent Services &amp; Delays (Latest First)
          </h2>
          <a
            href={primaryOperator.claimUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
          >
            Claim Delay Repay with {primaryOperator.shortName} →
          </a>
        </div>
        <RouteRunsTable runs={recentRuns} />
      </section>
    </div>
  );
}
