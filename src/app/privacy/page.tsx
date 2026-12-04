import type { Metadata } from "next";
import Link from "next/link";
import { buildSocialMetadata } from "@/lib/seo";

const PRIVACY_TITLE = "Privacy Policy";
const PRIVACY_DESCRIPTION =
  "Privacy Policy for raily.co.uk covering public UK rail statistics, browser storage, cookies, analytics, and Google AdSense advertising.";

export const metadata: Metadata = {
  title: PRIVACY_TITLE,
  description: PRIVACY_DESCRIPTION,
  robots: { index: false, follow: true },
  alternates: { canonical: "/privacy" },
  ...buildSocialMetadata({
    title: PRIVACY_TITLE,
    description: PRIVACY_DESCRIPTION,
    url: "/privacy",
  }),
};

export default function PrivacyPolicyPage() {
  return (
    <article className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:space-y-8 sm:px-6 sm:py-12">
      <header className="space-y-2 border-b-2 border-[var(--border-strong)] pb-5">
        <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
          Privacy Policy
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Effective date: December 4, 2026
        </p>
      </header>

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">1. Overview</h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          <strong className="text-[var(--text-primary)]">raily.co.uk</strong>{" "}
          publishes free, public Great Britain rail performance statistics
          sourced from official National Rail Darwin and Network Rail Consist
          feeds. We do not require you to create an account, log in, or provide
          personal contact details to use the site.
        </p>
      </section>

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">
          2. Browser Storage &amp; Preferences
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          We use browser <code>localStorage</code> only to remember your manual
          light or dark theme preference (<code>color-scheme</code>).
        </p>
      </section>

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">
          3. Analytics, Advertising &amp; Cookies
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          We use{" "}
          <strong className="text-[var(--text-primary)]">
            Google Tag Manager
          </strong>{" "}
          for site measurement and{" "}
          <strong className="text-[var(--text-primary)]">Google AdSense</strong>{" "}
          (and authorized Google advertising partners) to serve advertisements
          on raily.co.uk.
        </p>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          Third-party vendors, including Google, may use cookies or similar
          technologies to serve ads based on your prior visits to this website
          or other websites, measure ad performance, and gather aggregated
          traffic statistics. You can manage or opt out of personalized
          advertising by visiting{" "}
          <a
            href="https://adssettings.google.com"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-80"
          >
            Google Ads Settings
          </a>{" "}
          or{" "}
          <a
            href="https://optout.aboutads.info"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-80"
          >
            aboutads.info
          </a>
          .
        </p>
      </section>

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">
          4. Infrastructure &amp; Server Logs
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          Traffic to raily.co.uk passes through Cloudflare and our hosting
          infrastructure, which may temporarily process standard technical
          request metadata (such as IP addresses, user-agent headers, and
          timestamps) for security, DDoS mitigation, rate limiting, and
          operational diagnostics.
        </p>
      </section>

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7">
        <h2 className="font-serif text-xl font-semibold">5. Changes &amp; Contact</h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          We may update this Privacy Policy from time to time by updating the
          effective date at the top of this page. For privacy questions, contact{" "}
          <a
            href="mailto:contact@raily.co.uk"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-80"
          >
            contact@raily.co.uk
          </a>
          .
        </p>
      </section>

      <div>
        <Link
          href="/"
          className="text-xs font-medium text-[var(--text-muted)] underline underline-offset-4 hover:text-[var(--text-primary)]"
        >
          Back to homepage
        </Link>
      </div>
    </article>
  );
}
