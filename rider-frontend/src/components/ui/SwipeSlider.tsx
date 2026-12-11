import React, { useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

interface SwipeSliderProps {
  label: string;
  doneLabel?: string;
  variant?: "yellow" | "blue" | "green";
  disabled?: boolean;
  onComplete: () => void | Promise<void>;
}

/**
 * Clean tactile swipe-to-confirm pill slider matching QuickPress Captain Expert UI:
 * - Zero checkmarks, crisp white circular handle, black typography on yellow,
 *   white typography on blue/green.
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
  const draggingRef = useRef(false);
  const completedRef = useRef(false);
  const startXRef = useRef(0);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);

  const trackClass =
    variant === "blue"
      ? "bg-[#2563EB] text-white"
      : variant === "green"
        ? "bg-[#16A34A] text-white"
        : "bg-[#FACC15] text-slate-950";

  const thumbIconClass =
    variant === "blue"
      ? "text-[#2563EB]"
      : variant === "green"
        ? "text-[#16A34A]"
        : "text-slate-950";

  const getMaxSlide = () => {
    const trackW = trackRef.current?.clientWidth || 300;
    const thumbW = thumbRef.current?.clientWidth || 40;
    return Math.max(40, trackW - thumbW - 12);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || completedRef.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    draggingRef.current = true;
    setIsDragging(true);
    startXRef.current = e.clientX - dragX;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled || completedRef.current) return;
    const max = getMaxSlide();
    const nextX = Math.max(0, Math.min(max, e.clientX - startXRef.current));
    setDragX(nextX);
  };

  const finishDrag = async () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);

    const max = getMaxSlide();
    if (dragX >= max * 0.72 && !completedRef.current) {
      completedRef.current = true;
      setDragX(max);
      setIsCompleted(true);
      try {
        await onComplete();
      } finally {
        setTimeout(() => {
          completedRef.current = false;
          setIsCompleted(false);
          setDragX(0);
        }, 650);
      }
    } else {
      setDragX(0);
    }
  };

  const progress = Math.min(1, dragX / Math.max(1, getMaxSlide()));
  const textOpacity = isCompleted ? 1 : Math.max(0.18, 1 - progress * 0.9);

  return (
    <div
      ref={trackRef}
      role="button"
      aria-label={label}
      className={`relative w-full h-[52px] rounded-full p-1.5 flex items-center shadow-sm overflow-hidden select-none touch-none ${trackClass} ${
        disabled ? "opacity-55 pointer-events-none" : ""
      }`}
    >
      <div
        className="w-full text-center font-bold text-sm pointer-events-none pl-8 pr-4 truncate transition-opacity duration-75"
        style={{ opacity: textOpacity }}
      >
        {isCompleted && doneLabel ? doneLabel : label}
      </div>

      <div
        ref={thumbRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        style={{ transform: `translateX(${dragX}px)` }}
        className={`absolute left-1.5 top-1.5 w-10 h-10 rounded-full bg-white ${thumbIconClass} flex items-center justify-center shadow-sm cursor-grab active:cursor-grabbing ${
          isDragging ? "transition-none" : "transition-transform duration-200 ease-out"
        }`}
      >
        <ArrowRight className="w-4 h-4 shrink-0 stroke-[2.5]" />
      </div>
    </div>
  );
};

