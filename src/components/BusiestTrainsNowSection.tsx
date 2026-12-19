"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { formatTimeHm } from "@/lib/format";
import type {
  BusiestTrainItem,
  BusiestTrainsNowResult,
} from "@/lib/queries/busiest-now";
import { CROWDING_CITIES } from "@/lib/rail/cities";
import { OperatorLogo } from "./OperatorLogo";
import { INLINE_SELECT_CLASS } from "./crowdingChartHelpers";

function getCapacityTone(pct: number): {
  barVar: string;
  textVar: string;
  label: string;
} {
  if (pct < 50) {
    return {
      barVar: "var(--crowd-quiet)",
      textVar: "var(--crowd-quiet)",
      label: "Seats free",
    };
  }
  if (pct < 75) {
    return {
      barVar: "var(--crowd-moderate)",
      textVar: "var(--crowd-moderate)",
      label: "Moderate",
    };
  }
  if (pct < 90) {
    return {
      barVar: "var(--crowd-busy)",
      textVar: "var(--crowd-busy)",
      label: "Busy",
    };
  }
  return {
    barVar: "var(--crowd-very-busy)",
    textVar: "var(--crowd-very-busy)",
    label: "Very crowded",
  };
}

function CompactTrainDiagram({ train }: { train: BusiestTrainItem }) {
  if (train.coaches.length > 0) {
    const coaches = train.coaches;
    const showPercentSign = coaches.length <= 6;
    const gridStyle = {
      gridTemplateColumns: `repeat(${coaches.length}, minmax(0, 1fr))`,
    };

    return (
      <div
        className="space-y-1"
        role="img"
        aria-label={`${coaches.length} carriages, ${train.loadingPct}% overall`}
      >
        <div className="relative pb-[2px]">
          <div className="grid items-end gap-[2px]" style={gridStyle}>
            {coaches.map((c, idx) => {
              const pct = Math.max(0, Math.min(100, c.loadingPct));
              const tone = getCapacityTone(pct);
              const isFirst = idx === 0;
              const isLast = idx === coaches.length - 1 && coaches.length > 1;
              const shapeClass = isFirst
                ? "rounded-tl-[11px] rounded-bl-[2px] rounded-tr-[2px] rounded-br-[2px]"
                : isLast
                  ? "rounded-tr-[7px] rounded-br-[2px] rounded-tl-[2px] rounded-bl-[2px]"
                  : "rounded-[2px]";

              return (
                <div
                  key={`${c.coachNumber}-${idx}`}
                  className={`relative flex h-7 w-full items-end overflow-hidden border border-[var(--train-border)] bg-[var(--bg-page)] ${shapeClass}`}
                  title={`Coach ${c.coachNumber}: ${pct}% (${tone.label})`}
                >
                  <div
                    className="w-full"
                    style={{
                      height: pct === 0 ? "0%" : `${Math.max(5, pct)}%`,
                      backgroundColor: tone.barVar,
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--train-border)]/35"
            aria-hidden="true"
          />
        </div>

        <div className="grid gap-[2px]" style={gridStyle}>
          {coaches.map((c, idx) => {
            const pct = Math.max(0, Math.min(100, c.loadingPct));
            return (
              <span
                key={`pct-${c.coachNumber}-${idx}`}
                className="truncate text-center font-mono text-[9px] leading-none tabular-nums text-[var(--text-muted)]"
              >
                {showPercentSign ? `${pct}%` : pct}
              </span>
            );
          })}
        </div>
      </div>
    );
  }

  const pct = Math.max(0, Math.min(100, train.loadingPct));
  const tone = getCapacityTone(pct);

  return (
    <div
      className="space-y-1"
      role="img"
      aria-label={`Whole train ${pct}% full, ${tone.label}`}
    >
      <div className="relative pb-[2px]">
        <div className="flex h-7 w-full items-stretch overflow-hidden rounded-tl-[11px] rounded-bl-[2px] rounded-tr-[7px] rounded-br-[2px] border border-[var(--train-border)] bg-[var(--bg-page)]">
          <div
            className="h-full"
            style={{
              width: pct === 0 ? "0%" : `${Math.max(4, pct)}%`,
              backgroundColor: tone.barVar,
            }}
          />
        </div>
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--train-border)]/35"
          aria-hidden="true"
        />
      </div>
      <p className="font-mono text-[10px] leading-none text-[var(--text-muted)]">
        {train.carriageCount
          ? `${train.carriageCount} coaches · whole train`
          : "Whole train"}
      </p>
    </div>
  );
}

export function BusiestTrainsNowSection({
  initialData,
}: {
  initialData: BusiestTrainsNowResult;
}) {
  const [data, setData] = useState(initialData);
  const [cityId, setCityId] = useState(initialData.cityId);
  const [loading, setLoading] = useState(false);
  const reqSeqRef = useRef(0);

  async function handleCityChange(nextCityId: string) {
    const seq = ++reqSeqRef.current;
    setCityId(nextCityId);
    setLoading(true);
    try {
      const sp = new URLSearchParams({ city: nextCityId });
      const res = await fetch(`/api/commute/busiest-now?${sp.toString()}`);
      if (res.ok && seq === reqSeqRef.current) {
        const json = (await res.json()) as BusiestTrainsNowResult;
        setData(json);
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }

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

        <select
          aria-label="Filter busiest trains by city"
          value={cityId}
          onChange={(e) => void handleCityChange(e.target.value)}
          className={INLINE_SELECT_CLASS}
        >
          {CROWDING_CITIES.map((city) => (
            <option key={city.id} value={city.id}>
              {city.label}
            </option>
          ))}
        </select>
      </div>

      {data.trains.length === 0 ? (
        <div
          className={`rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-5 text-xs text-[var(--text-muted)] transition-opacity ${
            loading ? "opacity-50" : "opacity-100"
          }`}
        >
          No live crowding trains currently active in {data.cityLabel}.
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 gap-3 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${
            loading ? "opacity-50" : "opacity-100"
          }`}
        >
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

                  <CompactTrainDiagram train={train} />
                </article>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
