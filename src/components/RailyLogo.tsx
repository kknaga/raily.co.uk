"use client";

type LogoSize = "sm" | "md" | "lg";

const ICON_SIZE_CLASSES: Record<LogoSize, string> = {
  sm: "h-6 w-6",
  md: "h-7 w-7",
  lg: "h-9 w-9",
};

const WORD_SIZE_CLASSES: Record<LogoSize, string> = {
  sm: "text-[1.15rem]",
  md: "text-[1.35rem]",
  lg: "text-[1.65rem]",
};

const TLD_SIZE_CLASSES: Record<LogoSize, string> = {
  sm: "text-[0.6875rem]",
  md: "text-[0.75rem]",
  lg: "text-[0.875rem]",
};

function MonochromeTrainEmblem() {
  return (
    <g>
      <rect width="48" height="48" rx="10" fill="var(--train-ink)" />
      {/* Carriage 1 (lead cab nose, ~40% loaded) */}
      <path
        d="M12.5 13H15.5C16.3 13 17 13.7 17 14.5V29.5C17 30.3 16.3 31 15.5 31H8.5C7.7 31 7 30.3 7 29.5V18.5C7 15.46 9.46 13 12.5 13Z"
        stroke="var(--bg-page)"
        strokeWidth="2.2"
        fill="none"
      />
      <rect x="7" y="23.5" width="10" height="7.5" rx="1" fill="var(--bg-page)" />

      {/* Carriage 2 (middle, ~80% loaded) */}
      <rect
        x="19.5"
        y="13"
        width="9"
        height="18"
        rx="1.5"
        stroke="var(--bg-page)"
        strokeWidth="2.2"
        fill="none"
      />
      <rect x="19.5" y="16.8" width="9" height="14.2" rx="1" fill="var(--bg-page)" />

      {/* Carriage 3 (rear, ~55% loaded) */}
      <rect
        x="31"
        y="13"
        width="10"
        height="18"
        rx="1.5"
        stroke="var(--bg-page)"
        strokeWidth="2.2"
        fill="none"
      />
      <rect x="31" y="20.8" width="10" height="10.2" rx="1" fill="var(--bg-page)" />

      {/* Crisp rail track beneath */}
      <rect x="7" y="34.5" width="34" height="2.6" rx="1.3" fill="var(--bg-page)" />
    </g>
  );
}

export function RailyIcon({
  size = "md",
  decorative = false,
  className = "",
}: {
  size?: LogoSize;
  decorative?: boolean;
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden={decorative ? "true" : undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "raily.co.uk"}
      className={`shrink-0 ${ICON_SIZE_CLASSES[size]} ${className}`.trim()}
    >
      <MonochromeTrainEmblem />
    </svg>
  );
}

export function RailyLogo({
  variant = "full",
  size = "md",
  decorative = false,
  className = "",
}: {
  variant?: "full" | "icon";
  size?: LogoSize;
  decorative?: boolean;
  className?: string;
}) {
  if (variant === "icon") {
    return (
      <RailyIcon size={size} decorative={decorative} className={className} />
    );
  }

  return (
    <span
      aria-hidden={decorative ? "true" : undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "raily.co.uk"}
      className={`inline-flex shrink-0 items-center gap-2.5 select-none ${className}`.trim()}
    >
      <RailyIcon size={size} decorative />
      <span className="inline-flex items-baseline leading-none">
        <span
          className={`font-serif font-semibold tracking-[-0.02em] text-[var(--text-primary)] ${WORD_SIZE_CLASSES[size]}`}
        >
          raily
        </span>
        <span
          className={`font-mono font-medium tracking-[0.02em] text-[var(--text-muted)] ${TLD_SIZE_CLASSES[size]}`}
        >
          .co.uk
        </span>
      </span>
    </span>
  );
}
