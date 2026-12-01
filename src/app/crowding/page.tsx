import type { Metadata } from "next";
import { CrowdingExplorer } from "@/components/SectionExplorers";
import { getLiveLoadingServices } from "@/lib/queries/leaderboards";
import {
  getCanonicalOperators,
  resolveOperator,
  type RailOperator,
} from "@/lib/rail/operators";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const CROWDING_TITLE = "Live Passenger Loading & Train Crowding";
const CROWDING_DESCRIPTION =
  "Live UK train passenger loading percentages and carriage-by-carriage crowding reports where published by train operators.";

export const metadata: Metadata = {
  title: CROWDING_TITLE,
  description: CROWDING_DESCRIPTION,
  alternates: { canonical: "/crowding" },
  ...buildSocialMetadata({
    title: CROWDING_TITLE,
    description: CROWDING_DESCRIPTION,
    url: "/crowding",
  }),
};

export default async function CrowdingPage() {
  const rows = await getLiveLoadingServices(60);
  const operatorMap = new Map<string, RailOperator>();
  for (const op of getCanonicalOperators()) {
    if (op.publishesLoading) operatorMap.set(op.code, op);
  }
  for (const r of rows) {
    const op = resolveOperator(r.tocCode);
    if (!operatorMap.has(op.code)) operatorMap.set(op.code, op);
  }
  const loadingOperators = Array.from(operatorMap.values());

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="space-y-3 border-b border-[var(--border-subtle)] pb-6">
        <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
          Live Passenger Loading %
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--text-muted)]">
          Carriage crowding figures are shown directly as published by train
          operators. Operators that do not publish live loading figures are
          never estimated.
        </p>
      </div>

      <CrowdingExplorer rows={rows} loadingOperators={loadingOperators} />
    </div>
  );
}
