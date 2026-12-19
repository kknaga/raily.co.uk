"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Compass, MapPin, Search, X } from "lucide-react";
import {
  ALL_UK_CITY_ID,
  CITY_REGIONS,
  OPEN_CITY_PICKER_EVENT,
  SITE_CITIES,
  getSiteCityById,
  readSiteCityId,
  subscribeSiteCity,
  writeSiteCityId,
  type SiteCity,
} from "@/lib/rail/city-catalog";

let cachedDisplayTransition: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransition !== undefined) return cachedDisplayTransition;
  if (
    typeof window === "undefined" ||
    !window.CSS?.supports?.("transition-behavior", "allow-discrete") ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText =
    "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  void getComputedStyle(probe).display;
  probe.style.display = "none";
  cachedDisplayTransition = getComputedStyle(probe).display === "block";
  probe.remove();
  return cachedDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.CSS?.supports?.("overlay", "auto")) &&
    canTransitionDisplay()
  );
}

async function closeTopLayerDialog(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute("data-closing", "");
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((resolve) => setTimeout(resolve, 400)),
      ]);
    }
    if (!dialog.hasAttribute("data-closing")) return;
    dialog.removeAttribute("data-closing");
  }
  if (dialog.open) dialog.close();
}

function isPointOutsideElement(e: PointerEvent, el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  );
}

function matchesCityQuery(city: SiteCity, q: string): boolean {
  if (!q) return true;
  if (city.label.toLowerCase().includes(q)) return true;
  if (city.code.toLowerCase().includes(q)) return true;
  if (city.region.toLowerCase().includes(q)) return true;
  if (city.stationSummary.toLowerCase().includes(q)) return true;
  if (city.crsCodes.some((c) => c.toLowerCase().includes(q))) return true;
  if (city.primaryStations.some((s) => s.name.toLowerCase().includes(q))) return true;
  return false;
}

export function CitySelector() {
  const router = useRouter();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const pressedOutsideRef = useRef(false);

  const [query, setQuery] = useState("");

  const activeCityId = useSyncExternalStore(
    subscribeSiteCity,
    readSiteCityId,
    () => ALL_UK_CITY_ID,
  );
  const activeCity = getSiteCityById(activeCityId);
  const isFiltered = activeCity != null;

  const openPicker = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    setQuery("");
    dialog.removeAttribute("data-closing");
    dialog.showModal();
    requestAnimationFrame(() => {
      searchRef.current?.focus({ preventScroll: true });
    });
  }, []);

  const closePicker = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog) void closeTopLayerDialog(dialog);
  }, []);

  const selectCity = useCallback(
    (nextId: string) => {
      const prev = readSiteCityId();
      const normalized = writeSiteCityId(nextId);
      closePicker();
      if (normalized !== prev) {
        router.refresh();
      }
    },
    [closePicker, router],
  );

  // Listen for global open requests (from nav drawer or page scope pills)
  useEffect(() => {
    const handler = () => openPicker();
    window.addEventListener(OPEN_CITY_PICKER_EVENT, handler);
    return () => window.removeEventListener(OPEN_CITY_PICKER_EVENT, handler);
  }, [openPicker]);

  // Safari fallback for `closedby="any"` light dismiss
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = panelRef.current ?? dialog;
      pressedOutsideRef.current = isPointOutsideElement(e, target);
    };
    const onPointerUp = (e: PointerEvent) => {
      const target = panelRef.current ?? dialog;
      if (pressedOutsideRef.current && isPointOutsideElement(e, target)) {
        void closeTopLayerDialog(dialog);
      }
      pressedOutsideRef.current = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const q = query.trim().toLowerCase();

  const showAllUkCard =
    !q ||
    "all uk".includes(q) ||
    "nationwide".includes(q) ||
    "cross-city".includes(q) ||
    "uk".includes(q) ||
    "national".includes(q);

  const featuredCities = useMemo(
    () => SITE_CITIES.filter((c) => c.featured && matchesCityQuery(c, q)),
    [q],
  );

  const groupedMoreCities = useMemo(() => {
    const others = SITE_CITIES.filter((c) => !c.featured && matchesCityQuery(c, q));
    return CITY_REGIONS.map((region) => ({
      region,
      cities: others.filter((c) => c.region === region),
    })).filter((g) => g.cities.length > 0);
  }, [q]);

  const hasMatches =
    showAllUkCard || featuredCities.length > 0 || groupedMoreCities.length > 0;

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (featuredCities.length > 0) {
      selectCity(featuredCities[0].id);
      return;
    }
    if (groupedMoreCities.length > 0 && groupedMoreCities[0].cities.length > 0) {
      selectCity(groupedMoreCities[0].cities[0].id);
      return;
    }
    if (showAllUkCard) {
      selectCity(ALL_UK_CITY_ID);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openPicker}
        aria-label={`Choose UK city filter (currently ${activeCity ? activeCity.label : "All UK"})`}
        className={`inline-flex h-9 max-w-[168px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[3px] border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:max-w-none sm:gap-2 sm:px-3 ${
          isFiltered
            ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)] text-[var(--text-primary)] hover:border-[var(--train-border)]"
            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-control)] hover:bg-[var(--bg-subtle)]"
        }`}
      >
        {isFiltered ? (
          <MapPin
            className="h-3.5 w-3.5 shrink-0 text-[var(--rail-blue)]"
            aria-hidden="true"
          />
        ) : (
          <Compass
            className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
            aria-hidden="true"
          />
        )}
        <span className="truncate">{activeCity ? activeCity.label : "All UK"}</span>
        <span
          className={`shrink-0 rounded-[2px] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${
            isFiltered
              ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
              : "border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]"
          }`}
        >
          {activeCity ? activeCity.code : "UK"}
        </span>
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
          aria-hidden="true"
        />
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        {...({ closedby: "any" } as Record<string, unknown>)}
        onCancel={(e) => {
          if (e.cancelable && dialogRef.current) {
            e.preventDefault();
            void closeTopLayerDialog(dialogRef.current);
          }
        }}
        className="raily-city-dialog"
      >
        <div
          ref={panelRef}
          className="flex max-h-[min(46rem,calc(100dvh-2rem))] flex-col overflow-hidden rounded-[4px] border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
        >
          <div className="rail-stripe shrink-0" aria-hidden="true" />

          {/* Header */}
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-page)] px-4 py-4 sm:px-6">
            <div className="space-y-1">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--rail-blue)]">
                Network scope
              </p>
              <h1
                id={titleId}
                className="font-serif text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl"
              >
                Choose your UK city
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                Focus stats, busiest trains, reliability, and quick corridors on one hub — or keep all UK.
              </p>
            </div>
            <button
              type="button"
              onClick={closePicker}
              aria-label="Close city selector"
              className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-control)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Search */}
          <form
            onSubmit={handleSearchSubmit}
            className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 sm:px-6"
          >
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search city, region, or station code (e.g. Manchester, BHM, York)…"
                aria-label="Search UK cities"
                className="h-10 w-full rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] pl-9 pr-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--rail-blue)] focus:outline-none focus:ring-2 focus:ring-[var(--rail-blue)]/20"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    searchRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[2px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </form>

          {/* Scrollable Atlas Body */}
          <div className="flex-1 space-y-6 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {showAllUkCard ? (
              <button
                type="button"
                onClick={() => selectCity(ALL_UK_CITY_ID)}
                aria-pressed={activeCityId === ALL_UK_CITY_ID}
                className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[3px] border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
                  activeCityId === ALL_UK_CITY_ID
                    ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-page)] hover:border-[var(--border-control)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`inline-flex h-9 w-12 shrink-0 items-center justify-center rounded-[2px] font-mono text-xs font-semibold tracking-wider ${
                      activeCityId === ALL_UK_CITY_ID
                        ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                        : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    }`}
                  >
                    UK
                  </span>
                  <div className="min-w-0">
                    <p className="font-sans text-sm font-semibold text-[var(--text-primary)]">
                      All UK · Nationwide
                    </p>
                    <p className="truncate text-xs text-[var(--text-muted)]">
                      Cross-city stats across every operator, route, and station
                    </p>
                  </div>
                </div>
                {activeCityId === ALL_UK_CITY_ID ? (
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--rail-blue)] text-[var(--on-rail-blue)]">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                ) : null}
              </button>
            ) : null}

            {featuredCities.length > 0 ? (
              <section aria-label="Popular rail hubs" className="space-y-2.5">
                <h2 className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                  Popular rail hubs
                </h2>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {featuredCities.map((city) => {
                    const selected = activeCityId === city.id;
                    return (
                      <button
                        key={city.id}
                        type="button"
                        onClick={() => selectCity(city.id)}
                        aria-pressed={selected}
                        className={`flex cursor-pointer flex-col justify-between gap-2 rounded-[3px] border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
                          selected
                            ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-page)] hover:border-[var(--border-control)] hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span
                            className={`rounded-[2px] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${
                              selected
                                ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                                : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                            }`}
                          >
                            {city.code}
                          </span>
                          {selected ? (
                            <Check
                              className="h-3.5 w-3.5 shrink-0 text-[var(--rail-blue)]"
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {city.label}
                          </p>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {city.stationSummary}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            {groupedMoreCities.length > 0 ? (
              <section
                aria-label="More UK cities and airports"
                className="space-y-4 border-t border-[var(--border-subtle)] pt-4"
              >
                <h2 className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                  More UK cities &amp; airports
                </h2>
                <div className="space-y-4">
                  {groupedMoreCities.map((group) => (
                    <div key={group.region} className="space-y-2">
                      <p className="text-xs font-medium text-[var(--text-muted)]">
                        {group.region}
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {group.cities.map((city) => {
                          const selected = activeCityId === city.id;
                          return (
                            <button
                              key={city.id}
                              type="button"
                              onClick={() => selectCity(city.id)}
                              aria-pressed={selected}
                              className={`flex cursor-pointer items-center justify-between gap-2 rounded-[3px] border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
                                selected
                                  ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-control)] hover:bg-[var(--bg-subtle)]"
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  className={`shrink-0 rounded-[2px] px-1 py-0.5 font-mono text-[10px] font-semibold tracking-wider ${
                                    selected
                                      ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                                      : "border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                                  }`}
                                >
                                  {city.code}
                                </span>
                                <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {city.label}
                                </span>
                              </div>
                              {selected ? (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0 text-[var(--rail-blue)]"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {!hasMatches ? (
              <div className="rounded-[3px] border border-dashed border-[var(--border-control)] bg-[var(--bg-page)] px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                No cities match &ldquo;{query.trim()}&rdquo;.{" "}
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="cursor-pointer font-semibold text-[var(--rail-blue)] underline underline-offset-2"
                >
                  Reset search
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </dialog>
    </>
  );
}
