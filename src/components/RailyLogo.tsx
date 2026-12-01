"use client";

import { useId } from "react";

type LogoSize = "sm" | "md" | "lg";

const ICON_SIZE_CLASSES: Record<LogoSize, string> = {
  sm: "h-6 w-6",
  md: "h-7 w-7",
  lg: "h-9 w-9",
};

const FULL_SIZE_CLASSES: Record<LogoSize, string> = {
  sm: "h-6 w-auto",
  md: "h-8 w-auto",
  lg: "h-10 w-auto",
};

function BadgeMark({ gradientId }: { gradientId: string }) {
  return (
    <g style={{ forcedColorAdjust: "none" }}>
      <rect width="48" height="48" rx="11.5" fill={`url(#${gradientId})`} />
      <rect
        x="0.75"
        y="0.75"
        width="46.5"
        height="46.5"
        rx="10.75"
        stroke="#FFFFFF"
        strokeOpacity="0.14"
        strokeWidth="1.5"
      />
      <path
        d="M9.2 38.8V25.2A16 16 0 0 1 25.2 9.2H38.8L36.8 14H25.2A11.2 11.2 0 0 0 14 25.2V38.8Z"
        fill="#FFFFFF"
      />
      <path
        d="M17.4 38.8V25.2A7.8 7.8 0 0 1 25.2 17.4H35.4L33.4 22.2H25.2A3 3 0 0 0 22.2 25.2V38.8Z"
        fill="#FFFFFF"
      />
      <circle cx="33.2" cy="33.2" r="5" fill="#FF5E63" />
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
  const gradientId = `raily-icon-badge-${uid}`;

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
        <linearGradient
          id={gradientId}
          x1="0"
          y1="0"
          x2="48"
          y2="48"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#004B9C" />
          <stop offset="100%" stopColor="#002D62" />
        </linearGradient>
      </defs>
      <BadgeMark gradientId={gradientId} />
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
  const uid = useId().replace(/:/g, "");
  const gradientId = `raily-full-badge-${uid}`;

  if (variant === "icon") {
    return (
      <RailyIcon size={size} decorative={decorative} className={className} />
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 172 36"
      fill="none"
      aria-hidden={decorative ? "true" : undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "raily.co.uk"}
      className={`shrink-0 ${FULL_SIZE_CLASSES[size]} ${className}`.trim()}
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="0"
          y1="0"
          x2="48"
          y2="48"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#004B9C" />
          <stop offset="100%" stopColor="#002D62" />
        </linearGradient>
      </defs>

      <g transform="scale(0.75)">
        <BadgeMark gradientId={gradientId} />
      </g>

      {/* Bespoke geometric vector wordmark: raily */}
      <g style={{ fill: "var(--text-primary)" }}>
        <path d="M46.5 26.5V18.7A7.2 7.2 0 0 1 53.7 11.5H58.3L56.9 14.9H53.7A3.8 3.8 0 0 0 49.9 18.7V26.5Z" />
        <path
          fillRule="evenodd"
          d="M74.0 11.5V26.5H70.6V25.28A7.5 7.5 0 1 1 70.6 12.72V11.5ZM66.5 14.9A4.1 4.1 0 1 0 66.5 23.1A4.1 4.1 0 1 0 66.5 14.9Z"
        />
        <circle cx="79.5" cy="7.3" r="1.95" />
        <rect x="77.8" y="11.5" width="3.4" height="15" />
        <rect x="84.8" y="5.5" width="3.4" height="21" />
        <path d="M91.9 11.5H95.3V19A4.1 4.1 0 0 0 103.5 19V11.5H106.9V25.8A7.2 7.2 0 0 1 99.7 33H93.1L94.5 29.6H99.7A3.8 3.8 0 0 0 103.5 25.8V25.28A7.5 7.5 0 0 1 91.9 19Z" />
      </g>

      {/* UK Railway Destination Plate: [• CO.UK] */}
      <rect
        x="114"
        y="10.8"
        width="55"
        height="16.4"
        rx="4.5"
        strokeWidth="1"
        style={{
          fill: "color-mix(in srgb, var(--rail-blue) 9%, transparent)",
          stroke: "color-mix(in srgb, var(--rail-blue) 24%, transparent)",
        }}
      />
      <circle
        cx="120.2"
        cy="21.5"
        r="1.6"
        style={{ fill: "var(--signal-crimson)" }}
      />
      <path
        d="M131.0 16.86A3.2 3.2 0 1 0 131.0 21.14"
        strokeWidth="1.8"
        strokeLinecap="butt"
        style={{ stroke: "var(--rail-blue)" }}
      />
      <circle
        cx="137.3"
        cy="19"
        r="3.2"
        strokeWidth="1.8"
        style={{ stroke: "var(--rail-blue)" }}
      />
      <circle
        cx="143.8"
        cy="22.1"
        r="1.05"
        style={{ fill: "var(--rail-blue)" }}
      />
      <path
        d="M147.2 14.9V19.3A2.9 2.9 0 0 0 153.0 19.3V14.9"
        strokeWidth="1.8"
        strokeLinecap="butt"
        style={{ stroke: "var(--rail-blue)" }}
      />
      <g style={{ fill: "var(--rail-blue)" }}>
        <rect x="155.8" y="14.9" width="1.8" height="8.2" />
        <path d="M161.1 14.9H163.7L157.6 20.1V17.9Z" />
        <path d="M158.8 18.8L163.8 23.1H161.2L157.6 19.7Z" />
      </g>
    </svg>
  );
}
