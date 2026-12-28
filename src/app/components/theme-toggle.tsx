"use client";

import { useEffect } from "react";

function applyTheme(nextDark: boolean) {
  document.documentElement.classList.toggle("dark", nextDark);
  document.documentElement.style.colorScheme = nextDark ? "dark" : "light";
}

function readStoredDark(): boolean {
  try {
    return window.localStorage.getItem("meridian-theme") !== "light";
  } catch {
    return document.documentElement.classList.contains("dark");
  }
}

export function ThemeToggle() {
  useEffect(() => {
    applyTheme(readStoredDark());

    function onStorage(event: StorageEvent) {
      if (event.key === "meridian-theme") {
        applyTheme(event.newValue !== "light");
      }
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  function toggle() {
    const next = !document.documentElement.classList.contains("dark");
    applyTheme(next);
    try {
      window.localStorage.setItem("meridian-theme", next ? "dark" : "light");
    } catch {
      // Ignore storage failures inside restricted iframes or private mode.
    }
  }

  return (
    <button
      className="theme-toggle"
      type="button"
      onClick={toggle}
      aria-label="Toggle color theme"
      title="Toggle color theme"
    >
      <svg
        className="theme-icon-sun"
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="4.5" />
        <path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
      <svg
        className="theme-icon-moon"
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
      </svg>
    </button>
  );
}
