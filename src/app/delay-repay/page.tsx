import type { Metadata } from "next";
import Link from "next/link";
import { DelayRepayChecker } from "@/components/DelayRepayChecker";
import { OperatorLogo } from "@/components/OperatorLogo";
import type { StationOption } from "@/components/StationCombobox";
import { getJourneyLookup } from "@/lib/queries/journey";
import { parseDateParam } from "@/lib/rail/cadence";
import type { TicketType } from "@/lib/rail/intelligence";
import { getCanonicalOperators } from "@/lib/rail/operators";
import { resolveStationFromQuery } from "@/lib/rail/stations";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const DELAY_REPAY_TITLE = "Delay Repay Checker & Operator Thresholds";
const DELAY_REPAY_DESCRIPTION =
  "Check direct UK trains for Delay Repay eligibility, arrival delay minutes, refund percentages, and operator claim portals.";

export const metadata: Metadata = {
  title: DELAY_REPAY_TITLE,
  description: DELAY_REPAY_DESCRIPTION,
  alternates: { canonical: "/delay-repay" },
  ...buildSocialMetadata({
    title: DELAY_REPAY_TITLE,
    description: DELAY_REPAY_DESCRIPTION,
    url: "/delay-repay",
  }),
};

const POPULAR_STATIONS: StationOption[] = [
  { code: "PAD", name: "London Paddington", crs: "PAD" },
  { code: "EUS", name: "London Euston", crs: "EUS" },
  { code: "WAT", name: "London Waterloo", crs: "WAT" },
  { code: "KGX", name: "London King's Cross", crs: "KGX" },
  { code: "BHM", name: "Birmingham New Street", crs: "BHM" },
  { code: "MAN", name: "Manchester Piccadilly", crs: "MAN" },
];

export default async function DelayRepayPage({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string;
    to?: string;
    date?: string;
    fare?: string;
    ticket?: string;
  }>;
}) {
  const {
    from: rawFrom = "",
    to: rawTo = "",
    date: rawDate = "",
    fare: rawFare = "",
    ticket: rawTicket = "",
  } = await searchParams;

  const validDate = parseDateParam(rawDate);
  const ticketType: TicketType = rawTicket === "return" ? "return" : "single";
  const fromPre = rawFrom.trim() ? resolveStationFromQuery(rawFrom) : null;
  const toPre = rawTo.trim() ? resolveStationFromQuery(rawTo) : null;

  const lookup =
    rawFrom.trim() && rawTo.trim()
      ? await getJourneyLookup({
          fromQuery: rawFrom,
          toQuery: rawTo,
          date: validDate ?? undefined,
          mode: "day",
        })
      : null;

  const isSameStation =
    lookup != null &&
    lookup.from.code.toUpperCase() === lookup.to.code.toUpperCase();

  const operators = getCanonicalOperators();

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
        Delay Repay Checker
      </h1>

      <DelayRepayChecker
        key={`${rawFrom}-${rawTo}-${validDate ?? ""}`}
        initialFrom={
          fromPre
            ? {
                code: fromPre.crs ?? fromPre.tiploc,
                name: fromPre.name,
                crs: fromPre.crs,
              }
            : null
        }
        initialTo={
          toPre
            ? {
                code: toPre.crs ?? toPre.tiploc,
                name: toPre.name,
                crs: toPre.crs,
              }
            : null
        }
        initialDate={validDate ?? ""}
        initialFare={rawFare}
        initialTicketType={ticketType}
        popularStations={POPULAR_STATIONS}
        lookup={lookup && !isSameStation ? lookup : null}
      />

      <section className="space-y-4">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          Operator Thresholds
        </h2>
        <div className="overflow-x-auto rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 text-xs font-semibold text-[var(--text-muted)]">
                <th className="px-4 py-2.5">Operator</th>
                <th className="px-4 py-2.5">Scheme</th>
                <th className="px-4 py-2.5">Threshold</th>
                <th className="px-4 py-2.5 text-right">Portal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {operators.map((op) => (
                <tr key={op.code} className="hover:bg-[var(--bg-subtle)]/35">
                  <td className="px-4 py-2.5">
                    <Link
                      href={`/operator/${op.code}`}
                      className="inline-flex items-center gap-2.5 font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline"
                    >
                      <OperatorLogo tocCode={op.code} size="xs" />
                      <span>{op.name}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-[var(--text-muted)]">
                    {op.compensationScheme}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs tabular-nums">
                    {op.delayRepayMin}m+
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <a
                      href={op.claimUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium text-[var(--rail-blue)] hover:underline"
                    >
                      Claim →
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-4 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-xl font-semibold tracking-tight">
            How UK Delay Repay Works
          </h2>
          <Link
            href="/guides/delay-repay-complete-guide"
            className="text-xs font-semibold text-[var(--rail-blue)] hover:underline"
          >
            Read complete Delay Repay guide →
          </Link>
        </div>

        <div className="grid gap-6 text-sm leading-relaxed text-[var(--text-muted)] md:grid-cols-2">
          <div className="space-y-3">
            <h3 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Refund Tiers &amp; Arrival Thresholds
            </h3>
            <p>
              Compensation is measured by how many minutes late you arrive at
              your final destination compared with the scheduled timetable,
              regardless of whether the disruption was caused by infrastructure,
              train crew, or severe weather.
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong className="text-[var(--text-primary)]">15–29 mins</strong>{" "}
                (Delay Repay 15 operators): 25% of single fare (12.5% of return).
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">30–59 mins</strong>:
                50% of single fare (25% of return).
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">60–119 mins</strong>:
                100% of single fare (50% of return).
              </li>
              <li>
                <strong className="text-[var(--text-primary)]">120+ mins</strong>:
                100% of full return ticket (both directions).
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Claim Window, Split Tickets &amp; Missed Connections
            </h3>
            <p>
              Most National Rail operators require claims within{" "}
              <strong className="text-[var(--text-primary)]">28 days</strong> of
              travel. Retain your e-ticket PDF, booking confirmation, or a
              clear photo of paper tickets until your payout is confirmed.
            </p>
            <p>
              If you used split tickets or connected across multiple operators
              and missed an onward train due to an initial delay, submit a single
              claim to the operator that caused the first delay and attach all
              tickets for the through journey. Use the checker above to verify
              confirmed National Rail Darwin arrival times before submitting.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
