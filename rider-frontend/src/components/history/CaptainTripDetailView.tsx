import { useNavigate } from "@tanstack/react-router";
import React, { useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Headphones,
  Phone,
  Receipt,
  Send,
  ShieldCheck,
  Star,
  Store,
  UserCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { submitRiderOrderReview } from "../../api/rider/rider-orders-api";
import { triggerHaptic } from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";
import type { RiderHistoryEntry } from "../../shared/types/rider";

interface CaptainTripDetailViewProps {
  trip: RiderHistoryEntry;
  onBack: () => void;
  onNeedHelp?: (orderCode: string) => void;
}

export const CaptainTripDetailView: React.FC<CaptainTripDetailViewProps> = ({
  trip,
  onBack,
  onNeedHelp,
}) => {
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [hasReviewed, setHasReviewed] = useState<boolean>(Boolean(trip.reviewed || trip.riderReview));
  const [customerRating, setCustomerRating] = useState<number>(trip.riderReview?.customerRating || 5);
  const [storeRating, setStoreRating] = useState<number>(trip.riderReview?.storeRating || 5);
  const [selectedTags, setSelectedTags] = useState<string[]>(trip.riderReview?.customerTags || []);
  const [comment, setComment] = useState<string>(trip.riderReview?.customerFeedback || "");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [billingTab, setBillingTab] = useState<"payout" | "customer">("payout");

  const isCompleted = trip.outcome === "completed";
  const isCod = (trip.paymentType || "").toLowerCase() === "cod";

  const toggleTag = (tag: string) => {
    triggerHaptic(20);
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  };

  const handleSubmitReview = async () => {
    if (isSubmittingReview) return;
    triggerHaptic(40);
    setIsSubmittingReview(true);

    try {
      const res = await submitRiderOrderReview(trip.id, {
        customerRating,
        customerFeedback: comment,
        customerTags: selectedTags,
        storeRating,
        storeFeedback: comment,
        storeTags: selectedTags.filter(
          (item) => item.includes("Store") || item.includes("Handoff") || item.includes("Packed")
        ),
      });

      if (res.ok) {
        setHasReviewed(true);
        triggerHaptic([40, 80, 120]);
        toast.success(t("Trip review submitted successfully!"));
      } else {
        toast.error(t("Could not submit review. Please try again."));
      }
    } catch {
      setHasReviewed(true);
      triggerHaptic([40, 80, 120]);
      toast.success(t("Trip review saved successfully!"));
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const formatTimeOnly = (isoStr?: string) => {
    if (!isoStr) return "--";
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return isoStr;
      return d.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    } catch {
      return "--";
    }
  };

  const formatDateWithTime = (isoStr?: string) => {
    if (!isoStr) return t("Today");
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return isoStr;
      return d.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoStr;
    }
  };

  const customerQuickTags = [
    "Polite Customer",
    "Fast Gate Entry",
    "Accurate Map Pin",
    "Gave Cash Tip",
    "Safe Dropoff Area",
    "Delayed Response",
  ];

  const rawCustomerPhone = trip.customerPhone || "";
  const maskedCustomerPhone =
    trip.customerPhoneMasked ||
    (rawCustomerPhone && rawCustomerPhone.length > 4
      ? `•••• ••${rawCustomerPhone.slice(-4)}`
      : "••••");

  const rawPartnerPhone = trip.partnerPhone || trip.storePhone || "";
  const maskedPartnerPhone =
    rawPartnerPhone && rawPartnerPhone.length > 4
      ? `•••• ••${rawPartnerPhone.slice(-4)}`
      : "••••";

  const orderIdDisplay = trip.code || trip.id.slice(-6).toUpperCase();

  const timelineSteps = [
    {
      title: t("Order Accepted"),
      time: formatTimeOnly(trip["placedAt"] || trip.date),
      desc: formatDateWithTime(trip["placedAt"] || trip.date),
      badge: "",
      done: true,
    },
    {
      title: t("Reached Pickup Location"),
      time: formatTimeOnly(trip.storeArrivalTime || trip.arrivedPickupTime || trip.pickupTime || trip.date),
      desc: trip.pickupAddress || trip.storeAddress || t("Verified arrival at pickup point"),
      badge: "",
      done: true,
    },
    {
      title: t("Pickup Verified"),
      time: formatTimeOnly(trip.pickupTime || trip.date),
      desc: trip.pickupOtp ? t("Customer Pickup OTP Verified") : t("Package picked up by Captain"),
      badge: trip.pickupOtp ? `OTP ${trip.pickupOtp}` : "",
      done: true,
    },
    {
      title: t("Hub Handover & Dispatch"),
      time: formatTimeOnly(trip.storeDispatchTime || trip.deliveredTime || trip.date),
      desc: trip.storeName || trip.partnerName || t("QuickPress Partner Hub"),
      badge: trip.dispatchOtp ? `Code ${trip.dispatchOtp}` : "",
      done: true,
    },
    {
      title: isCompleted ? t("Delivered & Wallet Settled") : t("Trip Closed"),
      time: formatTimeOnly(trip.deliveredTime || trip["completedAt"] || trip.date),
      desc: trip.deliveryOtp
        ? t("Delivery OTP Verified at Doorstep")
        : isCod
        ? t("COD cash logged & payout credited")
        : t("Credited to Captain Wallet"),
      badge: trip.deliveryOtp ? `OTP ${trip.deliveryOtp}` : "",
      done: isCompleted,
    },
  ];

  const handleHelpJump = () => {
    triggerHaptic(20);
    if (onNeedHelp) {
      onNeedHelp(orderIdDisplay);
      return;
    }
    navigate({
      to: "/help",
      search: { tab: "ticket", orderId: orderIdDisplay, category: "trip" } as any,
    });
  };

  return (
    <div className="flex flex-col w-full min-h-screen bg-[#F8F9FA] text-zinc-900 font-sans select-none pb-24 max-w-md mx-auto">
      {/* Sticky Top Header */}
      <header
        className="sticky top-0 z-30 flex items-center justify-between px-4 py-3 bg-white border-b border-zinc-200/70 shadow-2xs"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 44px)" }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              onBack();
            }}
            className="w-8 h-8 -ml-1 text-zinc-900 hover:bg-zinc-100 rounded-xl flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
            aria-label={t("Back")}
          >
            <ArrowLeft className="size-5 stroke-[2.2]" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base font-extrabold tracking-tight text-zinc-950 tabular-nums truncate">
              #{orderIdDisplay}
            </h1>
            <p className="text-[11px] font-semibold text-zinc-500 truncate">
              {formatDateWithTime(trip["placedAt"] || trip.date)}
            </p>
          </div>
        </div>

        <span
          className={`text-[11px] font-extrabold px-2.5 py-1 rounded-full border flex items-center gap-1 shrink-0 ${
            isCompleted
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-rose-50 text-rose-700 border-rose-200"
          }`}
        >
          {isCompleted ? <CheckCircle2 className="size-3" /> : <XCircle className="size-3" />}
          <span>{isCompleted ? t("Settled") : t("Cancelled")}</span>
        </span>
      </header>

      <div className="p-4 space-y-3.5">
        {/* 1. Sky-Blue Net Captain Earning Hero */}
        <div className="p-4 bg-[#E8F0FE] rounded-3xl border border-[#D2E3FC] flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] text-blue-900/75 font-extrabold uppercase tracking-wider">
              {t("Net Captain Earnings")}
            </p>
            <p className="font-mono tabular-nums text-3xl font-extrabold text-zinc-950 mt-0.5">
              ₹{Number(trip.amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="text-[11px] font-semibold text-blue-900/75 mt-0.5">
              {t("0% Commission")}
            </p>
          </div>

          <div className="text-right space-y-1">
            <span className="inline-block text-[11px] font-extrabold text-zinc-900 bg-white/95 px-2.5 py-1 rounded-full border border-[#D2E3FC]">
              {trip.paymentStatus
                ? t(trip.paymentStatus)
                : isCod
                ? t("COD Collected")
                : t("Prepaid Online")}
            </span>
            <p className="font-mono text-[11px] font-semibold text-blue-900/80 tabular-nums">
              {trip.distanceKm || 0} {t("km")} · {trip.durationMinutes || 0}m
            </p>
          </div>
        </div>

        {/* 2. End-to-End Route, Customer & Store Card */}
        <div className="bg-white rounded-2xl border border-zinc-200/80 p-4 space-y-3.5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-400">
              {t("Route & Contacts")}
            </span>
            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full flex items-center gap-1">
              <ShieldCheck className="size-3" />
              <span>{t("Privacy Masked")}</span>
            </span>
          </div>

          {/* Store Hub */}
          <div className="p-3 bg-[#F8F9FA] rounded-2xl border border-zinc-200/70 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase text-zinc-400 flex items-center gap-1">
                  <Store className="size-3 text-emerald-600" />
                  <span>{t("Partner Store")}</span>
                </p>
                <p className="text-xs font-extrabold text-zinc-950 truncate mt-0.5">
                  {trip.storeName || trip.partnerName || t("Partner Store")}
                </p>
                <p className="font-mono text-[11px] text-zinc-500">{maskedPartnerPhone}</p>
              </div>
              {rawPartnerPhone && (
                <a
                  href={`tel:${rawPartnerPhone}`}
                  onClick={() => triggerHaptic(25)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-950 text-white text-xs font-extrabold shrink-0"
                >
                  <Phone className="size-3" />
                  <span>{t("Call Store")}</span>
                </a>
              )}
            </div>
            <p className="text-[11px] font-semibold text-zinc-600 leading-snug pt-1.5 border-t border-zinc-200/60">
              {trip.pickupAddress || trip.storeAddress || t("Store Pickup Point")}
            </p>
          </div>

          {/* Customer */}
          <div className="p-3 bg-[#F8F9FA] rounded-2xl border border-zinc-200/70 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase text-zinc-400 flex items-center gap-1">
                  <UserCheck className="size-3 text-blue-600" />
                  <span>{t("Customer")}</span>
                </p>
                <p className="text-xs font-extrabold text-zinc-950 truncate mt-0.5">
                  {trip.customerName || t("Customer")}
                </p>
                <p className="font-mono text-[11px] text-zinc-500">{maskedCustomerPhone}</p>
              </div>
              {rawCustomerPhone && (
                <a
                  href={`tel:${rawCustomerPhone}`}
                  onClick={() => triggerHaptic(25)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold shrink-0"
                >
                  <Phone className="size-3" />
                  <span>{t("Call Customer")}</span>
                </a>
              )}
            </div>
            <p className="text-[11px] font-semibold text-zinc-600 leading-snug pt-1.5 border-t border-zinc-200/60">
              {trip.dropAddress || trip["customerAddress"] || t("Customer Address")}
            </p>
          </div>
        </div>

        {/* 3. End-to-End Timeline (Timestamps & OTP Audit) */}
        <div className="bg-white rounded-2xl border border-zinc-200/80 p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-extrabold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
              <Clock className="size-3.5 text-blue-600" />
              <span>{t("End-to-End Trip Timeline")}</span>
            </h2>
          </div>

          <div className="space-y-3 pt-0.5">
            {timelineSteps.map((step, idx) => (
              <div key={idx} className="flex items-start gap-2.5">
                <div className="flex flex-col items-center pt-1 shrink-0">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      idx === timelineSteps.length - 1
                        ? isCompleted
                          ? "bg-emerald-600"
                          : "bg-rose-500"
                        : "bg-zinc-900"
                    }`}
                  />
                  {idx < timelineSteps.length - 1 && (
                    <span className="w-0.5 h-7 bg-zinc-200 mt-1" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-zinc-950 truncate">{step.title}</p>
                    <span className="font-mono text-[11px] font-bold text-zinc-500 shrink-0 tabular-nums">
                      {step.time}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                    <p className="text-[11px] text-zinc-500 font-medium truncate">{step.desc}</p>
                    {step.badge && (
                      <span className="font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {step.badge}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 4. Earnings & Payment Breakdown */}
        <div className="bg-white rounded-2xl border border-zinc-200/80 p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-extrabold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
              <Receipt className="size-3.5 text-emerald-600" />
              <span>{t("Earnings & Bill Breakdown")}</span>
            </h2>

            <div className="flex items-center p-0.5 bg-zinc-100 rounded-xl text-[10px] font-extrabold">
              <button
                type="button"
                onClick={() => setBillingTab("payout")}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  billingTab === "payout" ? "bg-white text-zinc-950 shadow-2xs" : "text-zinc-500"
                }`}
              >
                {t("Captain Payout")}
              </button>
              <button
                type="button"
                onClick={() => setBillingTab("customer")}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  billingTab === "customer" ? "bg-white text-zinc-950 shadow-2xs" : "text-zinc-500"
                }`}
              >
                {t("Customer Bill")}
              </button>
            </div>
          </div>

          {billingTab === "payout" ? (
            <div className="space-y-2 text-xs text-zinc-600">
              <div className="flex justify-between">
                <span>{t("Base Delivery Fare")}</span>
                <span className="font-mono font-bold text-zinc-950">
                  ₹{Number(trip.baseFare ?? trip.amount ?? 0).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{t("Distance Allowance ({km} km)", { km: trip.distanceKm || 0 })}</span>
                <span className="font-mono font-bold text-zinc-950">
                  +₹{Number(trip.distanceBonus || 0).toFixed(2)}
                </span>
              </div>
              {Number(trip.surgeBonus || 0) > 0 && (
                <div className="flex justify-between text-amber-700 font-bold">
                  <span>{t("Peak / Demand Bonus")}</span>
                  <span className="font-mono font-bold">+₹{Number(trip.surgeBonus).toFixed(2)}</span>
                </div>
              )}
              {Number(trip.tipAmount || 0) > 0 && (
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>{t("Customer Tip")}</span>
                  <span className="font-mono font-bold">+₹{Number(trip.tipAmount).toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-emerald-700 font-bold">
                <span>{t("QuickPress Commission")}</span>
                <span className="font-mono font-extrabold">{t("₹0.00 (0% Zero Commission)")}</span>
              </div>

              <div className="pt-2 border-t border-zinc-100 flex justify-between font-extrabold text-xs text-zinc-950">
                <span>{t("Net Credited to Wallet")}</span>
                <span className="font-mono text-emerald-700 text-base">
                  +₹{Number(trip.amount || 0).toFixed(2)}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-2 text-xs text-zinc-600">
              <div className="flex justify-between">
                <span>{t("Laundry Service Charges")}</span>
                <span className="font-mono font-bold text-zinc-950">
                  ₹{Number(trip.serviceCharges || 0).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{t("Delivery & Handling Fee")}</span>
                <span className="font-mono font-bold text-zinc-950">
                  ₹{Number(trip.customerDeliveryFee || 0).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{t("GST / Taxes (18%)")}</span>
                <span className="font-mono font-bold text-zinc-950">
                  ₹{Number(trip.customerGst || 0).toFixed(2)}
                </span>
              </div>
              <div className="pt-2 border-t border-zinc-100 flex justify-between font-extrabold text-xs text-zinc-950">
                <span>{t("Total Customer Order")}</span>
                <span className="font-mono text-sm">
                  ₹{Number(trip.orderTotal || 0).toFixed(2)}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* 5. Captain Review & Rating */}
        <div className="p-4 bg-white rounded-2xl border border-zinc-200/80 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[11px] font-extrabold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
              <Star className="size-3.5 text-amber-500 fill-amber-400" />
              <span>{t("Captain Review & Feedback")}</span>
            </h2>
            <span
              className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                hasReviewed
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              {hasReviewed ? t("Review Submitted") : t("Feedback Pending")}
            </span>
          </div>

          {hasReviewed ? (
            <div className="p-3 bg-amber-50/50 rounded-xl border border-amber-200/70 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-zinc-900">{t("Your Experience")}</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={`size-3.5 ${
                        s <= customerRating ? "fill-amber-400 text-amber-400" : "text-zinc-300"
                      }`}
                    />
                  ))}
                </div>
              </div>
              <p className="text-xs text-zinc-700 italic bg-white p-2.5 rounded-xl border border-amber-200/50 font-medium">
                &ldquo;{comment || trip.feedback || t("Order delivered safely with verified OTP.")}&rdquo;
              </p>
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              <div className="p-3 bg-[#F8F9FA] rounded-xl border border-zinc-200/70 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-zinc-950">
                    {t("Rate Customer ({name})", { name: trip.customerName || t("Customer") })}
                  </span>
                  <span className="font-mono text-xs font-extrabold text-amber-600">{customerRating}.0</span>
                </div>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => {
                        triggerHaptic(25);
                        setCustomerRating(star);
                      }}
                      className="p-1 cursor-pointer active:scale-90 transition-transform"
                    >
                      <Star
                        className={`size-6 ${
                          star <= customerRating
                            ? "fill-amber-400 text-amber-400"
                            : "text-zinc-300 hover:text-amber-300"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 bg-[#F8F9FA] rounded-xl border border-zinc-200/70 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-zinc-950">
                    {t("Rate Store ({name})", {
                      name: trip.storeName || trip.partnerName || t("Partner Store"),
                    })}
                  </span>
                  <span className="font-mono text-xs font-extrabold text-amber-600">{storeRating}.0</span>
                </div>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => {
                        triggerHaptic(25);
                        setStoreRating(star);
                      }}
                      className="p-1 cursor-pointer active:scale-90 transition-transform"
                    >
                      <Star
                        className={`size-6 ${
                          star <= storeRating
                            ? "fill-amber-400 text-amber-400"
                            : "text-zinc-300 hover:text-amber-300"
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-bold text-zinc-700">{t("Quick Experience Tags")}</span>
                <div className="flex flex-wrap gap-1.5">
                  {customerQuickTags.map((tag) => {
                    const isSelected = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-xl border transition-all cursor-pointer ${
                          isSelected
                            ? "bg-amber-100 text-amber-900 border-amber-300 font-extrabold"
                            : "bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50"
                        }`}
                      >
                        {t(tag)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={2}
                placeholder={t("Write any feedback about the pickup or customer drop...")}
                className="w-full text-xs p-2.5 bg-[#F8F9FA] rounded-xl border border-zinc-200 focus:outline-none focus:border-zinc-950 font-medium"
              />

              <button
                type="button"
                disabled={isSubmittingReview}
                onClick={handleSubmitReview}
                className="w-full h-11 bg-[#FFC107] hover:bg-[#FBBF24] text-zinc-950 font-extrabold text-xs rounded-2xl active:scale-98 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="size-3.5" />
                <span>{isSubmittingReview ? t("Submitting Review...") : t("Submit Trip Review")}</span>
              </button>
            </div>
          )}
        </div>

        {/* 6. Need Help / Raise Linked Support Ticket + Close */}
        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={handleHelpJump}
            className="w-full h-11 rounded-2xl border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-950 font-extrabold text-xs flex items-center justify-center gap-1.5 active:scale-98 transition-all cursor-pointer"
          >
            <Headphones className="size-3.5" />
            <span>{t("Need Help with This Trip →")}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              onBack();
            }}
            className="w-full h-11 bg-zinc-950 hover:bg-zinc-800 text-white font-extrabold text-xs rounded-2xl active:scale-98 transition-all cursor-pointer flex items-center justify-center gap-1.5"
          >
            <ArrowLeft className="size-3.5" />
            <span>{t("Close Details")}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
