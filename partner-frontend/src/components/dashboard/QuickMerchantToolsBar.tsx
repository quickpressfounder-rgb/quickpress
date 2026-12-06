import React, { useState } from "react";
import {
  PlusCircle,
  QrCode,
  Printer,
  Volume2,
  CloudRain,
  Flame,
  Search,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { playUrgentSlaBuzzer } from "../../lib/partner-order-alert-sound";
import { WalkInOrderModal } from "./WalkInOrderModal";
import { ScanBagTagModal } from "./ScanBagTagModal";
import type { ManagedOrder } from "../../data/partner-orders-mock";
import { useLanguage } from "@/lib/i18n";

interface QuickMerchantToolsBarProps {
  orders: ManagedOrder[];
  onOrderCreated?: (newOrder: ManagedOrder) => void;
  onSelectOrder?: (orderId: string) => void;
}

export function QuickMerchantToolsBar({
  orders,
  onOrderCreated,
  onSelectOrder,
}: QuickMerchantToolsBarProps) {
  const { t } = useLanguage();
  const [showWalkInModal, setShowWalkInModal] = useState(false);
  const [showScanModal, setShowScanModal] = useState(false);
  const [rainModeActive, setRainModeActive] = useState(() => {
    return localStorage.getItem("qp_partner_rain_mode") === "true";
  });

  const toggleRainMode = () => {
    const next = !rainModeActive;
    setRainModeActive(next);
    localStorage.setItem("qp_partner_rain_mode", String(next));
    if (next) {
      toast.warning(t("Rain / Bad Weather Mode Activated", "Rain / Bad Weather Mode Activated"), {
        description: t(
          "Delivery captains & dispatch engine notified of wet weather delays.",
          "Delivery captains & dispatch engine notified of wet weather delays."
        ),
      });
    } else {
      toast.success(t("Normal Weather Mode Restored", "Normal Weather Mode Restored"), {
        description: t(
          "Standard delivery SLA and dispatch timelines resumed.",
          "Standard delivery SLA and dispatch timelines resumed."
        ),
      });
    }
  };

  const handleTestSound = () => {
    playUrgentSlaBuzzer();
    toast.info(t("High-Priority Order Buzzer Sounding", "High-Priority Order Buzzer Sounding"), {
      description: t(
        "Audio engine calibrated at max volume for laundry floor noise.",
        "Audio engine calibrated at max volume for laundry floor noise."
      ),
    });
  };

  return (
    <>
      <div className="rounded-3xl border border-slate-200/90 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {/* Section Heading */}
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 border border-blue-200/60 shadow-2xs">
              <Sparkles className="size-4.5" />
            </span>
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">
                {t("Store Operations & Quick Tools", "Store Operations & Quick Tools")}
              </h3>
              <p className="text-[11px] font-medium text-slate-500">
                {t(
                  "Counter POS • Thermal Tag Printing • QR Bag Scanner • Emergency Controls",
                  "Counter POS • Thermal Tag Printing • QR Bag Scanner • Emergency Controls"
                )}
              </p>
            </div>
          </div>

          {/* Quick Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {/* New Walk-in / Counter Order Button */}
            <button
              type="button"
              onClick={() => setShowWalkInModal(true)}
              className="inline-flex items-center gap-1.5 rounded-2xl border-2 border-black bg-zinc-100 px-3.5 py-2 text-xs font-black text-black shadow-xs transition-all hover:bg-zinc-200 active:scale-95 cursor-pointer"
            >
              <PlusCircle className="size-4" />
              <span>{t("+ Counter Walk-In", "+ Counter Walk-In")}</span>
            </button>

            {/* Scan Bag QR Button */}
            <button
              type="button"
              onClick={() => setShowScanModal(true)}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-2xs transition-all hover:bg-slate-50 active:scale-95 cursor-pointer"
            >
              <QrCode className="size-4 text-blue-600" />
              <span>{t("Scan Bag Tag", "Scan Bag Tag")}</span>
            </button>

            {/* Weather / Rain Mode Toggle */}
            <button
              type="button"
              onClick={toggleRainMode}
              className={`inline-flex items-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-bold shadow-2xs transition-all active:scale-95 cursor-pointer ${
                rainModeActive
                  ? "border-amber-300 bg-amber-50 text-amber-800 font-black"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <CloudRain className={`size-4 ${rainModeActive ? "text-amber-600 animate-bounce" : "text-slate-400"}`} />
              <span>{rainModeActive ? t("Rain Mode ON", "Rain Mode ON") : t("Rain Mode", "Rain Mode")}</span>
            </button>

            {/* Speaker Buzzer Test */}
            <button
              type="button"
              onClick={handleTestSound}
              title={t("Test Order Alarm Sound", "Test Order Alarm Sound")}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-600 shadow-2xs transition-all hover:bg-slate-50 active:scale-95 cursor-pointer"
            >
              <Volume2 className="size-4 text-blue-600" />
              <span className="hidden sm:inline">{t("Test Bell", "Test Bell")}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Counter POS Walk-In Modal */}
      {showWalkInModal && (
        <WalkInOrderModal
          onClose={() => setShowWalkInModal(false)}
          onOrderCreated={(order) => {
            setShowWalkInModal(false);
            if (onOrderCreated) onOrderCreated(order);
          }}
        />
      )}

      {/* Bag Tag QR Scanner Modal */}
      {showScanModal && (
        <ScanBagTagModal
          orders={orders}
          onClose={() => setShowScanModal(false)}
          onSelectOrder={(orderId) => {
            setShowScanModal(false);
            if (onSelectOrder) onSelectOrder(orderId);
          }}
        />
      )}
    </>
  );
}
