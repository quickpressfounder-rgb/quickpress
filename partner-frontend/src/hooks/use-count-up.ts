import { useEffect, useRef, useState } from "react";

/**
 * Counter animation used across the partner dashboard metric cards.
 * Pure UI — eases a number from 0 to `value` once the component mounts.
 */
export function useCountUp(value: number, duration = 900) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState(safeValue);
  const frame = useRef<number | null>(null);
  const fallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentRef = useRef(safeValue);

  useEffect(() => {
    if (frame.current) cancelAnimationFrame(frame.current);
    if (fallbackTimer.current) clearTimeout(fallbackTimer.current);

    if (
      duration <= 0 ||
      (typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches)
    ) {
      currentRef.current = safeValue;
      setDisplay(safeValue);
      return;
    }

    const fromValue = Number.isFinite(currentRef.current) ? currentRef.current : 0;
    if (fromValue === safeValue) {
      setDisplay(safeValue);
      return;
    }

    let animStart: number | null = null;
    const tick = (now: number) => {
      if (animStart === null) animStart = now;
      const progress = Math.max(0, Math.min(1, (now - animStart) / duration));
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(fromValue + (safeValue - fromValue) * eased);
      currentRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        frame.current = requestAnimationFrame(tick);
      } else {
        currentRef.current = safeValue;
        setDisplay(safeValue);
      }
    };

    frame.current = requestAnimationFrame(tick);
    fallbackTimer.current = setTimeout(() => {
      if (frame.current) cancelAnimationFrame(frame.current);
      currentRef.current = safeValue;
      setDisplay(safeValue);
    }, duration + 80);

    return () => {
      if (frame.current) cancelAnimationFrame(frame.current);
      if (fallbackTimer.current) clearTimeout(fallbackTimer.current);
    };
  }, [safeValue, duration]);

  return display;
}
