export function MeridianIcon({
  size = 28,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="m-icon-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2B8CFF" />
          <stop offset="52%" stopColor="#0071E3" />
          <stop offset="100%" stopColor="#004999" />
        </linearGradient>
        <linearGradient id="m-icon-rim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.06" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#m-icon-bg)" />
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="15.25"
        fill="none"
        stroke="url(#m-icon-rim)"
        strokeWidth="1.5"
      />
      <g
        fill="none"
        stroke="#FFFFFF"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="32" cy="32" r="17.5" strokeWidth="2.8" strokeOpacity="0.92" />
        <ellipse
          cx="32"
          cy="32"
          rx="8.5"
          ry="17.5"
          strokeWidth="2.8"
          strokeOpacity="0.98"
        />
        <line
          x1="14.5"
          y1="32"
          x2="49.5"
          y2="32"
          strokeWidth="2.2"
          strokeOpacity="0.58"
        />
      </g>
      <circle cx="32" cy="32" r="3.4" fill="#FFFFFF" />
    </svg>
  );
}
