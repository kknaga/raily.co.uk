import type { Metadata } from "next";
import { OperatorsExplorer } from "@/components/SectionExplorers";
import { WindowTabs } from "@/components/WindowTabs";
import {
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
  const operators = await getOperatorLeaderboard(window, "punctual", {
    includeLowSample: true,
  });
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
        <WindowTabs basePath="/operators" current={window} />
      </div>

      <OperatorsExplorer operators={operators} directory={directory} />
    </div>
  );
}
