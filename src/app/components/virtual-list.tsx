"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

type VirtualListProps<T> = {
  items: T[];
  itemHeight?: number;
  overscan?: number;
  maxHeight?: number;
  threshold?: number;
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  className?: string;
  ariaLabel?: string;
};

/**
 * Windowed virtual list that renders naturally for modest item counts and activates
 * windowed DOM recycling cleanly when lists exceed `threshold`.
 */
export function VirtualList<T>({
  items,
  itemHeight = 84,
  overscan = 6,
  maxHeight = 560,
  threshold = 45,
  getKey,
  renderItem,
  className,
  ariaLabel,
}: VirtualListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  const handleScroll = useCallback(() => {
    if (!containerRef.current) return;
    setScrollTop(containerRef.current.scrollTop);
  }, []);

  const windowed = useMemo(() => {
    if (items.length <= threshold) {
      return {
        virtualized: false,
        start: 0,
        end: items.length,
        paddingTop: 0,
        paddingBottom: 0,
      };
    }
    const visibleCount = Math.ceil(maxHeight / itemHeight);
    const start = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
    const end = Math.min(items.length, start + visibleCount + overscan * 2);
    return {
      virtualized: true,
      start,
      end,
      paddingTop: start * itemHeight,
      paddingBottom: Math.max(0, (items.length - end) * itemHeight),
    };
  }, [items.length, threshold, maxHeight, itemHeight, scrollTop, overscan]);

  if (!windowed.virtualized) {
    return (
      <div className={className} aria-label={ariaLabel}>
        {items.map((item, idx) => (
          <div key={getKey(item, idx)}>{renderItem(item, idx)}</div>
        ))}
      </div>
    );
  }

  const slice = items.slice(windowed.start, windowed.end);

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className={className}
      aria-label={ariaLabel}
      style={{
        maxHeight,
        overflowY: "auto",
        position: "relative",
      }}
    >
      <div style={{ paddingTop: windowed.paddingTop, paddingBottom: windowed.paddingBottom }}>
        {slice.map((item, localIdx) => {
          const absoluteIdx = windowed.start + localIdx;
          return <div key={getKey(item, absoluteIdx)}>{renderItem(item, absoluteIdx)}</div>;
        })}
      </div>
    </div>
  );
}
