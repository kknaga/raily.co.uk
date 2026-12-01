"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { MapPin, X } from "lucide-react";

export interface StationOption {
  code: string;
  name: string;
  crs: string | null;
}

interface StationComboboxProps {
  id?: string;
  name: string;
  label: string;
  placeholder?: string;
  value: StationOption | null;
  query: string;
  onQueryChange: (nextQuery: string) => void;
  onSelect: (station: StationOption | null) => void;
  popularStations?: StationOption[];
  error?: string | null;
  enterKeyHint?: "next" | "search" | "go" | "done";
  inputRef?: RefObject<HTMLInputElement | null>;
  required?: boolean;
  compact?: boolean;
}

export function StationCombobox({
  id,
  name,
  label,
  placeholder = "Station name or 3-letter code",
  value,
  query,
  onQueryChange,
  onSelect,
  popularStations = [],
  error = null,
  enterKeyHint = "search",
  inputRef,
  required = false,
  compact = false,
}: StationComboboxProps) {
  const generatedId = useId();
  const inputId = id ?? `${generatedId}-input`;
  const listboxId = `${generatedId}-listbox`;
  const errorId = `${generatedId}-error`;
  const localRef = useRef<HTMLInputElement>(null);
  const resolvedRef = inputRef ?? localRef;

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<StationOption[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmed = query.trim();
  const isShowingPopular = trimmed.length < 2 && popularStations.length > 0;
  const displayOptions = isShowingPopular ? popularStations.slice(0, 6) : results;
  const showDropdown =
    open && (isShowingPopular || trimmed.length >= 2);

  useEffect(() => {
    if (trimmed.length < 2 || (value && value.name === trimmed)) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/stations?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal },
        );
        if (res.ok) {
          const data = (await res.json()) as { stations?: StationOption[] };
          const next = data.stations ?? [];
          setResults(next);
          setActiveIndex(next.length > 0 ? 0 : -1);
        }
      } catch {
        // Ignore request aborts
      } finally {
        setLoading(false);
      }
    }, 140);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, value]);

  function handlePick(station: StationOption) {
    onSelect(station);
    onQueryChange(station.name);
    setResults([]);
    setLoading(false);
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleClear() {
    onSelect(null);
    onQueryChange("");
    setResults([]);
    setLoading(false);
    setActiveIndex(-1);
    setOpen(true);
    resolvedRef.current?.focus();
  }

  return (
    <div className="relative flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="text-xs font-medium text-[var(--text-muted)]"
      >
        {label}
      </label>

      <input
        type="hidden"
        name={name}
        value={value?.code ?? trimmed}
      />

      <div className="relative flex items-center">
        <MapPin
          className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-muted)]"
          aria-hidden="true"
        />
        <input
          ref={resolvedRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={showDropdown ? listboxId : undefined}
          aria-activedescendant={
            showDropdown && activeIndex >= 0
              ? `${listboxId}-${activeIndex}`
              : undefined
          }
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? errorId : undefined}
          required={required}
          value={query}
          placeholder={placeholder}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint={enterKeyHint}
          onFocus={() => {
            setOpen(true);
            if (isShowingPopular && activeIndex < 0) {
              setActiveIndex(0);
            }
          }}
          onBlur={() => {
            setTimeout(() => setOpen(false), 150);
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            if (value && nextVal !== value.name) {
              onSelect(null);
            }
            if (nextVal.trim().length < 2) {
              setResults([]);
              setLoading(false);
            }
            onQueryChange(nextVal);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              if (!open) setOpen(true);
              if (displayOptions.length > 0) {
                setActiveIndex((prev) =>
                  prev < displayOptions.length - 1 ? prev + 1 : 0,
                );
              }
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              if (!open) setOpen(true);
              if (displayOptions.length > 0) {
                setActiveIndex((prev) =>
                  prev > 0 ? prev - 1 : displayOptions.length - 1,
                );
              }
            } else if (e.key === "Escape") {
              if (open) {
                e.preventDefault();
                setOpen(false);
                setActiveIndex(-1);
              }
            } else if (e.key === "Enter") {
              if (
                showDropdown &&
                activeIndex >= 0 &&
                displayOptions[activeIndex]
              ) {
                e.preventDefault();
                handlePick(displayOptions[activeIndex]);
              }
            }
          }}
          className={`${compact ? "min-h-11" : "min-h-12"} w-full rounded-xl border ${
            error
              ? "border-[#C8102E] dark:border-[#F87171]"
              : "border-[var(--border-subtle)] focus:border-[#003875] dark:focus:border-[#60A5FA]"
          } bg-[var(--bg-page)] pl-10 ${
            value?.crs || query.length > 0 ? "pr-20" : "pr-3.5"
          } text-base sm:text-sm text-[var(--text-primary)] transition-colors placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA]`}
        />

        {(value?.crs || query.length > 0) && (
          <div className="absolute right-2 flex items-center gap-1">
            {value?.crs ? (
              <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#003875] dark:text-[#60A5FA]">
                {value.crs}
              </span>
            ) : null}
            <button
              type="button"
              onClick={handleClear}
              aria-label={`Clear ${label}`}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#003875] sm:h-8 sm:w-8 dark:focus-visible:outline-[#60A5FA]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {showDropdown ? (
        <div className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl">
          {isShowingPopular ? (
            <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3.5 py-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Popular stations
            </div>
          ) : null}

          {loading && displayOptions.length === 0 ? (
            <div className="px-4 py-3 text-xs text-[var(--text-muted)]">
              Searching UK stations...
            </div>
          ) : displayOptions.length === 0 ? (
            <div className="px-4 py-3 text-xs text-[var(--text-muted)]">
              No matching UK passenger stations found.
            </div>
          ) : (
            <ul
              id={listboxId}
              role="listbox"
              aria-label={`${label} suggestions`}
              className="max-h-[45dvh] divide-y divide-[var(--border-subtle)] overflow-y-auto sm:max-h-64"
            >
              {displayOptions.map((st, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <li
                    key={`${st.code}-${st.name}`}
                    id={`${listboxId}-${idx}`}
                    role="option"
                    aria-selected={isActive}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handlePick(st)}
                    className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm transition-colors sm:py-2.5 ${
                      isActive
                        ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]/70"
                    }`}
                  >
                    <span className="truncate font-medium">{st.name}</span>
                    <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#003875] dark:text-[#60A5FA]">
                      {st.crs ?? st.code}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {error ? (
        <p
          id={errorId}
          role="alert"
          className="text-xs font-medium text-[#C8102E] dark:text-[#F87171]"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
