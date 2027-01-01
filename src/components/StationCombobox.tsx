"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { MapPin, X } from "lucide-react";
import { parseCorridorQueryPair } from "@/lib/commuter-cues";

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
  recentLabel?: string;
  error?: string | null;
  hideErrorInline?: boolean;
  enterKeyHint?: "next" | "search" | "go" | "done";
  inputRef?: RefObject<HTMLInputElement | null>;
  required?: boolean;
  compact?: boolean;
  heightClass?: string;
  autoFocus?: boolean;
  onPasteCorridorPair?: (pair: { fromRaw: string; toRaw: string }) => void;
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
  recentLabel = "Popular stations",
  error = null,
  hideErrorInline = false,
  enterKeyHint = "search",
  inputRef,
  required = false,
  compact = false,
  heightClass,
  autoFocus = false,
  onPasteCorridorPair,
}: StationComboboxProps) {
  const generatedId = useId();
  const inputId = id ?? `${generatedId}-input`;
  const listboxId = `${generatedId}-listbox`;
  const errorId = `${generatedId}-error`;
  const localRef = useRef<HTMLInputElement>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resolvedRef = inputRef ?? localRef;

  const cancelBlurClose = () => {
    if (blurTimerRef.current !== null) {
      clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cancelBlurClose();
    };
  }, []);

  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<StationOption[]>([]);
  const [fetchedQuery, setFetchedQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmed = query.trim();
  const needsSearch =
    trimmed.length >= 2 && !(value && value.name === trimmed);
  const isFetchingForQuery = needsSearch && fetchedQuery !== trimmed;

  const isShowingPopular = trimmed.length < 2 && popularStations.length > 0;
  const displayOptions = isShowingPopular
    ? popularStations.slice(0, 6)
    : results;
  const showDropdown =
    open && (isShowingPopular || trimmed.length >= 2);

  useEffect(() => {
    if (!needsSearch) {
      return;
    }

    const controller = new AbortController();
    const targetQuery = trimmed;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/stations?q=${encodeURIComponent(targetQuery)}`,
          { signal: controller.signal },
        );
        if (res.ok && !controller.signal.aborted) {
          const data = (await res.json()) as { stations?: StationOption[] };
          const next = data.stations ?? [];
          setResults(next);
          setFetchedQuery(targetQuery);
          setActiveIndex(next.length > 0 ? 0 : -1);
        }
      } catch {
        // Ignore request aborts
      }
    }, 80);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, needsSearch]);

  function handlePick(station: StationOption) {
    cancelBlurClose();
    onSelect(station);
    onQueryChange(station.name);
    setResults([]);
    setFetchedQuery(station.name);
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleClear() {
    cancelBlurClose();
    onSelect(null);
    onQueryChange("");
    setResults([]);
    setFetchedQuery("");
    setActiveIndex(-1);
    setOpen(true);
    resolvedRef.current?.focus();
  }

  const inputSizeClass = heightClass ?? (compact ? "min-h-11" : "min-h-12");

  return (
    <div className="relative flex flex-col gap-1.5">
      <label
        htmlFor={inputId}
        className="text-xs font-medium text-[var(--text-muted)]"
      >
        {label}
      </label>

      <input type="hidden" name={name} value={value?.code ?? trimmed} />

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
          aria-describedby={error && !hideErrorInline ? errorId : undefined}
          required={required}
          autoFocus={autoFocus}
          value={query}
          placeholder={placeholder}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint={enterKeyHint}
          onFocus={() => {
            cancelBlurClose();
            setOpen(true);
            if (isShowingPopular && activeIndex < 0) {
              setActiveIndex(0);
            }
          }}
          onBlur={() => {
            cancelBlurClose();
            blurTimerRef.current = setTimeout(() => {
              blurTimerRef.current = null;
              setOpen(false);
            }, 160);
          }}
          onPaste={(e) => {
            if (!onPasteCorridorPair) return;
            const pasted = e.clipboardData?.getData("text") ?? "";
            const pair = parseCorridorQueryPair(pasted);
            if (!pair) return;
            e.preventDefault();
            cancelBlurClose();
            setOpen(false);
            setActiveIndex(-1);
            onPasteCorridorPair(pair);
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            if (value && nextVal !== value.name) {
              onSelect(null);
            }
            if (nextVal.trim().length < 2) {
              setResults([]);
              setFetchedQuery("");
            }
            onQueryChange(nextVal);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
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
          className={`${inputSizeClass} w-full rounded-[3px] border ${
            error
              ? "border-[var(--signal-crimson)] focus:ring-1 focus:ring-[var(--signal-crimson)]"
              : "border-[var(--border-control)] focus:border-[var(--train-border)] focus:ring-1 focus:ring-[var(--train-border)]"
          } bg-[var(--bg-surface)] pl-10 ${
            value?.crs || query.length > 0 ? "pr-20" : "pr-3.5"
          } text-base sm:text-sm text-[var(--text-primary)] transition-colors placeholder:text-[var(--text-muted)] focus:outline-none`}
        />

        {(value?.crs || query.length > 0) && (
          <div className="absolute right-2 flex items-center gap-1">
            {value?.crs ? <span className="crs-plate">{value.crs}</span> : null}
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={handleClear}
              aria-label={`Clear ${label}`}
              className="inline-flex h-10 w-10 items-center justify-center rounded-[2px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--train-ink)] sm:h-8 sm:w-8"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {showDropdown ? (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg">
          {isShowingPopular ? (
            <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3.5 py-1.5 text-[11px] font-medium text-[var(--text-muted)]">
              {recentLabel}
            </div>
          ) : null}

          {displayOptions.length === 0 ? (
            <div className="px-4 py-3 text-xs text-[var(--text-muted)]">
              {isFetchingForQuery
                ? "Searching stations…"
                : "No matching UK passenger stations found."}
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
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handlePick(st)}
                    className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm transition-colors sm:py-2.5 ${
                      isActive
                        ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]/70"
                    }`}
                  >
                    <span className="truncate font-medium">{st.name}</span>
                    <span className="crs-plate shrink-0">
                      {st.crs ?? st.code}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {error && !hideErrorInline ? (
        <p
          id={errorId}
          role="alert"
          className="text-xs font-medium text-[var(--signal-crimson)]"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
