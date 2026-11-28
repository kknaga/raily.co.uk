import type { Metadata } from "next";
import Link from "next/link";
import { LiveLoadingTable } from "@/components/LeaderboardTables";
import { OperatorLogo } from "@/components/OperatorLogo";
import { getLiveLoadingServices } from "@/lib/queries/leaderboards";
import { getCanonicalOperators } from "@/lib/rail/operators";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Live Passenger Loading & Train Crowding",
  description:
    "Live UK train passenger loading percentages and carriage-by-carriage crowding reports where published by train operators.",
};

export default async function CrowdingPage() {
  const rows = await getLiveLoadingServices(60);
  const loadingOperators = getCanonicalOperators().filter(
    (op) => op.publishesLoading,
  );

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">
          Live Passenger Loading %
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--text-muted)]">
          Carriage crowding figures are shown directly as published by train
          operators. Operators that do not publish live loading figures are
          never estimated.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          <span className="font-medium text-[var(--text-primary)]">
            Operators publishing live loading:
          </span>
          {loadingOperators.map((op) => (
            <Link
              key={op.code}
              href={`/operator/${op.code}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-0.5 pl-1 pr-2.5 transition-colors hover:border-[#003875]/40 hover:text-[var(--text-primary)] dark:hover:border-[#60A5FA]/40"
            >
              <OperatorLogo tocCode={op.code} size="xs" />
              <span>{op.shortName}</span>
            </Link>
          ))}
        </div>
      </div>

      <LiveLoadingTable
        caption="Live passenger loading percentages"
        rows={rows}
      />
    </div>
  );
}
