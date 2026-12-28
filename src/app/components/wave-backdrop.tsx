export function WaveBackdrop() {
  return (
    <div className="wave-backdrop" aria-hidden="true">
      <svg
        className="wave-ribbon-svg"
        viewBox="0 0 1440 900"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="ribbon-main" x1="-80" y1="620" x2="1520" y2="290" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: "var(--wave-main-1)" }} stopOpacity="0.14" />
            <stop offset="24%" style={{ stopColor: "var(--wave-main-2)" }} stopOpacity="0.72" />
            <stop offset="48%" style={{ stopColor: "var(--wave-main-3)" }} stopOpacity="0.88" />
            <stop offset="72%" style={{ stopColor: "var(--wave-main-4)" }} stopOpacity="0.92" />
            <stop offset="88%" style={{ stopColor: "var(--wave-main-5)" }} stopOpacity="0.78" />
            <stop offset="100%" style={{ stopColor: "var(--wave-main-6)" }} stopOpacity="0.2" />
          </linearGradient>
          <linearGradient id="ribbon-edge" x1="0" y1="540" x2="1440" y2="330" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: "var(--wave-edge-1)" }} stopOpacity="0" />
            <stop offset="30%" style={{ stopColor: "var(--wave-edge-2)" }} stopOpacity="0.75" />
            <stop offset="56%" style={{ stopColor: "var(--wave-edge-3)" }} stopOpacity="0.95" />
            <stop offset="78%" style={{ stopColor: "var(--wave-edge-2)" }} stopOpacity="0.78" />
            <stop offset="100%" style={{ stopColor: "var(--wave-edge-1)" }} stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ribbon-deep" x1="120" y1="860" x2="1380" y2="420" gradientUnits="userSpaceOnUse">
            <stop offset="0%" style={{ stopColor: "var(--wave-deep-1)" }} stopOpacity="0" />
            <stop offset="36%" style={{ stopColor: "var(--wave-deep-2)" }} stopOpacity="0.58" />
            <stop offset="68%" style={{ stopColor: "var(--wave-deep-3)" }} stopOpacity="0.48" />
            <stop offset="100%" style={{ stopColor: "var(--wave-deep-4)" }} stopOpacity="0" />
          </linearGradient>
          <filter id="wave-soft" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="24" />
          </filter>
          <filter id="wave-glow" x="-15%" y="-15%" width="130%" height="130%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>

        <path
          d="M-120 710 C 210 610, 420 430, 740 460 C 1060 490, 1210 260, 1580 310 L 1580 620 C 1230 560, 1020 720, 680 680 C 370 640, 180 820, -120 840 Z"
          fill="url(#ribbon-deep)"
          filter="url(#wave-soft)"
        />
        <path
          d="M-140 660 C 190 540, 430 390, 770 435 C 1090 478, 1240 245, 1590 295"
          stroke="url(#ribbon-main)"
          strokeWidth="128"
          strokeLinecap="round"
          filter="url(#wave-soft)"
          opacity="0.72"
        />
        <path
          d="M-120 690 C 230 570, 460 420, 810 462 C 1120 500, 1265 280, 1580 340"
          stroke="url(#ribbon-main)"
          strokeWidth="44"
          strokeLinecap="round"
          filter="url(#wave-glow)"
          opacity="0.86"
        />
        <path
          d="M-100 662 C 250 538, 470 396, 800 440 C 1115 482, 1258 262, 1580 318"
          stroke="url(#ribbon-edge)"
          strokeWidth="2.6"
          strokeLinecap="round"
          opacity="0.95"
        />
        <path
          d="M-80 724 C 260 612, 510 480, 835 508 C 1150 535, 1280 330, 1580 375"
          stroke="url(#ribbon-edge)"
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.55"
        />
      </svg>
    </div>
  );
}
