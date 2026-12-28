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
        <linearGradient id="mlg-base" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E2952" stopOpacity="0.96" />
          <stop offset="48%" stopColor="#111936" stopOpacity="0.94" />
          <stop offset="100%" stopColor="#09071A" stopOpacity="0.98" />
        </linearGradient>
        <radialGradient id="mlg-cobalt" cx="0.24" cy="0.2" r="0.72">
          <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.88" />
          <stop offset="42%" stopColor="#3B82F6" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#3B82F6" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="mlg-violet" cx="0.82" cy="0.86" r="0.76">
          <stop offset="0%" stopColor="#C084FC" stopOpacity="0.9" />
          <stop offset="40%" stopColor="#7C3AED" stopOpacity="0.62" />
          <stop offset="100%" stopColor="#4F46E5" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="mlg-rim" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.88" />
          <stop offset="28%" stopColor="#BAE6FD" stopOpacity="0.38" />
          <stop offset="68%" stopColor="#A78BFA" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.66" />
        </linearGradient>
        <linearGradient id="mlg-sheen" x1="32" y1="4" x2="32" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.46" />
          <stop offset="55%" stopColor="#E0E7FF" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="mlg-orbit" x1="14" y1="14" x2="50" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
          <stop offset="55%" stopColor="#DBEAFE" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#E9D5FF" stopOpacity="0.88" />
        </linearGradient>
        <clipPath id="mlg-clip">
          <rect x="2" y="2" width="60" height="60" rx="18" />
        </clipPath>
      </defs>

      <g clipPath="url(#mlg-clip)">
        <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#mlg-base)" />
        <rect x="2" y="2" width="60" height="60" fill="url(#mlg-cobalt)" />
        <rect x="2" y="2" width="60" height="60" fill="url(#mlg-violet)" />
        {/* Soft upper glass meniscus highlight */}
        <path
          d="M2 18 C2 9.2 9.2 2 18 2 H46 C54.8 2 62 9.2 62 18 V24 C49 30.5 15 30.5 2 24 Z"
          fill="url(#mlg-sheen)"
        />
        {/* Subtle bottom caustic reflection */}
        <ellipse cx="34" cy="60" rx="22" ry="7" fill="#C084FC" fillOpacity="0.34" />
      </g>

      {/* Iridescent refractive border rim */}
      <rect
        x="2.75"
        y="2.75"
        width="58.5"
        height="58.5"
        rx="17.25"
        fill="none"
        stroke="url(#mlg-rim)"
        strokeWidth="1.5"
      />
      <rect
        x="4.25"
        y="4.25"
        width="55.5"
        height="55.5"
        rx="15.75"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.14"
        strokeWidth="0.75"
      />

      {/* Luminous Meridian mark */}
      <g
        fill="none"
        stroke="url(#mlg-orbit)"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="32" cy="32" r="16.5" strokeWidth="2.6" strokeOpacity="0.92" />
        <ellipse cx="32" cy="32" rx="8" ry="16.5" strokeWidth="2.6" strokeOpacity="0.98" />
        <line x1="15.5" y1="32" x2="48.5" y2="32" strokeWidth="2.1" strokeOpacity="0.62" />
      </g>
      <circle cx="32" cy="32" r="5.6" fill="#93C5FD" fillOpacity="0.35" />
      <circle cx="32" cy="32" r="3.2" fill="#FFFFFF" />
    </svg>
  );
}
