import type { Metadata } from "next";
import Link from "next/link";
import { buildSocialMetadata } from "@/lib/seo";

const TERMS_TITLE = "Terms of Use & Data Disclaimer";
const TERMS_DESCRIPTION =
  "Terms of use, data accuracy disclaimers, Delay Repay guidance notice, and open data attributions for raily.co.uk.";

export const metadata: Metadata = {
  title: TERMS_TITLE,
  description: TERMS_DESCRIPTION,
  alternates: { canonical: "/terms" },
  ...buildSocialMetadata({
    title: TERMS_TITLE,
    description: TERMS_DESCRIPTION,
    url: "/terms",
  }),
};

export default function TermsPage() {
  return (
    <article className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <header className="space-y-2 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
          Terms of Use &amp; Data Disclaimer
        </h1>
        <p className="text-xs text-[var(--text-muted)]">
          Effective date: December 23, 2026
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-semibold">
          1. Informational Purpose Only
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          raily.co.uk provides public Great Britain live and historical train
          and carriage crowding, station busyness, timetable, live running,
          punctuality, rolling stock formation, and Delay Repay reference data
          for general informational purposes. While we apply validation checks
          (documented on our{" "}
          <Link
            href="/about"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            About &amp; Methodology
          </Link>{" "}
          page), live rail feeds are subject to upstream delays, gaps, or late
          operator amendments. Always confirm critical travel connections at the
          station or with your train operator before travelling.
        </p>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">
          2. Delay Repay &amp; Compensation Decisions
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          Eligibility indicators and estimated refund tiers shown on raily.co.uk
          are based on recorded arrival times and standard National Rail
          compensation thresholds. Final Delay Repay, Charter, or TfL Service
          Delay Refund decisions rest solely with the relevant train operating
          company under your ticket terms and the National Rail Conditions of
          Travel.
        </p>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">
          3. No Warranty &amp; Limitation of Liability
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          The site and all underlying statistics are provided &ldquo;as is&rdquo;
          and &ldquo;as available&rdquo; without warranties of any kind, either
          express or implied, including fitness for a particular purpose or
          uninterrupted availability. To the fullest extent permitted by law,
          raily.co.uk is not liable for missed connections, travel disruption, or
          financial loss arising from reliance on data published on this website.
        </p>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">4. Acceptable Use</h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          You may browse, share, and cite statistics from raily.co.uk for
          personal, journalistic, or research purposes with attribution. Automated
          scraping, bulk harvesting, or excessive requests that degrade service
          availability for other passengers are prohibited.
        </p>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">
          5. Intellectual Property &amp; Open Data Licences
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          Real-time train running, schedule, and loading information is powered
          by National Rail Enquiries (Darwin PushPort v18, provided by Rail
          Delivery Group via the Rail Data Marketplace). Rolling stock allocation
          and consist data is sourced from Network Rail under the{" "}
          <a
            href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            Open Government Licence v3.0 (OGL3)
          </a>
          . Station crowding flows are powered by TfL Open Data (NUMBAT) and
          contain OS data &copy; Crown copyright and database rights 2016.
          Original editorial guides, summaries, interface design, and derived
          analytics are copyright raily.co.uk.
        </p>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">6. Contact</h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          Questions about these terms can be directed via our{" "}
          <Link
            href="/contact"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            Contact page
          </Link>{" "}
          or by emailing{" "}
          <a
            href="mailto:contact@raily.co.uk"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            contact@raily.co.uk
          </a>
          .
        </p>
      </section>
    </article>
  );
}
