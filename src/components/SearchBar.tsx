"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { Search, X } from "lucide-react";
import type { SearchResultItem } from "@/lib/queries/search";
import { OperatorLogo } from "./OperatorLogo";

export function SearchBar({
  placeholder = "Search routes, stations (e.g. Paddington or PAD), operators, or train classes...",
  compact = false,
}: {
  placeholder?: string;
  compact?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const listId = useId();

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal },
        );
        if (res.ok) {
          const data = (await res.json()) as { results?: SearchResultItem[] };
          setResults(data.results ?? []);
          setOpen(true);
        }
      } catch {
        // Ignore aborts
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <div className={compact ? "relative w-full max-w-xl" : "relative w-full max-w-2xl"}>
      <div className="relative flex items-center">
        <Search
          className={`pointer-events-none absolute ${compact ? "left-3.5" : "left-4"} h-4 w-4 text-[var(--text-muted)]`}
          aria-hidden="true"
        />
        <input
          type="search"
          role="combobox"
          aria-autocomplete="list"
          value={query}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => {
            const nextVal = e.target.value;
            setQuery(nextVal);
            if (nextVal.trim().length < 2) {
              setResults([]);
              setLoading(false);
              setOpen(false);
            } else if (!open) {
              setOpen(true);
            }
          }}
          onFocus={() => {
            if (results.length > 0) setOpen(true);
          }}
          onBlur={() => {
            setTimeout(() => setOpen(false), 160);
          }}
          aria-label="Search routes, stations, operators, and trains"
          aria-controls={listId}
          aria-expanded={open && results.length > 0}
          placeholder={placeholder}
          className={`${
            compact
              ? "min-h-11 rounded-[3px] bg-[var(--bg-page)] pl-10 pr-10 text-base sm:text-xs"
              : "h-12 rounded-[3px] bg-[var(--bg-surface)] pl-11 pr-10 text-base shadow-xs sm:text-sm"
          } w-full border border-[var(--border-control)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--rail-blue)] focus:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)]`}
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResults([]);
              setLoading(false);
              setOpen(false);
            }}
            aria-label="Clear search"
            className="absolute right-1.5 inline-flex h-9 w-9 items-center justify-center rounded-[2px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--rail-blue)] sm:h-8 sm:w-8"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {open && query.trim().length >= 2 && (
        <div
          id={listId}
          role="region"
          aria-label="Search results"
          className={`absolute left-0 right-0 ${compact ? "top-12" : "top-14"} z-40 overflow-hidden rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--rail-blue)] bg-[var(--bg-surface)] shadow-lg`}
        >
          {loading && results.length === 0 ? (
            <div className="px-4 py-3 text-xs text-[var(--text-muted)]">
              Searching UK rail index...
            </div>
          ) : results.length === 0 ? (
            <div className="px-4 py-3 text-xs text-[var(--text-muted)]">
              No matching routes, stations, operators, or services found.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {results.map((item, idx) => (
                <li key={`${item.href}-${idx}`}>
                  <Link
                    href={item.href}
                    className="flex items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-subtle)]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {item.tocCode ? (
                        <OperatorLogo tocCode={item.tocCode} size="xs" />
                      ) : null}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                          {item.title}
                        </p>
                        <p className="truncate text-xs text-[var(--text-muted)]">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      {item.kind}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
