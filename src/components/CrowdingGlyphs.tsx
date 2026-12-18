/**
 * Minimal monochrome glyphs that subtly distinguish train-level crowding
 * from station-level crowding across charts and status rows.
 */

export function TrainGlyph({ className = "h-3.5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 14"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Track baseline */}
      <line
        x1="1"
        y1="12.5"
        x2="23"
        y2="12.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeOpacity="0.45"
      />
      {/* Nose + leading carriage */}
      <path
        d="M2.2 10.2C2.2 7.2 3.7 4 6.1 4H8.6V10.2H2.2Z"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      {/* Middle carriage */}
      <rect
        x="10.2"
        y="4"
        width="5.2"
        height="6.2"
        rx="0.6"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      {/* Trailing carriage */}
      <rect
        x="17"
        y="4"
        width="4.8"
        height="6.2"
        rx="0.6"
        stroke="currentColor"
        strokeWidth="1.35"
      />
    </svg>
  );
}

export function StationGlyph({
  className = "h-3.5 w-4",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 20 14"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Arched station concourse roof */}
      <path
        d="M2.5 5.6L10 2L17.5 5.6"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Concourse eaves & clock arch */}
      <line
        x1="3.2"
        y1="5.8"
        x2="16.8"
        y2="5.8"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      {/* Platform columns */}
      <line
        x1="5.2"
        y1="5.8"
        x2="5.2"
        y2="11.5"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <line
        x1="10"
        y1="5.8"
        x2="10"
        y2="11.5"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <line
        x1="14.8"
        y1="5.8"
        x2="14.8"
        y2="11.5"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      {/* Platform base */}
      <line
        x1="1.5"
        y1="12"
        x2="18.5"
        y2="12"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeOpacity="0.65"
      />
    </svg>
  );
}
