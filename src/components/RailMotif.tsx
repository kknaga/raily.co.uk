export function RailTrackGlyph({ className = "h-2.5 w-7" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 28 10"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      <line
        x1="6"
        y1="5"
        x2="22"
        y2="5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle
        cx="4"
        cy="5"
        r="2.5"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="var(--bg-surface)"
      />
      <circle cx="14" cy="5" r="1.5" fill="currentColor" />
      <circle
        cx="24"
        cy="5"
        r="2.5"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="var(--bg-surface)"
      />
    </svg>
  );
}

export function StationBoardGlyph({
  className = "h-3.5 w-4",
}: {
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 18 14"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      <rect
        x="1.5"
        y="2"
        width="15"
        height="5.5"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <line
        x1="9"
        y1="7.5"
        x2="9"
        y2="12.5"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <line
        x1="5.5"
        y1="12.5"
        x2="12.5"
        y2="12.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
      />
    </svg>
  );
}
