"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";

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
  extraFilters,
  extraActiveCount = 0,
  extraActiveLabel,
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
  extraFilters?: ReactNode;
  extraActiveCount?: number;
  extraActiveLabel?: string;
  summaryText?: string;
  hasActiveFilters?: boolean;
  onReset?: () => void;
}) {
  const searchId = useId();
  const selectId = useId();
  const baseId = useId();
  const panelId = useId();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const hasSelect = Boolean(selectOptions && selectOptions.length > 0 && onSelectChange);
  const hasSecondaryControls = Boolean(
    hasSelect || pillGroups.length > 0 || toggles.length > 0 || extraFilters,
  );

  const activeChips: string[] = [];
  if (hasSelect && selectValue && selectValue !== "ALL") {
    const selectedOpt = selectOptions?.find((o) => o.value === selectValue);
    activeChips.push(selectedOpt?.label ?? selectValue);
  }
  if (extraActiveCount > 0 && extraActiveLabel) {
    activeChips.push(extraActiveLabel);
  }
  for (const group of pillGroups) {
    const defaultId = group.options[0]?.id;
    if (group.value && group.value !== defaultId) {
      const opt = group.options.find((o) => o.id === group.value);
      if (opt) activeChips.push(opt.label);
    }
  }
  for (const toggle of toggles) {
    if (toggle.checked) {
      activeChips.push(toggle.label);
    }
  }

  const activeSecondaryCount =
    activeChips.length + (extraActiveCount > 0 && !extraActiveLabel ? extraActiveCount : 0);

  return (
    <search
      aria-label={searchLabel}
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5"
    >
      <div className="space-y-3.5">
        <div className="flex flex-col gap-3 md:flex-row md:items-end">
          <div className="flex flex-1 flex-col gap-1.5">
            <label
              htmlFor={searchId}
              className="text-xs font-medium text-[var(--text-muted)]"
            >
              {searchLabel}
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex min-w-0 flex-1 items-center">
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
                  className="min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] pl-10 pr-10 text-base text-[var(--text-primary)] transition-colors placeholder:text-[var(--text-muted)] focus:border-[#003875] focus:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] sm:text-sm dark:focus:border-[#60A5FA] dark:focus-visible:outline-[#60A5FA]"
                />
                {searchValue ? (
                  <button
                    type="button"
                    onClick={() => onSearchChange("")}
                    aria-label={`Clear ${searchLabel}`}
                    className="absolute right-1 inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#003875] sm:h-8 sm:w-8 dark:focus-visible:outline-[#60A5FA]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              {hasSecondaryControls ? (
                <button
                  type="button"
                  aria-expanded={mobileFiltersOpen}
                  aria-controls={panelId}
                  onClick={() => setMobileFiltersOpen((prev) => !prev)}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] md:hidden dark:focus-visible:outline-[#60A5FA] ${
                    mobileFiltersOpen || activeSecondaryCount > 0
                      ? "border-[#003875]/35 bg-[#003875]/8 text-[#003875] dark:border-[#60A5FA]/40 dark:bg-[#60A5FA]/12 dark:text-[#60A5FA]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Filters</span>
                  {activeSecondaryCount > 0 ? (
                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#003875] px-1 font-mono text-[10px] font-bold text-white dark:bg-[#60A5FA] dark:text-[#0A0D12]">
                      {activeSecondaryCount}
                    </span>
                  ) : null}
                </button>
              ) : null}
            </div>
          </div>

          {hasSelect ? (
            <div
              className={`${
                mobileFiltersOpen ? "flex" : "hidden"
              } flex-col gap-1.5 md:flex md:w-60`}
            >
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
                  onChange={(e) => onSelectChange?.(e.target.value)}
                  className="min-h-11 w-full appearance-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] pl-3.5 pr-9 text-base text-[var(--text-primary)] transition-colors focus:border-[#003875] focus:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] sm:text-sm dark:focus:border-[#60A5FA] dark:focus-visible:outline-[#60A5FA]"
                >
                  {selectOptions?.map((opt) => (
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

        {!mobileFiltersOpen && activeChips.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs md:hidden">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                Active:
              </span>
              {activeChips.map((chip) => (
                <span
                  key={chip}
                  className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {pillGroups.length > 0 || toggles.length > 0 || extraFilters ? (
          <div
            id={panelId}
            className={`${
              mobileFiltersOpen
                ? "block space-y-3.5 border-t border-[var(--border-subtle)] pt-3.5"
                : "hidden"
            } md:block md:space-y-3.5 md:border-t-0 md:pt-0`}
          >
            {extraFilters}

            {pillGroups.length > 0 || toggles.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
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
                                ? "inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#003875] px-3 py-1 text-xs font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] sm:min-h-8 dark:bg-[#60A5FA] dark:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]"
                                : "inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[#003875]/40 hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] sm:min-h-8 dark:hover:border-[#60A5FA]/40 dark:focus-visible:outline-[#60A5FA]"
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
                      <label
                        key={toggle.label}
                        htmlFor={toggleId}
                        className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)] sm:min-h-8"
                      >
                        <input
                          id={toggleId}
                          type="checkbox"
                          checked={toggle.checked}
                          onChange={(e) => toggle.onChange(e.target.checked)}
                          className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[#003875] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:accent-[#60A5FA] dark:focus-visible:outline-[#60A5FA]"
                        />
                        <span>{toggle.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {summaryText || (hasActiveFilters && onReset) ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
            {summaryText ? (
              <span className="tabular-nums">{summaryText}</span>
            ) : (
              <span />
            )}
            {hasActiveFilters && onReset ? (
              <button
                type="button"
                onClick={onReset}
                className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] sm:min-h-7 sm:px-2.5 dark:focus-visible:outline-[#60A5FA]"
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
