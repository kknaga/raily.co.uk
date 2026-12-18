import type { Metadata } from "next";
import Link from "next/link";
import { AdSlot } from "@/components/AdSlot";
import { AllCarriagesGrid, CrowdingPill } from "@/components/CarriageStrip";
import { OperatorLogo } from "@/components/OperatorLogo";
import {
  getCrowdingHubData,
  SHOWCASE_CORRIDORS,
} from "@/lib/queries/crowding";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UK Train Crowding Hub | Live Per-Carriage Data",
  description:
    "Live UK train and carriage crowding coverage by operator, active per-carriage sensor readings, and commuter corridor crowding guides.",
  alternates: { canonical: "/crowding" },
};

export default async function CrowdingHubPage() {
  const { activePerCarriageTrains, operatorStats } = await getCrowdingHubData();

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-6 sm:px-6 sm:py-10">
      <section className="space-y-2 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
          UK Train &amp; Carriage Crowding
        </h1>
        <p className="max-w-2xl text-sm text-[var(--text-muted)]">
          Live carriage-by-carriage load sensors, whole-train crowding feeds,
          and historical commuter patterns across Great Britain.
        </p>
      </section>

      {/* Top Commuter Corridors */}
      <section aria-label="Popular commuter corridors" className="space-y-3">
        <h2 className="font-serif text-xl font-semibold text-[var(--text-primary)]">
          Commuter Corridors
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {SHOWCASE_CORRIDORS.map((c) => (
            <Link
              key={c.slug}
              href={`/crowding/${c.slug}`}
              className="flex items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--rail-blue)]"
            >
              <div className="min-w-0">
                <p className="font-serif text-base font-semibold text-[var(--text-primary)]">
                  {c.fromName} → {c.toName}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {c.tagline}
                </p>
              </div>
              <span className="shrink-0 text-xs font-semibold text-[var(--rail-blue)]">
                Open →
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Live Per-Carriage Trains Right Now */}
      {activePerCarriageTrains.length > 0 ? (
        <section
          aria-label="Live trains with per-carriage telemetry"
          className="space-y-3"
        >
          <h2 className="font-serif text-xl font-semibold text-[var(--text-primary)]">
            Live Per-Carriage Readings Right Now
          </h2>
          <div className="space-y-3">
            {activePerCarriageTrains.map((t) => (
              <Link
                key={t.rid}
                href={`/train/${encodeURIComponent(t.rid)}`}
                className="block space-y-2.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--rail-blue)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm">
                    <OperatorLogo tocCode={t.tocCode} size="xs" />
                    <span className="font-semibold text-[var(--text-primary)]">
                      {t.originName} → {t.destName}
                    </span>
                    <span className="text-xs text-[var(--text-muted)]">
                      ({t.operatorShortName})
                    </span>
                  </div>
                  <CrowdingPill pct={t.liveLoadingPct} tier="live_coaches" />
                </div>

                <AllCarriagesGrid coaches={t.coaches} compact />

                {t.weighedAtName ? (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Last weighed at {t.weighedAtName}
                  </p>
                ) : null}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <AdSlot id="crowding-hub-mid" placement="mid" />

      {/* Operator Telemetry Coverage */}
      <section aria-label="Operator crowding telemetry" className="space-y-3">
        <h2 className="font-serif text-xl font-semibold text-[var(--text-primary)]">
          Live Loading Coverage by Operator (Last 7 Days)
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
                        className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)]"
                      >
                        <OperatorLogo tocCode={op.tocCode} size="xs" />
                        <span>{op.name}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex rounded-[2px] border px-2 py-0.5 text-[11px] font-medium ${
                          op.tier === "Per-carriage"
                            ? "border-[var(--crowd-quiet)]/30 bg-[var(--crowd-quiet-tint)] text-[var(--crowd-quiet)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)]"
                        }`}
                      >
                        {op.tier}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                      {op.stopsWithLoading7d.toLocaleString()}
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
    </div>
  );
}
