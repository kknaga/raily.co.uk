import Link from "next/link";
import { FeedbackTriggerButton } from "./FeedbackWidget";
import { RailyLogo } from "./RailyLogo";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-[var(--border-subtle)] bg-transparent pb-[env(safe-area-inset-bottom,0px)]">
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/"
            aria-label="raily.co.uk"
            className="inline-flex shrink-0 items-center rounded-[2px] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--train-ink)]"
          >
            <RailyLogo variant="full" size="sm" decorative />
          </Link>

          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-medium text-[var(--text-muted)]"
          >
            <Link href="/crowding" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Crowding
            </Link>
            <Link href="/stats" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Stats
            </Link>
            <Link href="/delay-repay" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Delay Repay
            </Link>
            <Link href="/reliability" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Reliability
            </Link>
            <Link href="/trains" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Trains
            </Link>
            <Link href="/guides" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Guides
            </Link>
            <Link href="/random-ride" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Random Ride
            </Link>
            <Link href="/about" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              About
            </Link>
            <Link href="/contact" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Contact
            </Link>
            <Link href="/privacy" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Privacy
            </Link>
            <Link href="/terms" className="inline-flex min-h-9 items-center hover:text-[var(--text-primary)] sm:min-h-0">
              Terms
            </Link>
            <FeedbackTriggerButton
              label="Feedback"
              ariaLabel="Send feedback"
              className="inline-flex min-h-11 cursor-pointer items-center hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:min-h-0"
            />
          </nav>
        </div>

        <div className="max-w-3xl space-y-1.5 border-t border-[var(--border-subtle)] pt-4 text-xs leading-relaxed text-[var(--text-muted)]">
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
            Rail Delivery Group via the Rail Data Marketplace).
          </p>
        </div>
      </div>
    </footer>
  );
}
