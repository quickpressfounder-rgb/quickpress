import React, { useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

interface SwipeSliderProps {
  label: string;
  doneLabel?: string;
  variant?: "blue" | "green";
  disabled?: boolean;
  onComplete: () => void | Promise<void>;
}

/**
 * Clean tactile swipe-to-confirm pill slider matching QuickPress Expert UI:
 * zero checkmarks, crisp white handle, white typography on blue/emerald track.
 */
export const SwipeSlider: React.FC<SwipeSliderProps> = ({
  label,
  doneLabel,
  variant = "green",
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
    variant === "blue" ? "bg-[#2563EB] text-white" : "bg-[#16A34A] text-white";
  const thumbIconClass =
    variant === "blue" ? "text-[#2563EB]" : "text-[#16A34A]";

  const getMaxDrag = () => {
    const trackW = trackRef.current?.clientWidth ?? 0;
    const thumbW = thumbRef.current?.clientWidth ?? 40;
    return Math.max(0, trackW - thumbW - 12);
  };

  const resetSlider = () => {
    completedRef.current = false;
    setIsCompleted(false);
    setDragX(0);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || completedRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    setIsDragging(true);
    startXRef.current = e.clientX - dragX;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled || completedRef.current) return;
    const maxDrag = getMaxDrag();
    const next = Math.max(0, Math.min(maxDrag, e.clientX - startXRef.current));
    setDragX(next);
  };

  const handlePointerUp = async () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);

    const maxDrag = getMaxDrag();
    if (maxDrag > 0 && dragX >= maxDrag * 0.72) {
      completedRef.current = true;
      setIsCompleted(true);
      setDragX(maxDrag);
      try {
        await onComplete();
      } finally {
        window.setTimeout(resetSlider, 650);
      }
    } else {
      setDragX(0);
    }
  };

  const maxDrag = getMaxDrag() || 1;
  const labelOpacity = isCompleted ? 1 : Math.max(0.18, 1 - dragX / maxDrag);

  return (
    <div
      ref={trackRef}
      className={`relative h-[52px] w-full rounded-full p-1.5 flex items-center shadow-sm select-none overflow-hidden touch-none ${trackClass} ${
        disabled ? "opacity-60 pointer-events-none" : ""
      }`}
    >
      <div
        className="w-full text-center text-sm font-bold tracking-tight pointer-events-none pl-8 transition-opacity duration-75"
        style={{ opacity: labelOpacity }}
      >
        {isCompleted ? doneLabel || label : label}
      </div>

      <div
        ref={thumbRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          transform: `translateX(${dragX}px)`,
          transition: isDragging ? "none" : "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className={`absolute left-1.5 size-10 rounded-full bg-white shadow flex items-center justify-center cursor-grab active:cursor-grabbing touch-none ${thumbIconClass}`}
        role="slider"
        aria-label={label}
        aria-valuenow={Math.round((dragX / maxDrag) * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        tabIndex={0}
      >
        <ArrowRight className="size-5 stroke-[2.5]" />
      </div>
    </div>
  );
};

