import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, X } from "lucide-react";

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatShortYmd(ymd: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const parts = ymd.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  return `${Number(parts[2])} ${months[mIdx]}`;
}

/**
 * Portal-rendered Custom Date Range Picker so single-line `overflow-x-auto`
 * filter toolbars never clip the calendar inputs or action buttons.
 */
export function DateRangeControl({
  dateFrom,
  dateTo,
  onApply,
  onClear,
}: {
  dateFrom: string;
  dateTo: string;
  onApply: (from: string, to: string) => void;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(dateFrom);
  const [draftTo, setDraftTo] = useState(dateTo);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const hasCustomDates = Boolean(dateFrom || dateTo);

  useEffect(() => {
    setDraftFrom(dateFrom);
    setDraftTo(dateTo);
  }, [dateFrom, dateTo, open]);

  const updatePosition = () => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const panelWidth = 310;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - panelWidth - 12));
    const top = Math.min(rect.bottom + 8, window.innerHeight - 260);
    setCoords({ top, left });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (btnRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleReposition = () => updatePosition();
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open]);

  const applyRange = (fRaw: string, tRaw: string) => {
    let f = fRaw.trim();
    let t = tRaw.trim();
    if (f && t && f > t) {
      const tmp = f;
      f = t;
      t = tmp;
    }
    onApply(f, t);
    setOpen(false);
  };

  const applyPreset = (kind: "today" | "yesterday" | "7d" | "month" | "last_month") => {
    const now = new Date();
    if (kind === "today") {
      const ymd = toYmd(now);
      applyRange(ymd, ymd);
      return;
    }
    if (kind === "yesterday") {
      const y = new Date(now.getTime() - 86400000);
      const ymd = toYmd(y);
      applyRange(ymd, ymd);
      return;
    }
    if (kind === "7d") {
      const s = new Date(now.getTime() - 6 * 86400000);
      applyRange(toYmd(s), toYmd(now));
      return;
    }
    if (kind === "month") {
      const s = new Date(now.getFullYear(), now.getMonth(), 1);
      applyRange(toYmd(s), toYmd(now));
      return;
    }
    const lastStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastEnd = new Date(now.getFullYear(), now.getMonth(), 0);
    applyRange(toYmd(lastStart), toYmd(lastEnd));
  };

  const buttonLabel = hasCustomDates
    ? `${dateFrom ? formatShortYmd(dateFrom) : "Start"} → ${dateTo ? formatShortYmd(dateTo) : "Now"}`
    : "Dates";

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-1.5 h-8 rounded-xl border px-2.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer shrink-0 ${
          hasCustomDates
            ? "border-primary bg-accent text-foreground"
            : "border-input bg-background text-foreground hover:bg-accent"
        }`}
      >
        <Calendar className="size-3.5 text-muted-foreground shrink-0" />
        <span>{buttonLabel}</span>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            style={{ top: coords.top, left: coords.left, width: 310 }}
            className="fixed z-50 rounded-2xl border border-border bg-popover p-4 shadow-xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-black text-foreground">Select Custom Dates (IST)</p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                aria-label="Close date selector"
              >
                <X className="size-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "yesterday", label: "Yesterday" },
                  { id: "7d", label: "Last 7 Days" },
                  { id: "month", label: "This Month" },
                  { id: "last_month", label: "Last Month" },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className="rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-bold text-foreground hover:bg-accent cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="space-y-1">
                <label className="block text-[10px] font-bold uppercase text-muted-foreground">
                  From Date
                </label>
                <input
                  type="date"
                  value={draftFrom}
                  onChange={(e) => setDraftFrom(e.target.value)}
                  className="h-8.5 w-full rounded-lg border border-input bg-background px-2 text-xs font-semibold text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[10px] font-bold uppercase text-muted-foreground">
                  To Date
                </label>
                <input
                  type="date"
                  value={draftTo}
                  onChange={(e) => setDraftTo(e.target.value)}
                  className="h-8.5 w-full rounded-lg border border-input bg-background px-2 text-xs font-semibold text-foreground"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1 border-t border-border/60">
              <button
                type="button"
                onClick={() => {
                  setDraftFrom("");
                  setDraftTo("");
                  onClear();
                  setOpen(false);
                }}
                className="text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => applyRange(draftFrom, draftTo)}
                className="h-8 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:bg-primary/90 cursor-pointer"
              >
                Apply Range
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

