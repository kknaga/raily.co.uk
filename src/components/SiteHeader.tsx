import Link from "next/link";
import { Dices } from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";

const NAV_ITEMS: Array<{ href: string; label: string; isFun?: boolean }> = [
  { href: "/delays", label: "Delays" },
  { href: "/cancellations", label: "Cancellations" },
  { href: "/delay-repay", label: "Delay Repay" },
  { href: "/operators", label: "Operators" },
  { href: "/journeys", label: "Journeys" },
  { href: "/trains", label: "Trains" },
  { href: "/crowding", label: "Crowding" },
  { href: "/stations", label: "Stations" },
  { href: "/random-ride", label: "Random Ride", isFun: true },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 backdrop-blur-md">
      <div className="mx-auto flex h-15 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-5">
          <Link
            href="/"
            className="inline-flex shrink-0 items-center gap-2.5 text-[var(--text-primary)] transition-opacity hover:opacity-80"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.svg"
              alt="raily.co.uk"
              width={28}
              height={28}
              className="h-7 w-7 shrink-0"
            />
            <span className="font-brand text-[18px] font-bold tracking-[-0.03em]">
              raily
              <span className="text-[#003875] dark:text-[#60A5FA]">.co.uk</span>
            </span>
          </Link>

          <nav
            aria-label="Primary"
            className="hidden items-center gap-0.5 lg:flex"
          >
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-medium transition-colors ${
                  item.isFun
                    ? "text-[#003875] hover:bg-[#003875]/10 dark:text-[#60A5FA] dark:hover:bg-[#60A5FA]/12"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                {item.isFun ? (
                  <Dices className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : null}
                <span>{item.label}</span>
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <ThemeToggle />
        </div>
      </div>

      {/* Mobile horizontal nav */}
      <nav
        aria-label="Sections"
        className="flex items-center gap-1 overflow-x-auto border-t border-[var(--border-subtle)] px-4 py-2 lg:hidden"
      >
        {NAV_ITEMS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              item.isFun
                ? "text-[#003875] hover:bg-[#003875]/10 dark:text-[#60A5FA] dark:hover:bg-[#60A5FA]/12"
                : "text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            }`}
          >
            {item.isFun ? (
              <Dices className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : null}
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
    </header>
  );
}
