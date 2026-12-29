"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/app/components/use-focus-trap";

function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

function projectMomentum(velocityPxPerSec: number, decelerationRate = 0.992): number {
  return (velocityPxPerSec / 1000) * (decelerationRate / (1 - decelerationRate));
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type HistoryPoint = { x: number; t: number };

/**
 * Translucent Liquid Glass slide-over sheet implementing Apple Fluid Interfaces physics:
 * - 1:1 Pointer Events horizontal drag with grab-offset tracking
 * - Rubber-band resistance when pulled left past the resting edge
 * - Exponential-decay momentum projection on release
 * - Interruptible spring settle carrying release velocity
 * - Symmetric enter/exit path + Escape/Tab focus trap
 * - Respects prefers-reduced-motion with an instant opacity cross-fade
 */
export function GlassSheet({
  open,
  onClose,
  title,
  subtitle,
  ariaLabel,
  width = "min(560px, 96vw)",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  ariaLabel: string;
  width?: string;
  children: ReactNode;
}) {
  const [rendered, setRendered] = useState(open);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const xRef = useRef(0);
  const vRef = useRef(0);
  const widthRef = useRef(520);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startOffset: number;
    history: HistoryPoint[];
  } | null>(null);

  const stopSpring = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const applyTransform = useCallback((x: number, backdropOpacityFactor = 1) => {
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    if (panel) {
      panel.style.transform = `translate3d(${x}px, 0, 0)`;
    }
    if (backdrop) {
      const w = Math.max(240, widthRef.current);
      const progress = Math.max(0, Math.min(1, 1 - Math.max(0, x) / w));
      backdrop.style.opacity = String(progress * backdropOpacityFactor);
    }
  }, []);

  const animateSpringTo = useCallback(
    (
      target: number,
      initialVelocity: number,
      options: { dampingRatio: number; response: number; onComplete?: () => void },
    ) => {
      stopSpring();
      const { dampingRatio, response, onComplete } = options;
      const omega = (2 * Math.PI) / response;
      const stiffness = omega * omega;
      const damping = 2 * dampingRatio * omega;
      vRef.current = initialVelocity;

      let lastTime = performance.now();
      const step = (now: number) => {
        const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        const displacement = xRef.current - target;
        const accel = -stiffness * displacement - damping * vRef.current;
        vRef.current += accel * dt;
        xRef.current += vRef.current * dt;

        if (Math.abs(xRef.current - target) < 0.45 && Math.abs(vRef.current) < 6) {
          xRef.current = target;
          vRef.current = 0;
          applyTransform(target);
          rafRef.current = null;
          onComplete?.();
          return;
        }
        applyTransform(xRef.current);
        rafRef.current = requestAnimationFrame(step);
      };
      rafRef.current = requestAnimationFrame(step);
    },
    [applyTransform, stopSpring],
  );

  const dragDismissedRef = useRef(false);

  // Sync mount/unmount with symmetric spring enter/exit
  useEffect(() => {
    if (open) {
      dragDismissedRef.current = false;
      const frame = requestAnimationFrame(() => setRendered(true));
      return () => cancelAnimationFrame(frame);
    }
    if (!rendered) return;
    if (dragDismissedRef.current || prefersReducedMotion()) {
      dragDismissedRef.current = false;
      const frame = requestAnimationFrame(() => setRendered(false));
      return () => cancelAnimationFrame(frame);
    }
    const w = panelRef.current?.getBoundingClientRect().width || widthRef.current || 520;
    widthRef.current = w;
    animateSpringTo(w + 24, vRef.current, {
      dampingRatio: 1.0,
      response: 0.28,
      onComplete: () => setRendered(false),
    });
    return () => stopSpring();
  }, [open, rendered, animateSpringTo, stopSpring]);

  // Run entrance spring after portal mounts
  useEffect(() => {
    if (!open || !rendered) return;
    const panel = panelRef.current;
    if (!panel) return;

    const w = panel.getBoundingClientRect().width || 520;
    widthRef.current = w;

    if (prefersReducedMotion()) {
      xRef.current = 0;
      vRef.current = 0;
      panel.style.transform = "none";
      if (backdropRef.current) backdropRef.current.style.opacity = "1";
      return;
    }

    xRef.current = w + 18;
    applyTransform(xRef.current);
    animateSpringTo(0, 0, { dampingRatio: 0.94, response: 0.34 });

    return () => stopSpring();
  }, [open, rendered, animateSpringTo, applyTransform, stopSpring]);

  // Lock body scroll while sheet is mounted
  useEffect(() => {
    if (!rendered) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [rendered]);

  useFocusTrap(panelRef, open && rendered, onClose);

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (prefersReducedMotion()) return;
    // Do not hijack clicks on interactive buttons/links inside the handle header
    if (
      event.target instanceof Element &&
      event.target.closest("button, a, input, select, textarea")
    ) {
      return;
    }
    stopSpring();
    // Sync offset from the rendered transform so mid-flight catches never jump
    const panel = panelRef.current;
    if (panel) {
      const mat = getComputedStyle(panel).transform;
      if (mat && mat !== "none") {
        const parsed = new DOMMatrixReadOnly(mat);
        xRef.current = parsed.m41;
      }
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startOffset: xRef.current,
      history: [{ x: event.clientX, t: performance.now() }],
    };
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const delta = event.clientX - drag.startX;
    const rawX = drag.startOffset + delta;
    const w = Math.max(240, widthRef.current);
    // Rubber-band when dragged left past resting position; 1:1 tracking when dragged right
    const nextX = rawX < 0 ? -rubberband(-rawX, w, 0.45) : rawX;
    xRef.current = nextX;
    applyTransform(nextX);

    const now = performance.now();
    drag.history.push({ x: event.clientX, t: now });
    if (drag.history.length > 6) drag.history.shift();
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const cancelled = event.type === "pointercancel";
    const hist = drag.history;
    const now = performance.now();
    const last = hist[hist.length - 1];
    const prev = hist.length >= 2 ? hist[hist.length - 2] : undefined;
    // A finger that rested >50ms before lifting has zero release velocity
    const rested = !last || now - last.t > 50;
    let velocity = 0;
    if (!cancelled && !rested && prev && last) {
      const dt = Math.max(0.008, (last.t - prev.t) / 1000);
      velocity = (last.x - prev.x) / dt;
    }

    const w = Math.max(240, widthRef.current);
    const projected = xRef.current + projectMomentum(velocity);
    // Quick flick back toward rest always cancels dismiss, even past the distance threshold
    const flickedBack = velocity < -220;
    if (!cancelled && !flickedBack && (projected > w * 0.36 || velocity > 520)) {
      dragDismissedRef.current = true;
      animateSpringTo(w + 24, velocity, {
        dampingRatio: 1.0,
        response: 0.26,
        onComplete: () => {
          onClose();
        },
      });
    } else {
      const hasFlick = Math.abs(velocity) > 320;
      animateSpringTo(0, cancelled ? 0 : velocity, {
        dampingRatio: hasFlick ? 0.84 : 1.0,
        response: 0.32,
      });
    }
  }

  if (!rendered || typeof document === "undefined") return null;

  return createPortal(
    <div className="glass-sheet-root" role="dialog" aria-modal="true" aria-label={ariaLabel}>
      <div
        ref={backdropRef}
        className="glass-sheet-backdrop"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        className="glass-sheet-panel"
        style={{ width }}
        tabIndex={-1}
      >
        <div
          className="glass-sheet-head"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          <span className="glass-sheet-grabber" aria-hidden="true" />
          <div className="glass-sheet-titles">
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="small-button"
            onClick={onClose}
            aria-label={`Close ${title}`}
          >
            Done
          </button>
        </div>
        <div className="glass-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
