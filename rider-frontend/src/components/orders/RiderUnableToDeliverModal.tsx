import React, { useState, useEffect } from "react";
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  HeartPulse,
  Home,
  Info,
  Loader2,
  MapPin,
  ShieldAlert,
  Wrench,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { reverseGeocodeCoords } from "@/api/core/maps-api";
import { reportUnableToDeliver } from "@/api/rider/rider-orders-api";
import { triggerHaptic } from "@/lib/captain-audio";
import { useLanguage } from "@/lib/i18n";

interface RiderUnableToDeliverModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderId: string;
  orderCode?: string | undefined;
  currentCoords?: { lat: number; lng: number } | null | undefined;
  onSuccess: (data: {
    handoverOtp: string;
    pickupLegPayout: number;
    deliveryLegPayout: number;
  }) => void;
}

const REASONS = [
  {
    id: "vehicle_breakdown",
    icon: Wrench,
    color: "text-amber-600 bg-amber-50 border-amber-200",
    title: "Vehicle Problem",
    desc: "Tire puncture, engine breakdown, battery or mechanical issue",
  },
  {
    id: "accident_health",
    icon: ShieldAlert,
    color: "text-rose-600 bg-rose-50 border-rose-200",
    title: "Accident / Collision",
    desc: "Involved in a minor road accident or vehicle collision",
  },
  {
    id: "medical_emergency",
    icon: HeartPulse,
    color: "text-red-600 bg-red-50 border-red-200",
    title: "Medical / Health Emergency",
    desc: "Sudden illness, severe pain, injury, or feeling unwell to ride",
  },
  {
    id: "personal_emergency",
    icon: Home,
    color: "text-blue-600 bg-blue-50 border-blue-200",
    title: "Urgent Personal Emergency",
    desc: "Family emergency or urgent personal situation requiring departure",
  },
  {
    id: "other",
    icon: AlertTriangle,
    color: "text-slate-600 bg-slate-50 border-slate-200",
    title: "Other Operational Issue",
    desc: "Severe weather, road closure, or impassable route",
  },
];

export const RiderUnableToDeliverModal: React.FC<RiderUnableToDeliverModalProps> = ({
  isOpen,
  onClose,
  orderId,
  orderCode,
  currentCoords,
  onSuccess,
}) => {
  const { t } = useLanguage();
  const [selectedReason, setSelectedReason] = useState<string>("vehicle_breakdown");
  const [remarks, setRemarks] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [addressPreview, setAddressPreview] = useState<string>(() => t("Detecting current GPS location..."));
  const [latLng, setLatLng] = useState<{ lat: number; lng: number }>({
    lat: currentCoords?.lat || 0,
    lng: currentCoords?.lng || 0,
  });

  useEffect(() => {
    if (!isOpen) return;

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          setLatLng({ lat, lng });
          setAddressPreview(`Lat: ${lat.toFixed(5)}, Lng: ${lng.toFixed(5)}`);
          // Resolve exact handover street address strictly via Google Maps proxy
          void reverseGeocodeCoords(lat, lng)
            .then((res) => {
              if (res?.formattedAddress) {
                setAddressPreview(res.formattedAddress);
              }
            })
            .catch(() => {
              setAddressPreview(t("Near Current GPS Point ({lat}, {lng})", { lat: lat.toFixed(4), lng: lng.toFixed(4) }));
            });
        },
        () => {
          if (currentCoords) {
            setLatLng(currentCoords);
            setAddressPreview(t("GPS Location: {lat}, {lng}", { lat: currentCoords.lat.toFixed(4), lng: currentCoords.lng.toFixed(4) }));
          } else {
            setAddressPreview(t("Kasganj Operational Zone"));
          }
        },
        { enableHighAccuracy: true, timeout: 5000 }
      );
    }
  }, [isOpen, currentCoords]);

  if (!isOpen) return null;

  const handleSubmit = async () => {
    try {
      setIsSubmitting(true);
      triggerHaptic();

      const res = await reportUnableToDeliver(orderId, {
        reason: selectedReason,
        remarks: remarks.trim(),
        location: {
          lat: latLng.lat,
          lng: latLng.lng,
          address: addressPreview,
        },
      });

      if (res && res.ok) {
        toast.success(t("Reassignment offer dispatched to nearby Captains!"));
        triggerHaptic();
        onSuccess({
          handoverOtp: res.handoverOtp,
          pickupLegPayout: res.pickupLegPayout,
          deliveryLegPayout: res.deliveryLegPayout,
        });
        onClose();
      } else {
        toast.error(res?.message || t("Failed to initiate handover. Please try again."));
      }
    } catch (err: any) {
      toast.error(err?.message || t("Failed to submit request. Please check internet connection."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in duration-200">
      <div
        className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-in slide-in-from-bottom duration-300"
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-red-600 to-rose-700 text-white px-5 py-4 flex items-center justify-between shadow-md">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center font-bold">
              <AlertTriangle className="w-5 h-5 text-white animate-pulse" />
            </div>
            <div>
              <h2 className="text-lg font-bold leading-tight">{t("Unable to Complete Delivery")}</h2>
              <p className="text-xs text-red-100 font-medium">
                {t("Order #{code} · Emergency Handover", { code: orderCode || orderId.slice(-6) })}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSubmitting}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
            aria-label={t("Close")}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body Content */}
        <div className="overflow-y-auto p-5 space-y-4">
          {/* Payout & Handover Policy Info */}
          <div className="bg-amber-50 border border-amber-200/80 rounded-2xl p-3.5 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 leading-relaxed space-y-1">
              <p>
                <span className="font-bold text-amber-900">{t("Pickup Pay & 25% Service Fee:")}</span>{" "}
                {t("You will receive 75% net pickup earnings credited to your wallet. A standard 25% opt-out fee is deducted for releasing the delivery leg.")}
              </p>
              <p className="text-[11px] text-amber-800 font-medium">
                {t("Clothes remain safely at Partner Store. The replacement delivery Captain will be assigned with a +20% extra bonus.")}
              </p>
            </div>
          </div>

          {/* Select Reason */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              {t("Select Reason for Inability to Deliver")}
            </label>
            <div className="space-y-2">
              {REASONS.map((r) => {
                const Icon = r.icon;
                const isSelected = selectedReason === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      setSelectedReason(r.id);
                    }}
                    className={`w-full text-left p-3 rounded-2xl border-2 transition-all flex items-start gap-3 ${
                      isSelected
                        ? "border-red-500 bg-red-50/60 shadow-sm"
                        : "border-slate-100 bg-white hover:border-slate-200"
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${r.color}`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className={`text-sm font-bold ${isSelected ? "text-red-950" : "text-slate-800"}`}>
                          {t(r.title)}
                        </span>
                        {isSelected && <span className="w-2.5 h-2.5 rounded-full bg-red-600 shrink-0" />}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{t(r.desc)}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Single-Rider Fixed Pool Split Notice */}
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-[11.5px] font-medium text-amber-900 leading-relaxed">
              {t("Round-Trip Payout Policy: Leaving this order early credits 40% pickup share and assigns the remaining 60% delivery share to the replacement Captain.")}
            </p>
          </div>

          {/* Handover GPS Location */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wide">
              <MapPin className="w-4 h-4 text-red-600" />
              {t("Handover Meeting Location (Your Current GPS)")}
            </div>
            <p className="text-xs text-slate-600 bg-white p-2.5 rounded-xl border border-slate-200 line-clamp-2">
              {addressPreview}
            </p>
            <p className="text-[11px] text-slate-500 italic">
              {t("Please stay safely at this exact spot. The replacement Captain will navigate directly to these coordinates.")}
            </p>
          </div>

          {/* Additional Notes */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              {t("Additional Details (Optional)")}
            </label>
            <textarea
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder={t("e.g. Near Bharat Petrol Pump, wearing black jacket with red helmet")}
              className="w-full text-xs p-3 rounded-2xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent resize-none placeholder:text-slate-400"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div
          className="p-4 bg-slate-50 border-t border-slate-100 flex items-center gap-3"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 16px, 16px)" }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex-1 py-3 px-4 rounded-xl border border-slate-200 text-slate-700 font-semibold text-xs hover:bg-slate-100 active:scale-98 transition-all"
          >
            {t("Cancel & Continue Trip")}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 text-white font-bold text-xs shadow-lg shadow-red-500/25 hover:from-red-700 hover:to-rose-700 active:scale-98 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {t("Dispatching Offer...")}
              </>
            ) : (
              <>
                <Bike className="w-4 h-4" />
                {t("Request Captain Handover")}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
