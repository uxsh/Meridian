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
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="16"
        fill="var(--ink)"
      />
      <g
        fill="none"
        stroke="var(--paper)"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="32" cy="32" r="15.5" strokeWidth="2.8" />
        <ellipse cx="32" cy="32" rx="7.5" ry="15.5" strokeWidth="2.6" />
        <line x1="16.5" y1="32" x2="47.5" y2="32" strokeWidth="2.2" strokeOpacity="0.65" />
      </g>
      <circle cx="32" cy="32" r="3" fill="var(--paper)" />
    </svg>
  );
}
