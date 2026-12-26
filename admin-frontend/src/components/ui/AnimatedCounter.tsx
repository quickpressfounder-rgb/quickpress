import { useEffect, useRef, useState } from "react";

export function AnimatedCounter({
  value,
  format = "number",
  prefix = "",
  suffix = "",
  decimals = 0,
  durationMs = 520,
  className = "",
}: {
  value: number;
  format?: "number" | "inr" | "percent";
  prefix?: string;
  suffix?: string;
  decimals?: number;
  durationMs?: number;
  className?: string;
}) {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState<number>(safeTarget);
  const prevRef = useRef<number>(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion) {
      setDisplay(safeTarget);
      prevRef.current = safeTarget;
      return;
    }

    const from = mountedRef.current ? prevRef.current : 0;
    mountedRef.current = true;
    const to = safeTarget;

    if (from === to) {
      setDisplay(to);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out matching QuickPress restrained motion curve
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = from + (to - from) * eased;
      setDisplay(progress < 1 ? current : to);

      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevRef.current = to;
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      prevRef.current = to;
    };
  }, [safeTarget, durationMs]);

  const rounded =
    decimals > 0
      ? Number(display.toFixed(decimals))
      : Math.round(display);

  if (format === "inr") {
    const absText = Math.abs(rounded).toLocaleString("en-IN", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    const sign = rounded < 0 ? "-" : "";
    return (
      <span className={className}>
        {prefix}
        {sign}₹{absText}
        {suffix}
      </span>
    );
  }

  if (format === "percent") {
    return (
      <span className={className}>
        {prefix}
        {rounded.toLocaleString("en-IN", {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        })}
        %{suffix}
      </span>
    );
  }

  return (
    <span className={className}>
      {prefix}
      {rounded.toLocaleString("en-IN", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
      {suffix}
    </span>
  );
}

