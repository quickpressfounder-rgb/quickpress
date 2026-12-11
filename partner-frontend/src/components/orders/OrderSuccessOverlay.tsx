import { Package } from "lucide-react";
import { useEffect } from "react";

/** Full-screen success confirmation shown after a status change (Clean Expert Line Art). */
export function OrderSuccessOverlay({
  message,
  onDone,
}: {
  message: string | null;
  onDone: () => void;
}) {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onDone, 1200);
    return () => window.clearTimeout(timer);
  }, [message, onDone]);

  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="animate-overlay-in pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-white/80 backdrop-blur-xs"
    >
      <div className="animate-success-pop flex flex-col items-center rounded-3xl border border-slate-200 bg-white px-8 py-7 text-center shadow-xl">
        <span className="flex size-16 items-center justify-center rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600">
          <Package className="size-7 stroke-[1.9]" />
        </span>
        <p className="mt-3.5 text-sm font-bold tracking-tight text-slate-950">{message}</p>
      </div>
    </div>
  );
}
