import type { Metadata } from "next";
import { LiveLoadingTable } from "@/components/LeaderboardTables";
import { getLiveLoadingServices } from "@/lib/queries/leaderboards";
import { getAllOperators } from "@/lib/rail/operators";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Live Passenger Loading & Train Crowding",
  description:
    "Live UK train passenger loading percentages and carriage-by-carriage crowding reports where published by train operators in Darwin PushPort.",
};

export default async function CrowdingPage() {
  const rows = await getLiveLoadingServices(60);
  const loadingOperators = getAllOperators().filter((op) => op.publishesLoading);

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">
          Live Passenger Loading %
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-[var(--text-muted)]">
          Passenger loading percentages come directly from Darwin PushPort
          formation loading messages. Only a subset of UK train operators
          currently publish real-time carriage loading telemetry to Darwin, so
          services from non-reporting operators are intentionally omitted rather
          than estimated.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          <span className="font-medium text-[var(--text-primary)]">
            Operators known to publish Darwin loading data:
          </span>
          {loadingOperators.map((op) => (
            <span
              key={op.code}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5"
            >
              {op.shortName} ({op.code})
            </span>
          ))}
        </div>
      </div>

      <LiveLoadingTable
        caption="Live passenger loading percentages reported via Darwin"
        rows={rows}
      />
    </div>
  );
}
