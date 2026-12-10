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
    </div>
  );
}
