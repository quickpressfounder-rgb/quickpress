import { Gift } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Clean Pro Animated Scratch Card — matte slate foil rubbed away to reveal
 * Admin-issued Loyalty Points without pre-scratch DOM leaks.
 */
export function ScratchCard({
  reward,
  caption,
  isScratched = false,
  unlockedForRedemption = true,
  onRevealed,
}: {
  reward: string;
  caption: string;
  isScratched?: boolean | undefined;
  unlockedForRedemption?: boolean | undefined;
  onRevealed?: (reward: string) => void | Promise<void>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const triggeredRef = useRef(false);
  const [revealed, setRevealed] = useState(isScratched);
  const [revealing, setRevealing] = useState(false);

  useEffect(() => {
    if (isScratched) {
      setRevealed(true);
      triggeredRef.current = true;
    }
  }, [isScratched]);

  const triggerReveal = useCallback(() => {
    if (triggeredRef.current || revealed) return;
    triggeredRef.current = true;
    setRevealed(true);
    setRevealing(true);
    Promise.resolve(onRevealed?.(reward)).finally(() => setRevealing(false));
  }, [onRevealed, revealed, reward]);

  const paintFoil = useCallback(() => {
    if (isScratched || revealed) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    // Clean matte slate foil (Zero AI gradients/glitter)
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(0, 0, rect.width, rect.height);

    // Subtle geometric hairline dots for tactile texture
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    for (let x = 14; x < rect.width; x += 20) {
      for (let y = 14; y < rect.height; y += 20) {
        ctx.beginPath();
        ctx.arc(x, y, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.font = "600 12px Inter, -apple-system, sans-serif";
    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "center";
    ctx.fillText("Scratch to reveal", rect.width / 2, rect.height / 2 + 2);

    ctx.font = "500 10px Inter, -apple-system, sans-serif";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("Rub or double-tap", rect.width / 2, rect.height / 2 + 18);
  }, [isScratched, revealed]);

  useEffect(() => {
    paintFoil();
    window.addEventListener("resize", paintFoil);
    return () => window.removeEventListener("resize", paintFoil);
  }, [paintFoil]);

  const scratchAt = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || revealed || triggeredRef.current) return;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(clientX - rect.left, clientY - rect.top, 24, 0, Math.PI * 2);
    ctx.fill();

    const dpr = window.devicePixelRatio || 1;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let clear = 0;
    const step = 16 * Math.ceil(dpr);
    for (let i = 3; i < data.length; i += step) {
      if (data[i] === 0) clear += 1;
    }
    if (clear / (data.length / step) > 0.35) {
      triggerReveal();
    }
  };

  return (
    <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-slate-200 bg-white select-none">
      {/* Underlying Revealed State (Only populated after scratch — zero pre-scratch leak) */}
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-emerald-50/40 px-3 text-center">
        <span className="flex size-9 items-center justify-center rounded-full bg-emerald-50 text-[#0c831f] border border-emerald-200">
          <Gift className="size-4 stroke-[2]" />
        </span>

        {revealed ? (
          <>
            <p className="text-[15px] font-bold tracking-tight text-slate-900 tabular-nums">
              {revealing ? "Unlocking..." : reward}
            </p>
            <p className="text-[11px] font-medium text-slate-600 line-clamp-2">
              {caption}
            </p>
            <span
              className={`mt-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
                unlockedForRedemption
                  ? "bg-emerald-50 text-[#0c831f] border-emerald-200"
                  : "bg-slate-100 text-slate-600 border-slate-200"
              }`}
            >
              {unlockedForRedemption ? "Added to Points" : "Unlocks on Delivery"}
            </span>
          </>
        ) : (
          <p className="text-xs font-medium text-slate-500">Order Reward</p>
        )}
      </div>

      {/* Scratch Foil Canvas */}
      {!revealed && (
        <canvas
          ref={canvasRef}
          role="button"
          tabIndex={0}
          aria-label="Scratch card to reveal loyalty points"
          className="absolute inset-0 size-full cursor-pointer touch-none"
          onDoubleClick={() => triggerReveal()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              triggerReveal();
            }
          }}
          onPointerDown={(event) => {
            drawing.current = true;
            scratchAt(event.clientX, event.clientY);
          }}
          onPointerMove={(event) => {
            if (drawing.current) scratchAt(event.clientX, event.clientY);
          }}
          onPointerUp={() => {
            drawing.current = false;
          }}
          onPointerLeave={() => {
            drawing.current = false;
          }}
        />
      )}
    </div>
  );
}
