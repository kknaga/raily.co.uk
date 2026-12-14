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
    <article className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:space-y-8 sm:px-6 sm:py-12">
      <header className="space-y-2 border-b-2 border-[var(--border-strong)] pb-5">
        <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
          Terms of Use &amp; Data Disclaimer
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Effective date: December 14, 2026
        </p>
      </header>

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">
          1. Informational Purpose Only
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          raily.co.uk provides public Great Britain rail timetable, live running,
          punctuality, rolling stock formation, and Delay Repay reference data for
          general informational purposes. While we apply validation checks
          (documented on our{" "}
          <Link
            href="/about"
            className="font-medium text-[var(--rail-blue)] underline underline-offset-4 hover:opacity-80"
          >
            About &amp; Methodology
          </Link>{" "}
          page), live rail feeds are subject to upstream delays, gaps, or late
          operator amendments. Always confirm critical travel connections at the
          station or with your train operator before travelling.
        </p>
      </section>

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">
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

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">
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

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">
          4. Acceptable Use
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          You may browse, share, and cite statistics from raily.co.uk for
          personal, journalistic, or research purposes with attribution. Automated
          scraping, bulk harvesting, or excessive requests that degrade service
          availability for other passengers are prohibited.
        </p>
      </section>

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">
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
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-80"
          >
            Open Government Licence v3.0 (OGL3)
          </a>
          . Original editorial guides, summaries, interface design, and derived
          analytics are copyright raily.co.uk.
        </p>
      </section>

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">6. Contact</h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          Questions about these terms can be directed via our{" "}
          <Link
            href="/contact"
            className="font-medium text-[var(--rail-blue)] underline underline-offset-4 hover:opacity-80"
          >
            Contact page
          </Link>{" "}
          or by emailing{" "}
          <a
            href="mailto:contact@raily.co.uk"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-80"
          >
            contact@raily.co.uk
          </a>
          .
        </p>
      </section>
    </article>
  );
}
