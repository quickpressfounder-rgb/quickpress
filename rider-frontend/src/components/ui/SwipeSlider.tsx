import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Loader2 } from "lucide-react";

interface SwipeSliderProps {
  label: string;
  doneLabel?: string;
  variant?: "yellow" | "blue" | "green";
  disabled?: boolean;
  onComplete: () => void | Promise<void>;
}

/**
 * 120 FPS tactile swipe-to-confirm pill slider engineered for Android WebView, iOS, and Desktop:
 * - Zero React state churn during drag (direct GPU `translate3d` updates via refs)
 * - Window-scoped move/end listeners with `{ passive: false }` horizontal lock so scroll/back gestures never cancel drags
 * - Works smoothly on fast flicks as well as deliberate full drags
 */
export const SwipeSlider: React.FC<SwipeSliderProps> = ({
  label,
  doneLabel,
  variant = "yellow",
  disabled = false,
  onComplete,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const labelRef = useRef<HTMLDivElement | null>(null);

  const draggingRef = useRef(false);
  const completedRef = useRef(false);
  const activeModeRef = useRef<"pointer" | "touch" | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const startClientXRef = useRef(0);
  const startDragXRef = useRef(0);
  const startTimeRef = useRef(0);
  const dragXRef = useRef(0);
  const maxSlideRef = useRef(220);
  const thresholdTickedRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const [isDragging, setIsDragging] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const trackClass =
    variant === "blue"
      ? "bg-[#2563EB] text-white"
      : variant === "green"
        ? "bg-[#16A34A] text-white"
        : "bg-[#FACC15] text-slate-950";

  const fillClass =
    variant === "blue"
      ? "bg-[#1D4ED8]"
      : variant === "green"
        ? "bg-[#15803D]"
        : "bg-[#EAB308]";

  const thumbIconClass =
    variant === "blue"
      ? "text-[#2563EB]"
      : variant === "green"
        ? "text-[#16A34A]"
        : "text-slate-950";

  const measureMaxSlide = useCallback(() => {
    const trackW = trackRef.current?.getBoundingClientRect().width || trackRef.current?.clientWidth || 300;
    const thumbW = thumbRef.current?.getBoundingClientRect().width || thumbRef.current?.clientWidth || 40;
    const max = Math.max(48, Math.round(trackW - thumbW - 12));
    maxSlideRef.current = max;
    return max;
  }, []);

  const applyVisualX = useCallback((x: number, animate: boolean) => {
    const max = Math.max(1, maxSlideRef.current);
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
        ? "width 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease"
        : "none";
      fillRef.current.style.width = `${clamped + 46}px`;
      fillRef.current.style.opacity = clamped > 2 ? "1" : "0";
    }
    if (labelRef.current) {
      labelRef.current.style.transition = animate ? "opacity 220ms ease" : "none";
      labelRef.current.style.opacity = String(Math.max(0.15, 1 - progress * 0.95));
    }
  }, []);

  const triggerTick = (pattern: number | number[]) => {
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch {}
  };

  const resetVisuals = useCallback(() => {
    completedRef.current = false;
    thresholdTickedRef.current = false;
    setIsCompleted(false);
    setIsBusy(false);
    applyVisualX(0, true);
  }, [applyVisualX]);

  const finishDrag = useCallback(
    async (finalClientX?: number) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      activeModeRef.current = null;
      pointerIdRef.current = null;
      setIsDragging(false);

      const max = measureMaxSlide();
      if (typeof finalClientX === "number") {
        const delta = finalClientX - startClientXRef.current;
        applyVisualX(startDragXRef.current + delta, false);
      }

      const elapsedMs = Math.max(16, Date.now() - startTimeRef.current);
      const velocityPxPerMs = (dragXRef.current - startDragXRef.current) / elapsedMs;
      const reachedDistance = dragXRef.current >= max * 0.65;
      const fastFlick = dragXRef.current >= max * 0.38 && velocityPxPerMs >= 0.45;

      if ((reachedDistance || fastFlick) && !completedRef.current) {
        completedRef.current = true;
        setIsCompleted(true);
        applyVisualX(max, true);
        if (labelRef.current) {
          labelRef.current.style.opacity = "1";
        }
        triggerTick([25, 35, 30]);
        setIsBusy(true);
        try {
          await onCompleteRef.current();
        } finally {
          setTimeout(() => {
            resetVisuals();
          }, 650);
        }
      } else {
        thresholdTickedRef.current = false;
        applyVisualX(0, true);
      }
    },
    [applyVisualX, measureMaxSlide, resetVisuals],
  );

  const beginDrag = useCallback(
    (clientX: number, mode: "pointer" | "touch", pointerId: number | null = null) => {
      if (disabled || isBusy || completedRef.current || draggingRef.current) return;
      const max = measureMaxSlide();
      const rect = trackRef.current?.getBoundingClientRect();
      const thumbRect = thumbRef.current?.getBoundingClientRect();

      // Allow grabbing anywhere on the track smoothly: if tapped slightly ahead of thumb on left 35%, smoothly nudge start under finger
      let initialOffset = dragXRef.current;
      if (rect && thumbRect) {
        const relX = clientX - rect.left;
        const thumbW = thumbRect.width || 40;
        if (relX > thumbW + 6 && relX <= rect.width * 0.38) {
          initialOffset = Math.min(max * 0.25, relX - thumbW / 2 - 6);
        }
      }

      draggingRef.current = true;
      activeModeRef.current = mode;
      pointerIdRef.current = pointerId;
      startClientXRef.current = clientX;
      startDragXRef.current = initialOffset;
      startTimeRef.current = Date.now();
      thresholdTickedRef.current = false;

      setIsDragging(true);
      applyVisualX(initialOffset, false);
    },
    [applyVisualX, disabled, isBusy, measureMaxSlide],
  );

  const updateDrag = useCallback(
    (clientX: number) => {
      if (!draggingRef.current || disabled || completedRef.current) return;
      const max = maxSlideRef.current || measureMaxSlide();
      const nextX = startDragXRef.current + (clientX - startClientXRef.current);
      applyVisualX(nextX, false);

      if (!thresholdTickedRef.current && dragXRef.current >= max * 0.65) {
        thresholdTickedRef.current = true;
        triggerTick(20);
      } else if (thresholdTickedRef.current && dragXRef.current < max * 0.58) {
        thresholdTickedRef.current = false;
      }
    },
    [applyVisualX, disabled, measureMaxSlide],
  );

  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (ev: PointerEvent) => {
      if (activeModeRef.current !== "pointer") return;
      if (pointerIdRef.current !== null && ev.pointerId !== pointerIdRef.current) return;
      ev.preventDefault();
      updateDrag(ev.clientX);
    };

    const handlePointerUp = (ev: PointerEvent) => {
      if (activeModeRef.current !== "pointer") return;
      if (pointerIdRef.current !== null && ev.pointerId !== pointerIdRef.current) return;
      void finishDrag(ev.clientX);
    };

    const handleTouchMove = (ev: TouchEvent) => {
      if (activeModeRef.current !== "touch") return;
      const touch = ev.touches[0];
      if (!touch) return;
      ev.preventDefault();
      updateDrag(touch.clientX);
    };

    const handleTouchEnd = (ev: TouchEvent) => {
      if (activeModeRef.current !== "touch") return;
      const touch = ev.changedTouches[0];
      void finishDrag(touch?.clientX);
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: false });
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    window.addEventListener("touchmove", handleTouchMove, { passive: false });
    window.addEventListener("touchend", handleTouchEnd);
    window.addEventListener("touchcancel", handleTouchEnd);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
      window.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, [isDragging, updateDrag, finishDrag]);

  // Reset visual state if disabled changes back on
  useEffect(() => {
    if (!isBusy && !completedRef.current && !draggingRef.current) {
      applyVisualX(0, false);
    }
  }, [disabled, isBusy, applyVisualX]);

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.stopPropagation();
    beginDrag(e.clientX, "pointer", e.pointerId);
  };

  const handleTrackTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (draggingRef.current) return;
    const touch = e.touches[0];
    if (!touch) return;
    beginDrag(touch.clientX, "touch", null);
  };

  return (
    <div
      ref={trackRef}
      role="button"
      aria-label={label}
      onPointerDown={handleTrackPointerDown}
      onTouchStart={handleTrackTouchStart}
      className={`relative w-full h-[54px] rounded-full p-1.5 flex items-center shadow-sm overflow-hidden select-none touch-none ${trackClass} ${
        disabled || isBusy ? "opacity-60 pointer-events-none" : "cursor-grab active:cursor-grabbing"
      }`}
      style={{ touchAction: "none", WebkitUserSelect: "none" }}
    >
      {/* Smooth Progress Fill Layer */}
      <div
        ref={fillRef}
        className={`absolute inset-y-0 left-0 rounded-full pointer-events-none ${fillClass}`}
        style={{ width: "46px", opacity: 0 }}
      />

      {/* Center Action Text */}
      <div
        ref={labelRef}
        className="relative z-10 w-full text-center font-bold text-sm pointer-events-none pl-10 pr-4 truncate"
      >
        {isCompleted && doneLabel ? doneLabel : label}
      </div>

      {/* 120fps Hardware-Accelerated Draggable Thumb */}
      <div
        ref={thumbRef}
        className={`absolute z-20 w-10 h-10 rounded-full bg-white ${thumbIconClass} flex items-center justify-center shadow-sm shrink-0 pointer-events-none`}
        style={{
          position: "absolute",
          left: "6px",
          top: "7px",
          transform: "translate3d(0px, 0, 0)",
          willChange: "transform",
        }}
      >
        {isBusy ? (
          <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
        ) : isCompleted ? (
          <Check className="w-4 h-4 shrink-0 stroke-[2.8]" />
        ) : (
          <ArrowRight className="w-4 h-4 shrink-0 stroke-[2.5]" />
        )}
      </div>
    </div>
  );
};
