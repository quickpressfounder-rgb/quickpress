import { Loader2, MapPin } from "lucide-react";

export function LocationDetecting({
  label = "Fetching your location…",
  sublabel = "Pinpointing your address",
}: {
  label?: string;
  sublabel?: string;
  statusBadge?: string;
  onCancel?: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white px-6 text-zinc-950 select-none"
    >
      <div className="flex size-14 items-center justify-center rounded-2xl border border-zinc-200 bg-zinc-50 text-[#0c831f]">
        <Loader2 className="size-6 animate-spin" />
      </div>

      <div className="mt-5 flex max-w-xs flex-col items-center text-center">
        <div className="flex items-center gap-1.5 text-[18px] font-bold tracking-tight text-zinc-950">
          <MapPin className="size-4 text-[#0c831f]" />
          <h2>{label}</h2>
        </div>
        {sublabel ? (
          <p className="mt-1.5 text-[13px] font-medium text-zinc-500 leading-relaxed">
            {sublabel}
          </p>
        ) : null}
      </div>
    </div>
  );
}
