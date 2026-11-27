import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Methodology, Delay Repay & Open Data Licences",
  description:
    "How raily.co.uk ingests National Rail Darwin PushPort and Network Rail Consist telemetry, calculates punctuality and Delay Repay eligibility, and attributes open rail data.",
};

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">
          Methodology &amp; Data Sources
        </h1>
        <p className="text-base leading-relaxed text-[var(--text-muted)]">
          raily.co.uk publishes public UK rail statistics from two live Rail
          Data Marketplace (RDM) feeds. Fares, track distances, and external
          static timetable feeds are not included in V1.
        </p>
      </div>

      <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="text-lg font-semibold">1. Live Data Feeds</h2>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-[var(--text-muted)]">
          <li>
            <strong className="text-[var(--text-primary)]">
              Darwin Real Time Train Information (v2.0, JSON):
            </strong>{" "}
            Rail Delivery Group PushPort v18 messages containing passenger
            schedules, calling points, actual and estimated arrival/departure
            times, cancellations, delay/cancellation reason codes, and operator
            coach loading percentages where published.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">
              NWR Passenger Train Allocation and Consist (v1.0, XML):
            </strong>{" "}
            Network Rail TAF/TSI 5.3 / LINX allocation messages providing unit
            numbers, fleet IDs, train classes, vehicle counts, seating
            capacities, train lengths, maximum speeds, and logged vehicle
            defects.
          </li>
        </ul>
      </section>

      <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="text-lg font-semibold">2. Metric Definitions</h2>
        <dl className="space-y-3 text-sm text-[var(--text-muted)]">
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              On Time (≤3 minutes) &amp; PPM (≤5 minutes)
            </dt>
            <dd>
              Calculated from actual arrival vs. public/working scheduled
              arrival at the service&apos;s destination station.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              Delay Repay Eligibility
            </dt>
            <dd>
              Tracks 15+, 30+, and 60+ minute delays and matches each service
              against its operator&apos;s published Delay Repay threshold (15 min
              for Avanti, GWR, SWR, Southeastern, Southern, Thameslink,
              Northern, TPE, EMR, Greater Anglia, Chiltern, c2c, WMR, LNR, TfW;
              30 min for LNER, CrossCountry, ScotRail, Hull Trains, Lumo,
              Caledonian Sleeper, Elizabeth line, London Overground, Merseyrail;
              60 min for Grand Central).
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              Live Passenger Loading %
            </dt>
            <dd>
              Displayed verbatim when operators transmit Darwin formation
              loading telemetry (such as Thameslink, Southern, Great Northern,
              Gatwick Express, GWR, SWR, Southeastern, and WMR/LNR). Operators
              that do not publish loading data are never estimated.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              Data Retention
            </dt>
            <dd>
              Granular per-stop timings and consist allocation snapshots are
              retained on a 90-day rolling window; daily route, operator,
              station, fleet, and service-run summaries are retained long-term.
            </dd>
          </div>
        </dl>
      </section>

      <section className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="text-lg font-semibold">3. Open Data Attribution</h2>
        <p className="text-sm leading-relaxed text-[var(--text-muted)]">
          Contains Network Rail Passenger Train Allocation and Consist data
          licensed under the{" "}
          <a
            href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-[var(--text-primary)]"
          >
            Open Government Licence v3.0 (OGL3)
          </a>
          . Real-time train running, schedule, and loading information is
          sourced from National Rail Darwin (Rail Delivery Group) via the Rail
          Data Marketplace.
        </p>
      </section>
    </div>
  );
}
