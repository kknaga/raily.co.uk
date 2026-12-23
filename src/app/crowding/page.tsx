import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AdSlot } from "@/components/AdSlot";
import { TrainSilhouette } from "@/components/CarriageStrip";
import { OperatorLogo } from "@/components/OperatorLogo";
import { CrowdingHubBodySkeleton } from "@/components/PageSkeletons";
import {
  getCrowdingHubData,
  SHOWCASE_CORRIDORS,
} from "@/lib/queries/crowding";
import { getSiteCityById } from "@/lib/rail/cities";
import { getServerSiteCityId } from "@/lib/rail/city-cookie";
import { buildSocialMetadata, serializeJsonLd, SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UK Train Crowding Hub | Live Per-Carriage Data",
  description:
    "Live UK train and carriage crowding coverage by operator, active per-carriage sensor readings, and commuter corridor crowding guides.",
  alternates: { canonical: "/crowding" },
  ...buildSocialMetadata({
    title: "UK Train Crowding Hub | Live Per-Carriage Data",
    description:
      "Live UK train and carriage crowding coverage by operator, active per-carriage sensor readings, and commuter corridor crowding guides.",
    url: "/crowding",
  }),
};

async function CrowdingHubDataSection({ cityId }: { cityId: string }) {
  const { activePerCarriageTrains, operatorStats } =
    await getCrowdingHubData(cityId);

  return (
    <>
      {activePerCarriageTrains.length > 0 ? (
        <section
          aria-label="Live trains with per-carriage telemetry"
          className="space-y-3"
        >
          <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
            Live Per-Carriage Trains Right Now
          </h2>
          <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {activePerCarriageTrains.map((t) => (
              <Link
                key={t.rid}
                href={`/train/${encodeURIComponent(t.rid)}`}
                className="block space-y-2.5 py-4 transition-opacity hover:opacity-85"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <OperatorLogo tocCode={t.tocCode} size="xs" />
                    <span className="font-medium text-[var(--text-primary)]">
                      {t.originName} → {t.destName}
                    </span>
                    <span className="text-[var(--text-muted)]">
                      {t.operatorShortName}
                    </span>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                    {t.liveLoadingPct}%
                  </span>
                </div>

                <TrainSilhouette
                  coaches={t.coaches}
                  overallPct={t.liveLoadingPct}
                  carriageCount={t.coachCount}
                  size="sm"
                />

                {t.weighedAtName ? (
                  <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--live-ink)]">
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                      aria-hidden="true"
                    />
                    Live · {t.weighedAtName}
                  </p>
                ) : null}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <AdSlot id="crowding-hub-mid" placement="mid" />

      <section aria-label="Operator crowding telemetry" className="space-y-3">
        <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
          Coverage by Operator (Last 7 Days)
        </h2>
        <div className="overflow-hidden rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="table-wrapper">
            <table className="raily-table text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Operator
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Granularity
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-2.5 text-right font-semibold"
                  >
                    Stops Logged
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-2.5 text-right font-semibold"
                  >
                    Mean Load
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {operatorStats.map((op) => (
                  <tr key={op.tocCode}>
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/operator/${op.tocCode}`}
                        className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)] hover:underline"
                      >
                        <OperatorLogo tocCode={op.tocCode} size="xs" />
                        <span>{op.name}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-[var(--text-muted)]">
                      {op.tier}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                      {op.stopsWithLoading7d.toLocaleString("en-GB")}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {op.avgPct != null ? `${op.avgPct}%` : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  );
}

export default async function CrowdingHubPage() {
  const cityId = await getServerSiteCityId();
  const activeCity = getSiteCityById(cityId);
  const cityCorridors = activeCity?.quickCorridors?.length
    ? activeCity.quickCorridors.map((c) => ({
        slug: c.slug,
        label: c.label,
        tagline: `${activeCity.label} corridor`,
      }))
    : SHOWCASE_CORRIDORS.map((c) => ({
        slug: c.slug,
        label: `${c.fromName} → ${c.toName}`,
        tagline: c.tagline,
      }));
  const datasetLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "UK Rail Train & Carriage Crowding Statistics",
    description:
      "Live Darwin PushPort load telemetry, Network Rail Consist formations, TfL NUMBAT station flows, and Rail Data Marketplace historical passenger loadings across UK train operators.",
    url: `${SITE_URL}/crowding`,
    license:
      "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    creator: {
      "@type": "Organization",
      name: "raily.co.uk",
      url: SITE_URL,
    },
  };

  return (
    <div className="mx-auto max-w-4xl space-y-10 px-4 py-6 sm:px-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(datasetLd) }}
      />
      <section className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[var(--border-subtle)] pb-5">
        <div className="space-y-1.5">
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            {activeCity
              ? `${activeCity.label} Train Crowding Coverage`
              : "UK Train Crowding Coverage"}
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Live per-carriage sensors, whole-train load feeds, and operator coverage.
          </p>
        </div>
        <Link
          href="/stats"
          className="text-xs font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-75"
        >
          Network statistics →
        </Link>
      </section>

      <section aria-label="Commuter corridors" className="space-y-3">
        <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
          Corridors
        </h2>
        <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
          {cityCorridors.map((c) => (
            <Link
              key={c.slug}
              href={`/crowding/${c.slug}`}
              className="flex items-center justify-between gap-3 py-3 text-sm transition-opacity hover:opacity-75"
            >
              <span className="font-medium text-[var(--text-primary)]">
                {c.label}
              </span>
              <span className="shrink-0 text-xs text-[var(--text-muted)]">
                {c.tagline}
              </span>
            </Link>
          ))}
        </div>
      </section>

      <Suspense key={cityId} fallback={<CrowdingHubBodySkeleton />}>
        <CrowdingHubDataSection cityId={cityId} />
      </Suspense>
    </div>
  );
}
