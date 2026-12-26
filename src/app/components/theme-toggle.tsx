"use client";

import { useEffect, useRef } from "react";

export function ThemeToggle() {
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem("meridian-theme");
    const isDark = stored !== "light";
    document.documentElement.classList.toggle("dark", isDark);
    if (buttonRef.current) {
      buttonRef.current.textContent = isDark ? "◐" : "◑";
      buttonRef.current.setAttribute(
        "aria-label",
        `Switch to ${isDark ? "light" : "dark"} theme`,
      );
    }
  }, []);

  function toggle() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem("meridian-theme", next ? "dark" : "light");
    if (buttonRef.current) {
      buttonRef.current.textContent = next ? "◐" : "◑";
      buttonRef.current.setAttribute(
        "aria-label",
        `Switch to ${next ? "light" : "dark"} theme`,
      );
    }
  }

  return (
    <button
      ref={buttonRef}
      className="theme-toggle"
      type="button"
      onClick={toggle}
      aria-label="Toggle color theme"
      title="Toggle color theme"
    >
      ◑
    </button>
  );
}
