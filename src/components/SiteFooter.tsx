import Link from "next/link";
import { RailyLogo } from "./RailyLogo";

export function SiteFooter() {
  return (
    <footer className="mt-12 border-t-2 border-[var(--border-strong)] bg-[var(--bg-surface)] pb-[env(safe-area-inset-bottom,0px)] sm:mt-20">
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm text-[var(--text-primary)]">
            <Link
              href="/"
              aria-label="raily.co.uk — Home"
              className="inline-flex shrink-0 items-center rounded-[2px] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--rail-blue)]"
            >
              <RailyLogo variant="full" size="sm" decorative />
            </Link>
            <span
              className="h-3.5 w-px bg-[var(--border-subtle)]"
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-[var(--text-muted)]">
              Independent UK Rail Performance Archive
            </span>
          </div>
          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-medium text-[var(--text-muted)]"
          >
            <Link href="/delays" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Delays
            </Link>
            <Link
              href="/cancellations"
              className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0"
            >
              Cancellations
            </Link>
            <Link
              href="/delay-repay"
              className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0"
            >
              Delay Repay
            </Link>
            <Link href="/trains" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Fleet &amp; Trains
            </Link>
            <Link
              href="/random-ride"
              className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0"
            >
              Random Ride
            </Link>
            <Link href="/about" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Methodology &amp; Licences
            </Link>
            <Link href="/privacy" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Privacy Policy
            </Link>
            <a
              href="mailto:contact@raily.co.uk"
              className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0"
            >
              Contact
            </a>
          </nav>
        </div>

        <div className="max-w-3xl space-y-2 border-t border-[var(--border-subtle)] pt-4 text-xs leading-relaxed text-[var(--text-muted)]">
          <p>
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
            .
          </p>
          <p>
            Powered by National Rail Enquiries (Darwin PushPort v18, provided by
            Rail Delivery Group via the Rail Data Marketplace). Figures are
            computed directly from the live feeds.
          </p>
        </div>
      </div>
    </footer>
  );
}
