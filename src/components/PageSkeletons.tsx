export function GenericPageSkeleton() {
  return (
    <div
      className="raily-skeleton mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-10"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="space-y-2 border-b border-[var(--border-subtle)] pb-5">
        <div className="raily-skeleton-bar h-8 w-64 max-w-full" />
        <div className="raily-skeleton-bar h-3.5 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="raily-skeleton-surface space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
          >
            <div className="raily-skeleton-bar h-3 w-16" />
            <div className="raily-skeleton-bar h-5 w-20" />
          </div>
        ))}
      </div>
      <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-2.5 py-4">
            <div className="flex items-center justify-between gap-4">
              <div className="raily-skeleton-bar h-4 w-44" />
              <div className="raily-skeleton-bar h-4 w-14" />
            </div>
            <div className="raily-skeleton-block h-7 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CrowdingHubSkeleton() {
  return (
    <div
      className="raily-skeleton mx-auto max-w-4xl space-y-10 px-4 py-6 sm:px-6 sm:py-10"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[var(--border-subtle)] pb-5">
        <div className="space-y-2">
          <div className="raily-skeleton-bar h-8 w-64 max-w-full" />
          <div className="raily-skeleton-bar h-3.5 w-72 max-w-full" />
        </div>
        <div className="raily-skeleton-bar h-4 w-32" />
      </div>

      <div className="space-y-3">
        <div className="raily-skeleton-bar h-6 w-28" />
        <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3 py-3.5">
              <div className="raily-skeleton-bar h-4 w-56" />
              <div className="raily-skeleton-bar h-3.5 w-40" />
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <div className="raily-skeleton-bar h-6 w-56" />
        <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-2.5 py-4">
              <div className="flex items-center justify-between gap-3">
                <div className="raily-skeleton-bar h-4 w-52" />
                <div className="raily-skeleton-bar h-4 w-10" />
              </div>
              <div className="raily-skeleton-block h-7 w-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CorridorLiveSkeleton() {
  return (
    <div
      className="raily-skeleton mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-10"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="raily-skeleton-bar h-8 w-72 max-w-full" />
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="raily-skeleton-block h-8 w-8" />
            <div className="raily-skeleton-block h-8 w-8" />
            <div className="raily-skeleton-block h-8 w-8" />
          </div>
        </div>
        <div className="flex items-center gap-6 border-b border-[var(--border-subtle)] pb-2.5">
          <div className="raily-skeleton-bar h-4 w-20" />
          <div className="raily-skeleton-bar h-4 w-32" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="raily-skeleton-surface space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5"
          >
            <div className="raily-skeleton-bar h-2.5 w-16" />
            <div className="raily-skeleton-bar h-4 w-24" />
          </div>
        ))}
      </div>

      <div className="raily-skeleton-block h-10 w-full" />

      <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-2.5 py-4">
            <div className="flex items-center justify-between gap-3">
              <div className="raily-skeleton-bar h-4 w-44" />
              <div className="raily-skeleton-bar h-4 w-16" />
            </div>
            <div className="raily-skeleton-bar h-3 w-56" />
            <div className="raily-skeleton-block h-8 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CorridorHistorySkeleton() {
  return (
    <div
      className="raily-skeleton mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-10"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="raily-skeleton-bar h-8 w-72 max-w-full" />
          <div className="flex shrink-0 items-center gap-1.5">
            <div className="raily-skeleton-block h-8 w-8" />
            <div className="raily-skeleton-block h-8 w-8" />
          </div>
        </div>
        <div className="flex items-center gap-6 border-b border-[var(--border-subtle)] pb-2.5">
          <div className="raily-skeleton-bar h-4 w-20" />
          <div className="raily-skeleton-bar h-4 w-32" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="raily-skeleton-surface space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5"
          >
            <div className="raily-skeleton-bar h-2.5 w-16" />
            <div className="raily-skeleton-bar h-4 w-20" />
          </div>
        ))}
      </div>

      <div className="raily-skeleton-block h-10 w-full" />
      <div className="raily-skeleton-block h-56 w-full" />
      <div className="raily-skeleton-block h-40 w-full" />
    </div>
  );
}

export function StationPageSkeleton() {
  return (
    <div
      className="raily-skeleton mx-auto max-w-3xl space-y-8 px-4 py-6 sm:px-6 sm:py-10"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="raily-skeleton-bar h-8 w-60 max-w-full" />
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="raily-skeleton-block h-8 w-8" />
          <div className="raily-skeleton-block h-8 w-8" />
        </div>
      </div>

      <div className="flex items-center gap-6 border-b border-[var(--border-subtle)] pb-2.5">
        <div className="raily-skeleton-bar h-4 w-32" />
        <div className="raily-skeleton-bar h-4 w-28" />
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="raily-skeleton-surface space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5"
          >
            <div className="raily-skeleton-bar h-2.5 w-20" />
            <div className="raily-skeleton-bar h-4 w-24" />
          </div>
        ))}
      </div>

      <div className="raily-skeleton-block h-10 w-full" />

      <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-2.5 py-4">
            <div className="flex items-center justify-between gap-3">
              <div className="raily-skeleton-bar h-4 w-48" />
              <div className="raily-skeleton-bar h-4 w-14" />
            </div>
            <div className="raily-skeleton-block h-7 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function NetworkStatsSkeleton() {
  return (
    <div
      className="raily-skeleton mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="space-y-2 border-b border-[var(--border-subtle)] pb-5">
        <div className="raily-skeleton-bar h-8 w-64 max-w-full" />
        <div className="raily-skeleton-bar h-3.5 w-80 max-w-full" />
      </div>
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="raily-skeleton-bar h-5 w-44" />
          <div className="raily-skeleton-block h-8 w-28" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="raily-skeleton-surface space-y-2.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="raily-skeleton-bar h-4 w-36" />
                <div className="raily-skeleton-bar h-4 w-10" />
              </div>
              <div className="raily-skeleton-bar h-3 w-28" />
              <div className="raily-skeleton-block h-7 w-full" />
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="raily-skeleton-block h-9 w-28" />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="raily-skeleton-surface space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
          >
            <div className="raily-skeleton-bar h-3 w-16" />
            <div className="raily-skeleton-bar h-6 w-20" />
          </div>
        ))}
      </div>
      <div className="raily-skeleton-block h-56 w-full" />
    </div>
  );
}

export function TablePageSkeleton() {
  return (
    <div
      className="raily-skeleton mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-10"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="space-y-2">
          <div className="raily-skeleton-bar h-9 w-64 max-w-full" />
          <div className="raily-skeleton-bar h-3.5 w-72 max-w-full" />
        </div>
        <div className="raily-skeleton-block h-9 w-48" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="raily-skeleton-surface space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          >
            <div className="raily-skeleton-bar h-3 w-20" />
            <div className="raily-skeleton-bar h-7 w-24" />
            <div className="raily-skeleton-bar h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="raily-skeleton-surface rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
        <div className="space-y-3">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="raily-skeleton-bar h-8 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function TrainDetailSkeleton() {
  return (
    <div
      className="raily-skeleton mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <div className="space-y-3 border-b border-[var(--border-subtle)] pb-6">
        <div className="flex items-center gap-2">
          <div className="raily-skeleton-block h-6 w-36" />
          <div className="raily-skeleton-block h-6 w-20" />
        </div>
        <div className="raily-skeleton-bar h-9 w-80 max-w-full" />
        <div className="raily-skeleton-bar h-4 w-64 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="raily-skeleton-surface space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          >
            <div className="raily-skeleton-bar h-3 w-20" />
            <div className="raily-skeleton-bar h-7 w-24" />
          </div>
        ))}
      </div>
      <div className="raily-skeleton-block h-24 w-full" />
      <div className="space-y-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="raily-skeleton-bar h-9 w-full" />
        ))}
      </div>
    </div>
  );
}
