"use client";

import { useId } from "react";
import { ChevronDown, RotateCcw, Search, X } from "lucide-react";

export interface FilterPillOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

export interface FilterSelectOption {
  value: string;
  label: string;
}

export interface FilterPillGroup<T extends string = string> {
  label: string;
  value: T;
  onChange: (next: T) => void;
  options: Array<FilterPillOption<T>>;
}

export interface FilterToggleOption {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

export function TableFilterBar({
  searchLabel,
  searchPlaceholder,
  searchValue,
  onSearchChange,
  selectLabel,
  selectValue,
  onSelectChange,
  selectOptions,
  pillGroups = [],
  toggles = [],
  summaryText,
  hasActiveFilters = false,
  onReset,
}: {
  searchLabel: string;
  searchPlaceholder: string;
  searchValue: string;
  onSearchChange: (next: string) => void;
  selectLabel?: string;
  selectValue?: string;
  onSelectChange?: (next: string) => void;
  selectOptions?: FilterSelectOption[];
  pillGroups?: Array<FilterPillGroup<string>>;
  toggles?: FilterToggleOption[];
  summaryText?: string;
  hasActiveFilters?: boolean;
  onReset?: () => void;
}) {
  const searchId = useId();
  const selectId = useId();
  const baseId = useId();

  return (
    <search
      aria-label={searchLabel}
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5"
    >
      <div className="space-y-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-1.5">
            <label
              htmlFor={searchId}
              className="text-xs font-medium text-[var(--text-muted)]"
            >
              {searchLabel}
            </label>
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                id={searchId}
                type="search"
                value={searchValue}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] pl-10 pr-9 text-base sm:text-sm text-[var(--text-primary)] transition-colors placeholder:text-[var(--text-muted)] focus:border-[#003875] focus:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus:border-[#60A5FA] dark:focus-visible:outline-[#60A5FA]"
              />
              {searchValue ? (
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  aria-label={`Clear ${searchLabel}`}
                  className="absolute right-1.5 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          {selectOptions && selectOptions.length > 0 && onSelectChange ? (
            <div className="flex flex-col gap-1.5 sm:w-60">
              <label
                htmlFor={selectId}
                className="text-xs font-medium text-[var(--text-muted)]"
              >
                {selectLabel ?? "Filter"}
              </label>
              <div className="relative flex items-center">
                <select
                  id={selectId}
                  value={selectValue ?? "ALL"}
                  onChange={(e) => onSelectChange(e.target.value)}
                  className="min-h-11 w-full appearance-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] pl-3.5 pr-9 text-base sm:text-sm text-[var(--text-primary)] transition-colors focus:border-[#003875] focus:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus:border-[#60A5FA] dark:focus-visible:outline-[#60A5FA]"
                >
                  {selectOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-3 h-4 w-4 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
              </div>
            </div>
          ) : null}
        </div>

        {pillGroups.length > 0 || toggles.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {pillGroups.map((group) => (
                <div
                  key={group.label}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  <span className="mr-1 text-xs font-medium text-[var(--text-muted)]">
                    {group.label}:
                  </span>
                  {group.options.map((opt) => {
                    const active = opt.id === group.value;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => group.onChange(opt.id)}
                        aria-pressed={active}
                        className={
                          active
                            ? "inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[#003875] px-3 py-1 text-xs font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:bg-[#60A5FA] dark:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]"
                            : "inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[#003875]/40 hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:hover:border-[#60A5FA]/40 dark:focus-visible:outline-[#60A5FA]"
                        }
                      >
                        <span>{opt.label}</span>
                        {opt.count != null ? (
                          <span className="tabular-nums opacity-75">
                            ({opt.count})
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ))}

              {toggles.map((toggle, idx) => {
                const toggleId = `${baseId}-toggle-${idx}`;
                return (
                  <div key={toggle.label} className="flex items-center gap-2">
                    <input
                      id={toggleId}
                      type="checkbox"
                      checked={toggle.checked}
                      onChange={(e) => toggle.onChange(e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[#003875] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:accent-[#60A5FA] dark:focus-visible:outline-[#60A5FA]"
                    />
                    <label
                      htmlFor={toggleId}
                      className="cursor-pointer text-xs font-medium text-[var(--text-primary)]"
                    >
                      {toggle.label}
                    </label>
                  </div>
                );
              })}
            </div>

            {(summaryText || (hasActiveFilters && onReset)) && (
              <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
                {summaryText ? (
                  <span className="tabular-nums">{summaryText}</span>
                ) : null}
                {hasActiveFilters && onReset ? (
                  <button
                    type="button"
                    onClick={onReset}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                ) : null}
              </div>
            )}
          </div>
        ) : summaryText || (hasActiveFilters && onReset) ? (
          <div className="flex items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
            {summaryText ? (
              <span className="tabular-nums">{summaryText}</span>
            ) : (
              <span />
            )}
            {hasActiveFilters && onReset ? (
              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </search>
  );
}
