import type { Metadata } from "next";
import Link from "next/link";
import { OperatorsExplorer } from "@/components/SectionExplorers";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getArchiveCoverage,
  getOperatorLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { getCanonicalOperators } from "@/lib/rail/operators";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const OPERATORS_TITLE = "UK Train Operators Scorecard & Delay Repay Thresholds";
const OPERATORS_DESCRIPTION =
  "Compare UK train operating companies side by side: on-time performance, average delay, cancellation rate, and Delay Repay 15, 30, and 60 minute claim rules.";

export const metadata: Metadata = {
  title: OPERATORS_TITLE,
  description: OPERATORS_DESCRIPTION,
  alternates: { canonical: "/operators" },
  ...buildSocialMetadata({
    title: OPERATORS_TITLE,
    description: OPERATORS_DESCRIPTION,
    url: "/operators",
  }),
};

export default async function OperatorsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);
  const [operators, archiveCoverage] = await Promise.all([
    getOperatorLeaderboard(window, "punctual", {
      includeLowSample: true,
    }),
    getArchiveCoverage(),
  ]);
  const directory = getCanonicalOperators();

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            UK Train Operators
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Side-by-side punctuality, average delay, cancellation rates, and
            Delay Repay eligibility across UK passenger operators.
          </p>
        </div>
        <WindowTabs
          basePath="/operators"
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      <p className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs leading-relaxed text-[var(--text-muted)]">
        <strong className="text-[var(--text-primary)]">
          Methodology vs. ORR:
        </strong>{" "}
        &ldquo;Within 3m&rdquo; is measured at each service&apos;s final
        destination (whereas ORR Time to 3 measures every recorded intermediate
        stop). Multi-sector operators (GWR, EMR) are evaluated at the &lt;10m
        Long Distance PPM threshold across all routes, and Greater Thameslink
        Railway and Island Line are shown separately by passenger brand.{" "}
        <Link
          href="/about#methodology"
          className="font-medium text-[var(--rail-blue)] hover:underline"
        >
          Read full methodology →
        </Link>
      </p>

      <OperatorsExplorer operators={operators} directory={directory} />
    </div>
  );
}
