import type { Metadata } from "next";
import Link from "next/link";
import { buildSocialMetadata } from "@/lib/seo";

const ABOUT_TITLE = "About raily.co.uk, Methodology & Open Data Licences";
const ABOUT_DESCRIPTION =
  "Who runs raily.co.uk and why: live and historical UK train and carriage crowding, TfL NUMBAT station busyness, punctuality definitions, Delay Repay thresholds, and open data licences.";

export const metadata: Metadata = {
  title: ABOUT_TITLE,
  description: ABOUT_DESCRIPTION,
  alternates: { canonical: "/about" },
  ...buildSocialMetadata({
    title: ABOUT_TITLE,
    description: ABOUT_DESCRIPTION,
    url: "/about",
  }),
};

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <div className="space-y-2 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
          About raily.co.uk &amp; Methodology
        </h1>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          raily.co.uk publishes live and historical Great Britain train and
          per-carriage crowding, station busyness, and rail reliability
          statistics from official industry and open data feeds. Fares and
          ticket pricing are not included.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-semibold">About raily.co.uk</h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          raily.co.uk is an independent UK rail crowding and passenger reference
          project. Commuters often only find out which carriage is packed once a
          train pulls into the platform, and official quarterly industry reports
          aggregate away individual routes, departure slots, and train classes.
          We built raily.co.uk so passengers can check live carriage crowding,
          compare against typical historical busyness, and inspect verified
          arrival times, reliability, rolling stock formations, and Delay Repay
          eligibility in one quiet, fast place.
        </p>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          New to UK rail crowding or reliability metrics? Read our{" "}
          <Link
            href="/guides"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            UK Rail Guides
          </Link>{" "}
          for plain-English explanations of carriage load sensors, PPM, delay
          reason codes, and Delay Repay rules, or reach out via our{" "}
          <Link
            href="/contact"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            Contact page
          </Link>
          .
        </p>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">1. Official Data Sources</h2>
        <ul className="max-w-[68ch] list-disc space-y-2 pl-5 text-sm leading-relaxed text-[var(--text-muted)]">
          <li>
            <strong className="text-[var(--text-primary)]">
              National Rail Darwin Real Time Train Information:
            </strong>{" "}
            Passenger timetables, calling points, actual arrival and departure
            times, cancellations, industry delay/cancellation reason codes, and
            live carriage loading where supplied by operators.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">
              Network Rail Passenger Train Allocation and Consist:
            </strong>{" "}
            Rolling stock allocations providing unit numbers, train classes,
            carriage counts, seating capacities, train lengths, maximum speeds,
            and logged vehicle defects.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">
              Rail Data Marketplace Historical Passenger Loading Datasets:
            </strong>{" "}
            Operator-supplied historical carriage and whole-train passenger load
            datasets (including Elizabeth line Class 345 and South Western
            Railway) used to build calendar-aware typical crowding baselines.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">
              Transport for London (TfL) NUMBAT Station Crowding Data:
            </strong>{" "}
            Station entry/exit and 15-minute busyness flows across TfL-served
            stations, combined with raily&apos;s rolling station profiles.
          </li>
        </ul>
      </section>

      <section
        id="methodology"
        className="scroll-mt-20 space-y-3 border-t border-[var(--border-subtle)] pt-6"
      >
        <h2 className="font-serif text-lg font-semibold">
          2. Data Quality &amp; Record Validation
        </h2>
        <ul className="max-w-[68ch] list-disc space-y-2 pl-5 text-sm leading-relaxed text-[var(--text-muted)]">
          <li>
            <strong className="text-[var(--text-primary)]">
              Passenger trains only:
            </strong>{" "}
            Freight movements, empty coaching stock, and rail-replacement bus
            services are excluded. Routes are formed strictly from published
            origin-to-destination passenger schedules, with circular loop
            services flagged separately.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">
              Confirmed actuals over forecasts:
            </strong>{" "}
            Historical punctuality, delay, and journey duration metrics are
            calculated strictly from confirmed actual arrival and departure
            reports rather than live forecast estimates. All UK timetable and
            running times are normalised to UK local time (GMT/BST), including
            overnight services crossing midnight.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">
              Concluded services denominator:
            </strong>{" "}
            Punctuality and cancellation rates are measured across concluded
            services (trains with a confirmed destination arrival, or full or
            part cancellations). Future scheduled trains and in-progress
            services are excluded until they finish or are cancelled so they do
            not dilute rates.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">
              Direct journey durations &amp; formations:
            </strong>{" "}
            Average journey times include only completed, non-part-cancelled
            end-to-end runs, excluding curtailed journeys and implausible feed
            outliers. Train formation figures (carriage counts, seats, and
            lengths) are validated against physical class limits to reject
            duplicate-allocation artefacts and Darwin length-only overrides.
            Multi-length fleets list their distinct observed carriage
            configurations and verbatim Network Rail Consist seating counts
            (fixed passenger seats reported per vehicle in RAVERS/GEMINI;
            partially populated vehicle records that fall below physical class
            minimums are suppressed rather than displayed understated). Raw
            WebGemini defect log entries are deduplicated across class-matched
            consist allocations, though operators vary in whether historical
            backlog items are marked closed.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">
              National Rail scope &amp; minimum sample thresholds:
            </strong>{" "}
            Non-National-Rail metro/urban networks (London Underground, Tyne and
            Wear Metro), international services (Eurostar), tram-train, and
            heritage services are excluded from National Rail punctuality and
            Delay Repay rankings. Operator and rolling stock leaderboards flag
            and separate low-sample entries so small single-day counts do not
            distort top rankings.
          </li>
        </ul>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">
          3. Metric Definitions &amp; Comparison with ORR
        </h2>
        <dl className="max-w-[68ch] space-y-4 text-sm text-[var(--text-muted)]">
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              Live Passenger Loading %
            </dt>
            <dd>
              Displayed verbatim when operators supply live carriage or
              whole-train loading telemetry (such as Elizabeth line, Thameslink,
              Southern, Great Northern, Gatwick Express, GWR, Southeastern,
              WMR/LNR, Chiltern Railways, and London Overground). Active live
              readings are rendered in green / solid live capacity fills so they
              stand apart from typical baselines.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              Historical &amp; Typical Crowding Baselines
            </dt>
            <dd>
              Built from calendar-aware profiles combining Rail Data Marketplace
              historical passenger loading datasets (including Elizabeth line
              Class 345 and South Western Railway), TfL NUMBAT station flows,
              and raily&apos;s rolling 90-day observed loading rollups. Typical
              and past observed bars use muted monochrome or diagonally striped
              fills so live sensor readings are never confused with historical
              patterns. Routes and operators without live or historical loading
              data are never fabricated.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              Public Performance Measure (PPM)
            </dt>
            <dd>
              Percentage of concluded services completing their full planned
              route and arriving at their final destination{" "}
              <strong className="text-[var(--text-primary)]">
                within 5 minutes
              </strong>{" "}
              (less than 5 minutes late) for London &amp; South East, Regional,
              Scotland (ScotRail), and Wales (TfW) operators, or{" "}
              <strong className="text-[var(--text-primary)]">
                within 10 minutes
              </strong>{" "}
              (less than 10 minutes late) for Long Distance operators (Avanti
              West Coast, LNER, CrossCountry, East Midlands Railway, Great
              Western Railway, TransPennine Express, Caledonian Sleeper, Grand
              Central, Hull Trains, and Lumo). Multi-sector operators (such as
              GWR and EMR) are evaluated at their Long Distance threshold. Full
              and part cancellations both count as PPM failures.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              Within 3 Minutes &amp; Within 1 Minute (Destination)
            </dt>
            <dd>
              Share of concluded services arriving at their final destination
              less than 3 minutes late (&le; 2 minutes under ORR whole-minute
              truncation, i.e. under 2m 59s) or on time / under 1 minute late
              (&le; 0 minutes) without full or part cancellation.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              Cancellations
            </dt>
            <dd>
              Follows the Office of Rail and Road (ORR) Cancellations Score
              weighting: full cancellations (including trains cancelled across
              more than 50% of their scheduled calling points) count as 1, and
              shorter part-cancelled services (skipping or terminating short of
              scheduled stops) count as 0.5, divided by concluded services. Full
              and part cancellation counts are also displayed separately.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              How Raily Compares with Official ORR Statistics
            </dt>
            <dd>
              raily.co.uk provides near-real-time analytics from National Rail
              Darwin, where public timings are rounded to the whole minute and
              measured at the final destination (rather than ORR&apos;s
              retrospective quarterly TRUST releases, which use sub-minute
              timings across every scheduled intermediate stop for Time to 3 and
              On Time). Multi-sector operators (GWR and EMR) are evaluated at
              the &lt;10m Long Distance PPM threshold across all routes rather
              than split by service group; Greater Thameslink Railway (DFTO,
              rebranded 31 May 2026) is shown by passenger brand (Thameslink,
              Southern, Great Northern, Gatwick Express) and Island Line is
              shown separately from South Western Railway. Elizabeth line
              core-only Paddington ↔ Abbey Wood shuttles run under TfL CBTC
              signalling and have partial schedule publication in Darwin
              PushPort compared with ORR totals. Cancelled services without an
              actual arrival are gated by scheduled arrival time so intraday
              &ldquo;Today&rdquo; cohorts match completed arrivals, though
              single-day snapshots will still show wider variance than ORR
              quarterly releases.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              Delay Repay &amp; Compensation Eligibility
            </dt>
            <dd>
              Tracks 15+, 30+, and 60+ minute delays and full cancellations on
              concluded or departed services, matching each service against its
              operator&apos;s published Delay Repay or compensation threshold (15
              min for Avanti, GWR, SWR, Southeastern, Southern, Thameslink, Great
              Northern, Gatwick Express, Northern, TPE, EMR, Greater Anglia,
              Chiltern, c2c, West Midlands Trains WMR/LNR, TfW, and Heathrow
              Express; 30 min for LNER, CrossCountry, ScotRail, Hull Trains,
              Lumo, Caledonian Sleeper, Elizabeth line and London Overground via
              TfL Service Delay Refunds, and Merseyrail under its Passenger&apos;s
              Charter; 60 min for Grand Central). Destination curtailments and
              full cancellations qualify, whereas skipped intermediate stops
              alone are not automatically marked as claimable across the full
              route. Future pre-cancelled services are not marked as claimable
              before departure, as advance timetable changes follow operator
              refund and rebooking rules.
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-[var(--text-primary)]">
              Data Retention
            </dt>
            <dd>
              Detailed per-stop timings, observed loading readings, and train
              formation records are retained for 90 days; daily route, operator,
              station, fleet, and service-run summaries are retained longer
              term.
            </dd>
          </div>
        </dl>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">4. Open Data Attribution</h2>
        <div className="max-w-[68ch] space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
          <p>
            Contains Network Rail Passenger Train Allocation and Consist data
            licensed under the{" "}
            <a
              href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
            >
              Open Government Licence v3.0 (OGL3)
            </a>
            .
          </p>
          <p>
            Powered by National Rail Enquiries — real-time train running,
            schedule, and loading information is sourced from National Rail
            Darwin (Rail Delivery Group) via the Rail Data Marketplace.
          </p>
          <p>
            Powered by TfL Open Data; contains OS data &copy; Crown copyright
            and database rights 2016 (TfL NUMBAT station crowding flows).
          </p>
        </div>
      </section>
    </div>
  );
}
