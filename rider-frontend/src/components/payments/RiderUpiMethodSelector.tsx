import React, { useEffect, useState } from "react";
import { Check, Smartphone } from "lucide-react";

export interface RiderPaymentSelection {
  preferredMethod?: "upi" | "card" | "netbanking";
  upiAppPackage?: string;
  vpa?: string;
  label: string;
}

interface DetectedUpiApp {
  packageName: string;
  appName: string;
}

const DEFAULT_RIDER_UPI_APPS: DetectedUpiApp[] = [
  { packageName: "com.google.android.apps.nbu.paisa.user", appName: "GPay" },
  { packageName: "com.phonepe.app", appName: "PhonePe" },
  { packageName: "net.one97.paytm", appName: "Paytm" },
  { packageName: "in.org.npci.upiapp", appName: "BHIM" },
];

export function detectRiderUpiApps(): DetectedUpiApp[] {
  if (typeof window === "undefined") return DEFAULT_RIDER_UPI_APPS;
  try {
    const raw =
      window.NativeRazorpayCustom?.getInstalledUpiApps?.() ||
      window.NativeRazorpay?.getInstalledUpiApps?.();
    if (raw) {
      const parsed = JSON.parse(raw) as Array<{ packageName?: string; appName?: string }>;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .filter((a): a is DetectedUpiApp => Boolean(a.packageName && a.appName))
          .slice(0, 6);
      }
    }
  } catch {
    // Use standard defaults when running in mobile web
  }
  return DEFAULT_RIDER_UPI_APPS;
}

interface RiderUpiMethodSelectorProps {
  value: RiderPaymentSelection;
  onChange: (next: RiderPaymentSelection) => void;
  title?: string;
}

export const RiderUpiMethodSelector: React.FC<RiderUpiMethodSelectorProps> = ({
  value,
  onChange,
  title = "1-Tap Direct UPI (No Redirect)",
}) => {
  const [apps, setApps] = useState<DetectedUpiApp[]>(DEFAULT_RIDER_UPI_APPS);
  const [showVpaInput, setShowVpaInput] = useState(false);
  const [vpaText, setVpaText] = useState(value.vpa || "");

  useEffect(() => {
    setApps(detectRiderUpiApps());
  }, []);

  return (
    <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-zinc-700 flex items-center gap-1.5">
          <Smartphone className="size-3.5 text-emerald-600" />
          <span>{title}</span>
        </span>
        <span className="text-[10px] font-semibold text-emerald-700">Instant In-App</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {apps.slice(0, 4).map((app) => {
          const active = value.preferredMethod === "upi" && value.upiAppPackage === app.packageName && !showVpaInput;
          return (
            <button
              key={app.packageName}
              type="button"
              onClick={() => {
                setShowVpaInput(false);
                onChange({
                  preferredMethod: "upi",
                  upiAppPackage: app.packageName,
                  label: app.appName,
                });
              }}
              className={`px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                active
                  ? "bg-emerald-50 border-emerald-600 text-emerald-900 ring-1 ring-emerald-500/40"
                  : "bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-50"
              }`}
            >
              {active && <Check className="size-3 text-emerald-600 shrink-0" />}
              <span className="truncate">{app.appName}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => {
            const nextShow = !showVpaInput;
            setShowVpaInput(nextShow);
            if (nextShow) {
              onChange({
                preferredMethod: "upi",
                vpa: vpaText.trim(),
                label: "UPI ID",
              });
            }
          }}
          className={`flex-1 py-1.5 px-2.5 rounded-xl border text-[11px] font-semibold transition cursor-pointer ${
            showVpaInput
              ? "bg-zinc-900 text-white border-zinc-900"
              : "bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50"
          }`}
        >
          Pay via UPI ID
        </button>

        <button
          type="button"
          onClick={() => {
            setShowVpaInput(false);
            onChange({ label: "Cards / NetBanking / All" });
          }}
          className={`flex-1 py-1.5 px-2.5 rounded-xl border text-[11px] font-semibold transition cursor-pointer ${
            !value.preferredMethod && !showVpaInput
              ? "bg-zinc-900 text-white border-zinc-900"
              : "bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50"
          }`}
        >
          Cards / NetBanking
        </button>
      </div>

      {showVpaInput && (
        <input
          type="text"
          value={vpaText}
          onChange={(e) => {
            const next = e.target.value;
            setVpaText(next);
            onChange({
              preferredMethod: "upi",
              vpa: next.trim(),
              label: next.trim() || "UPI ID",
            });
          }}
          placeholder="e.g. yourname@okicici or 9876543210@ybl"
          className="w-full h-9 px-3 rounded-xl border border-zinc-300 bg-white text-xs font-semibold text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-emerald-600"
        />
      )}
    </div>
  );
};

