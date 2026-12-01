import { resolveOperator } from "@/lib/rail/operators";

export type OperatorLogoSize = "xs" | "sm" | "md" | "lg";

const SIZE_STYLES: Record<
  OperatorLogoSize,
  {
    frame: string;
    width: number;
    height: number;
    fallbackText: string;
  }
> = {
  xs: {
    frame: "h-5 w-11 rounded-[2px] px-1 py-0.5",
    width: 40,
    height: 16,
    fallbackText: "text-[9px]",
  },
  sm: {
    frame: "h-8 w-16 rounded-[2px] px-1.5 py-1",
    width: 56,
    height: 24,
    fallbackText: "text-[11px]",
  },
  md: {
    frame: "h-10 w-24 rounded-[3px] px-2.5 py-1.5",
    width: 84,
    height: 28,
    fallbackText: "text-xs",
  },
  lg: {
    frame: "h-14 w-36 rounded-[3px] px-3.5 py-2 sm:h-16 sm:w-44",
    width: 148,
    height: 48,
    fallbackText: "text-sm",
  },
};

export function OperatorLogo({
  tocCode,
  size = "sm",
  decorative = true,
  priority = false,
  className = "",
}: {
  tocCode: string;
  size?: OperatorLogoSize;
  decorative?: boolean;
  priority?: boolean;
  className?: string;
}) {
  const op = resolveOperator(tocCode);
  const styles = SIZE_STYLES[size];

  return (
    <span
      aria-hidden={decorative ? "true" : undefined}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden border border-[var(--border-subtle)] bg-white text-slate-900 [color-scheme:light] ${styles.frame} ${className}`}
    >
      {op.logoPath ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={op.logoPath}
          alt={decorative ? "" : `${op.name} logo`}
          width={styles.width}
          height={styles.height}
          loading={priority ? undefined : "lazy"}
          decoding="async"
          className="h-full w-full object-contain"
        />
      ) : (
        <span
          className={`font-mono font-bold tracking-tight ${styles.fallbackText}`}
          style={{ color: op.accentHex }}
        >
          {op.code}
        </span>
      )}
    </span>
  );
}
