import type { Metadata } from "next";
import Link from "next/link";
import { buildSocialMetadata } from "@/lib/seo";

const PRIVACY_TITLE = "Privacy Policy";
const PRIVACY_DESCRIPTION =
  "Privacy Policy for raily.co.uk covering public UK rail crowding and reliability statistics, browser storage, functional cookies, analytics, and Google AdSense advertising.";

export const metadata: Metadata = {
  title: PRIVACY_TITLE,
  description: PRIVACY_DESCRIPTION,
  alternates: { canonical: "/privacy" },
  ...buildSocialMetadata({
    title: PRIVACY_TITLE,
    description: PRIVACY_DESCRIPTION,
    url: "/privacy",
  }),
};

export default function PrivacyPolicyPage() {
  return (
    <article className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <header className="space-y-2 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
          Privacy Policy
        </h1>
        <p className="text-xs text-[var(--text-muted)]">
          Effective date: December 23, 2026
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="font-serif text-lg font-semibold">1. Overview</h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          <strong className="text-[var(--text-primary)]">raily.co.uk</strong>{" "}
          publishes free, public Great Britain live and historical train and
          carriage crowding, station busyness, and rail reliability statistics
          sourced from National Rail Darwin, Network Rail Consist, Rail Data
          Marketplace, and TfL Open Data. We do not require you to create an
          account, log in, or provide personal contact details to use the site.
        </p>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">
          2. Browser Storage &amp; Functional Cookies
        </h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          We use browser <code>localStorage</code> and strictly functional
          first-party cookies solely to preserve your preferences and render
          your saved commute without an account. They are never tied to a user
          identity or used for cross-site profiling:
        </p>
        <ul className="max-w-[68ch] list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--text-muted)]">
          <li>
            <strong className="text-[var(--text-primary)]">Theme preference:</strong>{" "}
            <code>color-scheme</code> in <code>localStorage</code> to remember
            your light or dark mode choice.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Saved commute &amp; recent visits:</strong>{" "}
            <code>raily_trips</code>, <code>raily_frecency</code>,{" "}
            <code>raily_selected_corridor</code>, and{" "}
            <code>raily_home_commute</code> first-party cookies and{" "}
            <code>localStorage</code> entries so your pinned services, favourite
            corridors, and visit ranking stay available across page loads.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">City scope filter:</strong>{" "}
            <code>raily_city</code> cookie and <code>localStorage</code> entry
            to remember the UK city selected in the header.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Random Ride preferences:</strong>{" "}
            <code>raily_random_ride_*</code> keys in <code>localStorage</code>{" "}
            for animation speed, sound mute state, and recent roll history.
          </li>
        </ul>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">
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
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            Google Ads Settings
          </a>{" "}
          or{" "}
          <a
            href="https://optout.aboutads.info"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            aboutads.info
          </a>
          .
        </p>
      </section>

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">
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

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
        <h2 className="font-serif text-lg font-semibold">5. Changes &amp; Contact</h2>
        <p className="max-w-[68ch] text-sm leading-relaxed text-[var(--text-muted)]">
          We may update this Privacy Policy from time to time by updating the
          effective date at the top of this page. For privacy questions, contact{" "}
          <a
            href="mailto:contact@raily.co.uk"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 hover:opacity-75"
          >
            contact@raily.co.uk
          </a>
          .
        </p>
      </section>

      <div className="border-t border-[var(--border-subtle)] pt-5">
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
