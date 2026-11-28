import type { Metadata } from "next";
import Link from "next/link";
import { OperatorLeaderboardTable } from "@/components/LeaderboardTables";
import { OperatorLogo } from "@/components/OperatorLogo";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getOperatorLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { getCanonicalOperators } from "@/lib/rail/operators";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "UK Train Operators Scorecard & Delay Repay Thresholds",
  description:
    "Compare UK train operating companies side by side: on-time performance, average delay, cancellation rate, and Delay Repay 15, 30, and 60 minute claim rules.",
};

export default async function OperatorsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);
  const operators = await getOperatorLeaderboard(window, "punctual");
  const directory = getCanonicalOperators();

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            UK Train Operators
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Side-by-side punctuality, average delay, cancellation rates, and
            Delay Repay eligibility across UK passenger operators.
          </p>
        </div>
        <WindowTabs basePath="/operators" current={window} />
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Live Operator Performance Scorecard
        </h2>
        <OperatorLeaderboardTable
          caption="UK train operating companies ranked by Public Performance Measure"
          rows={operators}
          initialSortKey="ppm"
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          UK Operator Delay Repay Directory
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {directory.map((op) => (
            <div
              key={op.code}
              className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <OperatorLogo tocCode={op.code} size="sm" />
                <div className="min-w-0">
                  <Link
                    href={`/operator/${op.code}`}
                    className="block truncate text-sm font-semibold text-[var(--text-primary)] hover:text-[#003875] hover:underline dark:hover:text-[#60A5FA]"
                  >
                    {op.name}
                  </Link>
                  <p className="text-xs text-[var(--text-muted)]">
                    Delay Repay from {op.delayRepayMin} min
                  </p>
                </div>
              </div>
              <a
                href={op.claimUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 rounded-full border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Claim
              </a>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
