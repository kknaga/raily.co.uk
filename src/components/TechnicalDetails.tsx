import { ChevronDown } from "lucide-react";

export interface TechnicalDetailItem {
  label: string;
  value: string;
  mono?: boolean;
}

export function TechnicalDetails({
  title = "Operational & rolling stock details",
  badge,
  items,
  children,
}: {
  title?: string;
  badge?: string;
  items?: TechnicalDetailItem[];
  children?: React.ReactNode;
}) {
  const validItems = (items ?? []).filter(
    (item) => item.value && item.value !== "-",
  );
  if (validItems.length === 0 && !children) return null;

  return (
    <details className="group rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-sm font-medium text-[var(--text-primary)] select-none hover:bg-[var(--bg-subtle)]/50 [&::-webkit-details-marker]:hidden">
        <div className="flex items-center gap-2.5">
          <span className="font-serif text-base font-semibold">{title}</span>
          {badge ? (
            <span className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-muted)]">
              {badge}
            </span>
          ) : null}
        </div>
        <ChevronDown
          className="h-4 w-4 text-[var(--text-muted)] transition-transform duration-150 group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="space-y-4 border-t border-[var(--border-subtle)] px-5 py-4">
        {validItems.length > 0 ? (
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {validItems.map((item) => (
              <div key={item.label}>
                <dt className="text-xs font-medium text-[var(--text-muted)]">
                  {item.label}
                </dt>
                <dd
                  className={`mt-1 text-sm text-[var(--text-primary)] ${
                    item.mono ? "font-mono text-xs" : ""
                  }`}
                >
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {children}
      </div>
    </details>
  );
}
