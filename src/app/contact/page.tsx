import type { Metadata } from "next";
import Link from "next/link";
import { buildSocialMetadata } from "@/lib/seo";

const CONTACT_TITLE = "Contact Us";
const CONTACT_DESCRIPTION =
  "Contact raily.co.uk for station or data corrections, methodology questions, feedback, or privacy inquiries.";

export const metadata: Metadata = {
  title: CONTACT_TITLE,
  description: CONTACT_DESCRIPTION,
  alternates: { canonical: "/contact" },
  ...buildSocialMetadata({
    title: CONTACT_TITLE,
    description: CONTACT_DESCRIPTION,
    url: "/contact",
  }),
};

export default function ContactPage() {
  return (
    <article className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <header className="space-y-2 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
          Contact Us
        </h1>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          Get in touch with the team behind raily.co.uk for data corrections,
          feature suggestions, technical issues, or privacy queries.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-semibold">Email</h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          You can reach us directly by email at{" "}
          <a
            href="mailto:contact@raily.co.uk"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            contact@raily.co.uk
          </a>
          . We aim to respond to all genuine inquiries within 2–3 business days.
        </p>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">
          What to Include for Data or Station Reports
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          Because raily.co.uk ingests live feeds from National Rail Darwin,
          Network Rail Consist, and historical crowding datasets, occasional
          upstream anomalies or station mapping edge cases can occur. When
          reporting an issue, please include:
        </p>
        <ul className="max-w-[68ch] list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--text-muted)]">
          <li>The page URL or route/station name affected</li>
          <li>The service date, scheduled departure time, or headcode/RID if known</li>
          <li>What looked unexpected compared with the station or operator board</li>
        </ul>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">
          Delay Repay Claims &amp; Tickets
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          raily.co.uk is an independent Great Britain rail crowding and
          statistics reference site—we are{" "}
          <strong className="text-[var(--text-primary)]">
            not a train operating company
          </strong>{" "}
          and cannot process Delay Repay claims, issue refunds, or amend tickets.
          To submit a claim, check your service in our{" "}
          <Link
            href="/delay-repay"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            Delay Repay Checker
          </Link>{" "}
          and use the direct link to your train operator&apos;s official claim
          portal.
        </p>
      </section>

      <div className="flex flex-wrap gap-5 border-t border-[var(--border-subtle)] pt-5 text-xs font-medium text-[var(--text-muted)]">
        <Link href="/about" className="underline underline-offset-4 hover:text-[var(--text-primary)]">
          About &amp; Methodology
        </Link>
        <Link href="/privacy" className="underline underline-offset-4 hover:text-[var(--text-primary)]">
          Privacy Policy
        </Link>
        <Link href="/terms" className="underline underline-offset-4 hover:text-[var(--text-primary)]">
          Terms of Use
        </Link>
      </div>
    </article>
  );
}
