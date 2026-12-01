import Link from "next/link";
import { RailyLogo } from "./RailyLogo";

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm text-[var(--text-primary)]">
            <Link
              href="/"
              aria-label="raily.co.uk — Home"
              className="inline-flex shrink-0 items-center rounded-md transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--rail-blue)]"
            >
              <RailyLogo variant="full" size="sm" decorative />
            </Link>
            <span
              className="h-3.5 w-px bg-[var(--border-subtle)]"
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-[var(--text-muted)]">
              UK Rail Statistics
            </span>
          </div>
          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-[var(--text-muted)]"
          >
            <Link href="/delays" className="hover:text-[var(--text-primary)]">
              Delays
            </Link>
            <Link
              href="/cancellations"
              className="hover:text-[var(--text-primary)]"
            >
              Cancellations
            </Link>
            <Link
              href="/delay-repay"
              className="hover:text-[var(--text-primary)]"
            >
              Delay Repay
            </Link>
            <Link href="/trains" className="hover:text-[var(--text-primary)]">
              Fleet &amp; Trains
            </Link>
            <Link
              href="/random-ride"
              className="hover:text-[var(--text-primary)]"
            >
              Random Ride
            </Link>
            <Link href="/about" className="hover:text-[var(--text-primary)]">
              Methodology &amp; Licences
            </Link>
            <Link href="/privacy" className="hover:text-[var(--text-primary)]">
              Privacy Policy
            </Link>
          </nav>
        </div>

        <div className="space-y-2 text-xs leading-relaxed text-[var(--text-muted)]">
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
            Real-time timetable, running, and loading data comes from National
            Rail Darwin PushPort (v18), provided by Rail Delivery Group via the
            Rail Data Marketplace. Figures are computed directly from the live
            feeds.
          </p>
        </div>
      </div>
    </footer>
  );
}
