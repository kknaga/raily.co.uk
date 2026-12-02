import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdSlot } from "@/components/AdSlot";
import { RouteLeaderboardTable } from "@/components/LeaderboardTables";
import { MetricCard } from "@/components/MetricCard";
import { StationCallsTable } from "@/components/ProfileTables";
import { TechnicalDetails } from "@/components/TechnicalDetails";
import { WindowTabs } from "@/components/WindowTabs";
import { getArchiveCoverage, parseTimeWindow } from "@/lib/queries/leaderboards";
import { getStationProfile } from "@/lib/queries/profiles";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ window?: string }>;
}): Promise<Metadata> {
  const [{ code }, { window: rawWindow }] = await Promise.all([
    params,
    searchParams,
  ]);
  const profile = await getStationProfile(code, "30d");
  if (!profile) return { title: "Station Not Found" };

  const codeLabel = profile.station.crs ?? profile.station.tiploc;
  const title = `${profile.station.name} (${codeLabel}) Train Delays & Frequency`;
  const description = `${profile.station.name} station performance: ${profile.summary.avgCallsPerDay} trains per day, ${profile.summary.avgDelayMin}m average delay, direct routes, and recent calling services.`;
  const canonical = `/station/${codeLabel}`;
  const shouldNoindex =
    Boolean(rawWindow) ||
    !profile.station.crs ||
    profile.summary.totalCalls === 0;
  return {
    title,
    description,
    ...(shouldNoindex ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical },
    ...buildSocialMetadata({ title, description, url: canonical }),
  };
}

export default async function StationProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ window?: string }>;
}) {
  const [{ code }, { window: rawWindow }] = await Promise.all([
    params,
    searchParams,
  ]);
  const window = parseTimeWindow(rawWindow);
  const [profile, archiveCoverage] = await Promise.all([
    getStationProfile(code, window),
    getArchiveCoverage(),
  ]);
  if (!profile) notFound();

  const { station, summary, routes, recentCalls } = profile;

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <span className="editorial-kicker">UK Railway Station</span>
            {station.crs ? (
              <span className="crs-plate">
                {station.crs}
              </span>
            ) : null}
          </div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            {station.name}
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Daily calling frequency, direct routes, and recent departures and
            arrivals.
          </p>
        </div>

        <WindowTabs
          basePath={`/station/${encodeURIComponent(station.code)}`}
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <MetricCard
          label="Trains Per Day"
          value={summary.avgCallsPerDay.toLocaleString()}
          subtext={`${summary.totalCalls.toLocaleString()} total calls in window`}
        />
        <MetricCard
          label="Starting / Terminating"
          value={`${summary.originCount.toLocaleString()} / ${summary.destCount.toLocaleString()}`}
          subtext="Origin starts vs destination arrivals"
        />
        <MetricCard
          label="Average Delay"
          value={`${summary.avgDelayMin.toFixed(1)} min`}
          tone={summary.avgDelayMin >= 5 ? "warn" : "default"}
          subtext="Measured across calling services"
        />
        <MetricCard
          label="Cancelled Calls"
          value={`${summary.cancelRatePct.toFixed(1)}%`}
          tone={summary.cancelRatePct >= 5 ? "bad" : "default"}
          barPct={summary.cancelRatePct}
          subtext={`${summary.cancelledCalls.toLocaleString()} cancelled stops`}
        />
      </section>

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Direct Routes Serving {station.name}
        </h2>
        <RouteLeaderboardTable
          caption={`Direct routes serving ${station.name}`}
          rows={routes}
          mode="delays"
        />
      </section>

      <AdSlot id="station-mid" placement="mid" />

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Recent Calling Trains
        </h2>
        <StationCallsTable calls={recentCalls} />
      </section>

      <TechnicalDetails
        title="Station reference codes"
        items={[
          { label: "National Rail CRS", value: station.crs ?? "-", mono: true },
          {
            label: "Operational TIPLOC(s)",
            value: station.tiplocs.join(", "),
            mono: true,
          },
        ]}
      />
    </div>
  );
}
