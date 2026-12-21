"use client";

import Link from "next/link";
import { Compass, MapPin } from "lucide-react";
import { formatTimeHm } from "@/lib/format";
import type { BusiestTrainsNowResult } from "@/lib/queries/busiest-now";
import { ALL_UK_CITY_ID, requestOpenCityPicker } from "@/lib/rail/city-catalog";
import { OperatorLogo } from "./OperatorLogo";
import { getCapacityTone, TrainSilhouette } from "./TrainSilhouette";

export function BusiestTrainsNowSection({
  initialData,
}: {
  initialData: BusiestTrainsNowResult;
}) {
  const data = initialData;
  const isFiltered = data.cityId !== ALL_UK_CITY_ID;
  const capturedHm = formatTimeHm(data.capturedAtIso);

  return (
    <section aria-label="Busiest trains right now" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
            Busiest trains right now
          </h2>
          {capturedHm !== "-" ? (
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              Snapshot · {capturedHm}
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={requestOpenCityPicker}
          className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[3px] border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
            isFiltered
              ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)] text-[var(--text-primary)] hover:border-[var(--train-border)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--border-control)] hover:text-[var(--text-primary)]"
          }`}
        >
          {isFiltered ? (
            <MapPin className="h-3 w-3 text-[var(--rail-blue)]" aria-hidden="true" />
          ) : (
            <Compass className="h-3 w-3" aria-hidden="true" />
          )}
          <span>{data.cityLabel}</span>
        </button>
      </div>

      {data.trains.length === 0 ? (
        <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-5 text-xs text-[var(--text-muted)]">
          No live crowding trains currently active
          {isFiltered ? ` in ${data.cityLabel}` : ""}.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.trains.map((train) => {
            const tone = getCapacityTone(train.loadingPct);
            const routeTitle = `${train.originName} → ${train.destName}`;

            return (
              <Link
                key={train.rid}
                href={`/train/${encodeURIComponent(train.rid)}`}
                aria-label={`${train.operatorShortName} ${train.depTimeHm} ${routeTitle}, ${train.loadingPct}% crowded`}
                className="group block rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 transition-colors hover:border-[var(--train-border)] hover:bg-[var(--bg-subtle)]/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
              >
                <article className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <OperatorLogo tocCode={train.tocCode} size="xs" />
                      <h3 className="truncate font-sans text-xs font-semibold text-[var(--text-primary)] group-hover:underline">
                        {routeTitle}
                      </h3>
                    </div>
                    <span
                      className="shrink-0 font-mono text-sm font-semibold tabular-nums"
                      style={{ color: tone.textVar }}
                    >
                      {train.loadingPct}%
                    </span>
                  </div>

                  <p className="truncate font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {train.depTimeHm}
                    {train.currentStationName
                      ? ` · ${train.currentStationName}`
                      : ""}
                  </p>

                  <TrainSilhouette
                    coaches={train.coaches}
                    overallPct={train.loadingPct}
                    carriageCount={train.carriageCount}
                    palette="capacity"
                    size="xs"
                  />
                </article>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
