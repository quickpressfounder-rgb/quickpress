import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, ArrowRight, Check, Loader2 } from "lucide-react";
import { useLanguage } from "../../lib/i18n";

export interface SwipeActionButtonProps {
  label: string;
  hint?: string;
  onConfirm: () => void | Promise<void>;
  loading?: boolean;
  disabled?: boolean;
  color?: "emerald" | "blue" | "zinc" | "amber" | "purple" | "red" | "darkNavy";
  className?: string;
}

export function SwipeActionButton({
  label,
  hint,
  onConfirm,
  loading = false,
  disabled = false,
  color = "emerald",
  className = "",
}: SwipeActionButtonProps) {
  const { t } = useLanguage();
  const containerRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const labelWrapRef = useRef<HTMLDivElement>(null);

  const draggingRef = useRef(false);
  const confirmedRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const startClientXRef = useRef(0);
  const startTimeRef = useRef(0);
  const dragXRef = useRef(0);
  const maxDragRef = useRef(220);
  const hapticTickedRef = useRef(false);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const [isDragging, setIsDragging] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const isPill = color === "darkNavy";
  const thumbWidth = isPill ? 44 : 50;

  const colorStyles = {
    darkNavy: {
      trackBg: "bg-[#09223F] border border-[#123663] shadow-md rounded-full",
      fillBg: "bg-[#0C2D55] rounded-full",
      thumbBg: "bg-[#183D68] border border-[#275283] text-[#8EA6C5] shadow-md rounded-full",
      text: "text-[#A2B8D4] font-bold text-[15px] tracking-normal normal-case",
      subtext: "hidden",
      glow: "shadow-md ring-2 ring-sky-500/30",
    },
    emerald: {
      trackBg: "bg-[#16A34A] border-[#15803D] shadow-md",
      fillBg: "bg-[#15803D]",
      thumbBg: "bg-white text-[#16A34A] shadow-md rounded-full",
      text: "text-white font-black uppercase",
      subtext: "text-emerald-100",
      glow: "shadow-md ring-2 ring-emerald-400/40",
    },
    blue: {
      trackBg: "bg-[#1D4ED8] border-[#1E40AF] shadow-md",
      fillBg: "bg-[#1E40AF]",
      thumbBg: "bg-white text-[#1D4ED8] shadow-md rounded-full",
      text: "text-white font-black uppercase",
      subtext: "text-blue-100",
      glow: "shadow-md ring-2 ring-blue-400/40",
    },
    red: {
      trackBg: "bg-[#DC2626] border-[#B91C1C] shadow-md",
      fillBg: "bg-[#B91C1C]",
      thumbBg: "bg-white text-[#DC2626] shadow-md rounded-full",
      text: "text-white font-black uppercase",
      subtext: "text-red-100",
      glow: "shadow-md ring-2 ring-red-400/40",
    },
    zinc: {
      trackBg: "bg-slate-100 border-slate-200 shadow-2xs",
      fillBg: "bg-slate-900",
      thumbBg: "bg-slate-950 text-white shadow-md border border-slate-900",
      text: "text-slate-900 uppercase",
      subtext: "text-slate-500",
      glow: "shadow-md ring-2 ring-slate-900/20",
    },
    amber: {
      trackBg: "bg-amber-500 border-amber-600 shadow-md",
      fillBg: "bg-amber-600",
      thumbBg: "bg-white text-amber-600 shadow-md rounded-full",
      text: "text-white font-black uppercase",
      subtext: "text-amber-100",
      glow: "shadow-md ring-2 ring-amber-400/40",
    },
    purple: {
      trackBg: "bg-indigo-600 border-indigo-700 shadow-md",
      fillBg: "bg-indigo-700",
      thumbBg: "bg-white text-indigo-600 shadow-md rounded-full",
      text: "text-white font-black uppercase",
      subtext: "text-indigo-100",
      glow: "shadow-md ring-2 ring-indigo-400/40",
    },
  }[color];

  const measureMax = useCallback(() => {
    const rectW = containerRef.current?.getBoundingClientRect().width || 300;
    const max = Math.max(48, Math.round(rectW - thumbWidth - 10));
    maxDragRef.current = max;
    return max;
  }, [thumbWidth]);

  const applyVisualX = useCallback(
    (x: number, animate: boolean) => {
      const max = Math.max(1, maxDragRef.current);
      const clamped = Math.max(0, Math.min(max, x));
      dragXRef.current = clamped;
      const progress = clamped / max;

      if (thumbRef.current) {
        thumbRef.current.style.transition = animate
          ? "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)"
          : "none";
        thumbRef.current.style.transform = `translate3d(${clamped}px, 0, 0)`;
      }
      if (fillRef.current) {
        fillRef.current.style.transition = animate
          ? "width 280ms cubic-bezier(0.22, 1, 0.36, 1)"
          : "none";
        fillRef.current.style.width = `${clamped + thumbWidth + 4}px`;
      }
      if (labelWrapRef.current) {
        labelWrapRef.current.style.transition = animate ? "opacity 200ms ease" : "none";
        labelWrapRef.current.style.opacity = String(Math.max(0.15, 1 - progress * 0.85));
      }
    },
    [thumbWidth],
  );

  const handleStart = useCallback(
    (clientX: number, pId: number | null) => {
      if (disabled || loading || confirmedRef.current || draggingRef.current) return;
      measureMax();
      draggingRef.current = true;
      pointerIdRef.current = pId;
      startClientXRef.current = clientX;
      startTimeRef.current = Date.now();
      hapticTickedRef.current = false;
      setIsDragging(true);
      applyVisualX(0, false);
    },
    [applyVisualX, disabled, loading, measureMax],
  );

  const handleMove = useCallback(
    (clientX: number) => {
      if (!draggingRef.current || disabled || loading || confirmedRef.current) return;
      const max = maxDragRef.current || measureMax();
      const nextX = clientX - startClientXRef.current;
      applyVisualX(nextX, false);

      if (!hapticTickedRef.current && dragXRef.current >= max * 0.65) {
        hapticTickedRef.current = true;
        try {
          if (typeof navigator !== "undefined" && navigator.vibrate) {
            navigator.vibrate(30);
          }
        } catch {}
      }
    },
    [applyVisualX, disabled, loading, measureMax],
  );

  const handleEnd = useCallback(async () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    pointerIdRef.current = null;
    setIsDragging(false);

    const max = measureMax();
    const elapsedMs = Math.max(16, Date.now() - startTimeRef.current);
    const velocity = dragXRef.current / elapsedMs;
    const ok = dragXRef.current >= max * 0.65 || (dragXRef.current >= max * 0.38 && velocity >= 0.45);

    if (ok && !confirmedRef.current) {
      confirmedRef.current = true;
      setConfirmed(true);
      applyVisualX(max, true);
      if (labelWrapRef.current) {
        labelWrapRef.current.style.opacity = "1";
      }
      try {
        if (typeof navigator !== "undefined" && navigator.vibrate) {
          navigator.vibrate([30, 45, 35]);
        }
      } catch {}
      try {
        await onConfirmRef.current();
      } finally {
        setTimeout(() => {
          confirmedRef.current = false;
          setConfirmed(false);
          applyVisualX(0, true);
        }, 900);
      }
    } else {
      hapticTickedRef.current = false;
      applyVisualX(0, true);
    }
  }, [applyVisualX, measureMax]);

  useEffect(() => {
    if (!isDragging) return;

    const onPointerMove = (e: PointerEvent) => {
      if (pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;
      e.preventDefault();
      handleMove(e.clientX);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;
      void handleEnd();
    };
    const onTouchMove = (e: TouchEvent) => {
      const t0 = e.touches[0];
      if (!t0) return;
      e.preventDefault();
      handleMove(t0.clientX);
    };
    const onTouchEnd = () => {
      void handleEnd();
    };

    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("touchcancel", onTouchEnd);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [isDragging, handleMove, handleEnd]);

  return (
    <div
      ref={containerRef}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === "mouse") return;
        e.stopPropagation();
        handleStart(e.clientX, e.pointerId);
      }}
      onTouchStart={(e) => {
        e.stopPropagation();
        if (draggingRef.current) return;
        const t0 = e.touches[0];
        if (t0) handleStart(t0.clientX, null);
      }}
      style={{ touchAction: "none", WebkitUserSelect: "none" }}
      className={`relative h-[56px] w-full select-none touch-none overflow-hidden ${
        isPill ? "rounded-full" : "rounded-2xl"
      } border-2 backdrop-blur-xl transition-all shadow-xl ${colorStyles.trackBg} ${
        isDragging ? colorStyles.glow : ""
      } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-grab active:cursor-grabbing"} ${className}`}
    >
      {/* Dynamic progress fill bar behind thumb */}
      <div
        ref={fillRef}
        style={{ width: `${thumbWidth + 4}px` }}
        className={`absolute inset-y-0 left-0 pointer-events-none ${isPill ? "rounded-full" : "rounded-2xl"} ${colorStyles.fillBg} opacity-95`}
      />

      {/* Shimmer light reflection layer */}
      <div className="absolute inset-0 bg-gradient-to-b from-white/10 via-transparent to-black/20 pointer-events-none" />

      {/* Centered Action Label & Hint */}
      <div
        ref={labelWrapRef}
        className="absolute inset-0 flex flex-col items-center justify-center px-14 pointer-events-none text-center"
      >
        <span
          className={`text-sm font-bold tracking-normal transition-opacity flex items-center justify-center gap-2 ${colorStyles.text}`}
        >
          {loading ? (
            <Loader2 className="size-4.5 animate-spin inline text-white" />
          ) : confirmed ? (
            <Check className="size-4.5 inline text-white stroke-[3.5]" />
          ) : null}
          <span className="truncate">{loading ? t("Processing...") : confirmed ? t("Confirmed!") : t(label)}</span>
          {!loading && !confirmed && color !== "darkNavy" && (
            <span className="inline-flex items-center text-slate-400 animate-pulse font-mono tracking-tighter">
              »»
            </span>
          )}
        </span>
        {hint && !loading && !confirmed && color !== "darkNavy" && (
          <span className={`text-[10px] font-bold tracking-normal truncate max-w-full ${colorStyles.subtext}`}>
            {t(hint)}
          </span>
        )}
      </div>

      {/* Interactive Hardware-Accelerated Thumb */}
      <div
        ref={thumbRef}
        style={{ transform: "translate3d(0px, 0, 0)", willChange: "transform" }}
        className={`pointer-events-none absolute top-1 left-1 bottom-1 ${
          isPill ? "w-[44px] rounded-full" : "w-[50px] rounded-xl"
        } flex items-center justify-center shadow-lg ${colorStyles.thumbBg}`}
      >
        {loading ? (
          <Loader2 className="size-5.5 animate-spin" />
        ) : confirmed ? (
          <Check className="size-6 stroke-[3.5]" />
        ) : isPill ? (
          <ArrowRight className="size-5.5 stroke-[2.8]" />
        ) : (
          <div className="flex items-center justify-center relative">
            <ChevronRight className="size-6 translate-x-0.5 stroke-[3]" />
          </div>
        )}
      </div>
    </div>
  );
}
