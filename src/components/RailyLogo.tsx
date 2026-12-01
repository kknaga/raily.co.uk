"use client";

import { useId } from "react";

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

function PlateEmblem({ clipId }: { clipId: string }) {
  return (
    <g style={{ forcedColorAdjust: "none" }}>
      <g clipPath={`url(#${clipId})`}>
        <rect width="48" height="48" fill="#0C3B66" />
        <rect width="48" height="5" fill="#B4232A" />
        <path
          fillRule="evenodd"
          d="M13.5 11.2H25.2C30.2 11.2 32.8 13.4 32.8 16.9C32.8 19.8 30.8 21.8 27.6 22.5L32.8 31.3C33.3 32.1 33.9 32.4 35.2 32.5V34H29.0L23.5 23.4H20.4V31.5C20.4 32.2 20.9 32.5 22.8 32.5V34H13.5V32.5C15.4 32.5 16.0 32.2 16.0 31.5V13.7C16.0 13.0 15.4 12.7 13.5 12.7ZM20.4 13.1V21.4H24.5C27.0 21.4 28.4 19.7 28.4 17.1C28.4 14.5 27.0 13.1 24.4 13.1Z"
          fill="#F6F4EE"
        />
        <rect
          x="10"
          y="38.2"
          width="28"
          height="1.8"
          fill="#F6F4EE"
          fillOpacity="0.92"
        />
        <rect
          x="10"
          y="41.8"
          width="28"
          height="1.2"
          fill="#F6F4EE"
          fillOpacity="0.52"
        />
      </g>
      <rect
        x="0.5"
        y="0.5"
        width="47"
        height="47"
        rx="2.5"
        stroke="#FFFFFF"
        strokeOpacity="0.14"
      />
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
  const uid = useId().replace(/:/g, "");
  const clipId = `raily-plate-clip-${uid}`;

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
      <defs>
        <clipPath id={clipId}>
          <rect width="48" height="48" rx="3" />
        </clipPath>
      </defs>
      <PlateEmblem clipId={clipId} />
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
