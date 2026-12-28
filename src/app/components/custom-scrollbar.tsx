"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from "react";

const MIN_THUMB_PX = 40;
const SCROLLABLE_THRESHOLD_PX = 24;
const EDGE_REVEAL_PX = 22;
const HIDE_DELAY_MS = 850;

export function CustomScrollbar() {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<{ startY: number; startScrollTop: number } | null>(null);
  const hoveringRef = useRef(false);
  const edgeNearRef = useRef(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [state, setState] = useState({
    visible: false,
    active: false,
    hovered: false,
    thumbHeight: MIN_THUMB_PX,
    thumbTop: 0,
  });

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("has-custom-scrollbar");

    let rafId = 0;

    function clearHideTimer() {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    }

    function scheduleHide(delay = HIDE_DELAY_MS) {
      clearHideTimer();
      hideTimerRef.current = setTimeout(() => {
        if (draggingRef.current || hoveringRef.current || edgeNearRef.current) return;
        setState((prev) => (prev.active ? { ...prev, active: false } : prev));
      }, delay);
    }

    function measure(markActive: boolean) {
      const scrollHeight = document.documentElement.scrollHeight;
      const clientHeight = window.innerHeight;
      const maxScroll = scrollHeight - clientHeight;

      if (maxScroll <= SCROLLABLE_THRESHOLD_PX) {
        setState((prev) =>
          prev.visible || prev.active || prev.hovered
            ? { visible: false, active: false, hovered: false, thumbHeight: MIN_THUMB_PX, thumbTop: 0 }
            : prev,
        );
        return;
      }

      const trackHeight = trackRef.current?.clientHeight ?? Math.max(clientHeight - 24, 80);
      const ratio = clientHeight / scrollHeight;
      const thumbHeight = Math.max(MIN_THUMB_PX, Math.round(trackHeight * ratio));
      const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
      const scrollRatio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      const thumbTop = Math.round(scrollRatio * maxThumbTop);

      setState((prev) => ({
        visible: true,
        active:
          markActive ||
          Boolean(draggingRef.current) ||
          hoveringRef.current ||
          edgeNearRef.current
            ? true
            : prev.active,
        hovered: hoveringRef.current || edgeNearRef.current,
        thumbHeight,
        thumbTop,
      }));

      if (markActive && !draggingRef.current && !hoveringRef.current && !edgeNearRef.current) {
        scheduleHide(HIDE_DELAY_MS);
      }
    }

    function scheduleMeasure(markActive = false) {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => measure(markActive));
    }

    const onScroll = () => scheduleMeasure(true);
    const onResize = () => scheduleMeasure(false);
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const nearRight = window.innerWidth - event.clientX <= EDGE_REVEAL_PX;
      if (nearRight !== edgeNearRef.current) {
        edgeNearRef.current = nearRight;
        if (nearRight) {
          clearHideTimer();
          scheduleMeasure(true);
        } else if (!hoveringRef.current && !draggingRef.current) {
          setState((prev) => (prev.hovered ? { ...prev, hovered: false } : prev));
          scheduleHide(420);
        }
      }
    };
    const onPointerLeaveWindow = () => {
      if (!edgeNearRef.current && !hoveringRef.current) return;
      edgeNearRef.current = false;
      hoveringRef.current = false;
      setState((prev) => (prev.hovered ? { ...prev, hovered: false } : prev));
      if (!draggingRef.current) scheduleHide(300);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeaveWindow);

    const resizeObserver = new ResizeObserver(() => scheduleMeasure(false));
    resizeObserver.observe(document.body);

    const mutationObserver = new MutationObserver(() => scheduleMeasure(false));
    mutationObserver.observe(document.body, { childList: true, subtree: true });

    scheduleMeasure(false);

    return () => {
      html.classList.remove("has-custom-scrollbar");
      if (rafId) cancelAnimationFrame(rafId);
      clearHideTimer();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeaveWindow);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, []);

  function onRailPointerEnter() {
    hoveringRef.current = true;
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    setState((prev) => (prev.visible ? { ...prev, active: true, hovered: true } : prev));
  }

  function onRailPointerLeave() {
    hoveringRef.current = false;
    setState((prev) => ({ ...prev, hovered: edgeNearRef.current }));
    if (draggingRef.current || edgeNearRef.current) return;
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      if (!draggingRef.current && !hoveringRef.current && !edgeNearRef.current) {
        setState((prev) => (prev.active ? { ...prev, active: false } : prev));
      }
    }, 450);
  }

  function onThumbPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    draggingRef.current = {
      startY: event.clientY,
      startScrollTop: window.scrollY,
    };
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    setState((prev) => ({ ...prev, active: true, hovered: true }));
    document.body.classList.add("is-custom-scrolling");
  }

  function onThumbPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = draggingRef.current;
    const track = trackRef.current;
    if (!drag || !track) return;

    const scrollHeight = document.documentElement.scrollHeight;
    const clientHeight = window.innerHeight;
    const maxScroll = Math.max(0, scrollHeight - clientHeight);
    const maxThumbTop = Math.max(1, track.clientHeight - state.thumbHeight);
    const deltaY = event.clientY - drag.startY;
    const nextScrollTop = drag.startScrollTop + (deltaY / maxThumbTop) * maxScroll;

    window.scrollTo({
      top: Math.min(maxScroll, Math.max(0, nextScrollTop)),
      behavior: "instant" as ScrollBehavior,
    });
  }

  function onThumbPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    draggingRef.current = null;
    document.body.classList.remove("is-custom-scrolling");
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (hoveringRef.current || edgeNearRef.current) return;
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => {
      if (!draggingRef.current && !hoveringRef.current && !edgeNearRef.current) {
        setState((prev) => (prev.active ? { ...prev, active: false, hovered: false } : prev));
      }
    }, 700);
  }

  function onTrackClick(event: ReactMouseEvent<HTMLDivElement>) {
    const track = trackRef.current;
    if (!track || event.target !== track) return;
    const rect = track.getBoundingClientRect();
    const clickY = event.clientY - rect.top - state.thumbHeight / 2;
    const maxThumbTop = Math.max(1, rect.height - state.thumbHeight);
    const ratio = Math.min(1, Math.max(0, clickY / maxThumbTop));
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo({ top: ratio * maxScroll, behavior: "smooth" });
  }

  return (
    <div
      ref={trackRef}
      className={`custom-scrollbar-rail${state.visible ? " visible" : ""}${state.active ? " active" : ""}${state.hovered ? " hovered" : ""}`}
      aria-hidden="true"
      onClick={onTrackClick}
      onPointerEnter={onRailPointerEnter}
      onPointerLeave={onRailPointerLeave}
    >
      <div
        className="custom-scrollbar-thumb"
        style={{
          height: `${state.thumbHeight}px`,
          transform: `translate3d(0, ${state.thumbTop}px, 0)`,
        }}
        onPointerDown={onThumbPointerDown}
        onPointerMove={onThumbPointerMove}
        onPointerUp={onThumbPointerUp}
        onPointerCancel={onThumbPointerUp}
      />
    </div>
  );
}
