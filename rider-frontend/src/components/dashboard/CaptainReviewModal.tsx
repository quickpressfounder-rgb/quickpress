import { useState } from "react";
import { Star, X, Sparkles, User, Store, ShieldCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { submitRiderOrderReview, RiderReviewPayload } from "@/api/rider/rider-orders-api";
import { useLanguage } from "../../lib/i18n";

interface CaptainReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderId: string;
  orderCode?: string | undefined;
  customerName?: string | undefined;
  storeName?: string | undefined;
  onSuccess?: (() => void) | undefined;
}

const CUSTOMER_TAGS = [
  "Quick OTP Share",
  "Polite Demeanor",
  "Easy Location Reach",
  "Prompt Cash Payment",
  "Helpful Landmarks",
];

const STORE_TAGS = [
  "Fast Handover",
  "Ready on Time",
  "Neat Packaging",
  "Helpful Staff",
  "Accurate Tagging",
];

export function CaptainReviewModal({
  isOpen,
  onClose,
  orderId,
  orderCode,
  customerName,
  storeName,
  onSuccess,
}: CaptainReviewModalProps) {
  const { t } = useLanguage();
  const resolvedCustomerName = customerName || t("Customer");
  const resolvedStoreName = storeName || t("Partner Store");
  const customerTagOptions = [
    { value: "Quick OTP Share", label: t("Quick OTP Share") },
    { value: "Polite Demeanor", label: t("Polite Demeanor") },
    { value: "Easy Location Reach", label: t("Easy Location Reach") },
    { value: "Prompt Cash Payment", label: t("Prompt Cash Payment") },
    { value: "Helpful Landmarks", label: t("Helpful Landmarks") },
  ];
  const storeTagOptions = [
    { value: "Fast Handover", label: t("Fast Handover") },
    { value: "Ready on Time", label: t("Ready on Time") },
    { value: "Neat Packaging", label: t("Neat Packaging") },
    { value: "Helpful Staff", label: t("Helpful Staff") },
    { value: "Accurate Tagging", label: t("Accurate Tagging") },
  ];

  const [customerRating, setCustomerRating] = useState(5);
  const [customerHover, setCustomerHover] = useState(0);
  const [customerFeedback, setCustomerFeedback] = useState("");
  const [selectedCustomerTags, setSelectedCustomerTags] = useState<string[]>([
    "Quick OTP Share",
    "Polite Demeanor",
  ]);

  const [storeRating, setStoreRating] = useState(5);
  const [storeHover, setStoreHover] = useState(0);
  const [storeFeedback, setStoreFeedback] = useState("");
  const [selectedStoreTags, setSelectedStoreTags] = useState<string[]>([
    "Fast Handover",
    "Ready on Time",
  ]);

  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const toggleCustomerTag = (tag: string) => {
    setSelectedCustomerTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const toggleStoreTag = (tag: string) => {
    setSelectedStoreTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const trimmedCustomerFeedback = customerFeedback.trim();
      const trimmedStoreFeedback = storeFeedback.trim();
      const payload: RiderReviewPayload = {
        customerRating,
        ...(trimmedCustomerFeedback ? { customerFeedback: trimmedCustomerFeedback } : {}),
        customerTags: selectedCustomerTags,
        storeRating,
        ...(trimmedStoreFeedback ? { storeFeedback: trimmedStoreFeedback } : {}),
        storeTags: selectedStoreTags,
      };

      await submitRiderOrderReview(orderId, payload);
      toast.success(t("Ratings submitted successfully! Customer & Partner reputations updated."));
      onSuccess?.();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || t("Failed to submit ratings. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="relative w-full max-w-lg overflow-hidden rounded-3xl bg-white p-6 shadow-2xl border border-neutral-200 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-100 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-10 items-center justify-center rounded-2xl bg-emerald-50 text-[#00C853] border border-emerald-200">
              <Sparkles className="size-5" />
            </span>
            <div>
              <h3 className="text-base font-black text-black">
                {t("Rate Customer & Store")}
              </h3>
              <p className="text-[11px] font-bold text-neutral-500">
                {t("Trip Order #{code}", { code: orderCode || orderId })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-full bg-neutral-100 text-neutral-500 hover:bg-neutral-200 active:scale-95 transition-all"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-6">
          {/* SECTION 1: RATE CUSTOMER */}
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-50/20 p-4.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-xl bg-[#00C853] text-white">
                  <User className="size-4" />
                </span>
                <div>
                  <h4 className="text-xs font-black text-black uppercase tracking-wide">
                    {t("Rate Customer")}
                  </h4>
                  <p className="text-[11px] font-bold text-neutral-600">{resolvedCustomerName}</p>
                </div>
              </div>
              <span className="text-xs font-black text-[#00C853] bg-emerald-100/60 px-2 py-0.5 rounded-full">
                {customerRating} / 5
              </span>
            </div>

            {/* Stars */}
            <div className="flex items-center justify-center gap-2 py-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setCustomerRating(star)}
                  onMouseEnter={() => setCustomerHover(star)}
                  onMouseLeave={() => setCustomerHover(0)}
                  className="p-1 transition-transform hover:scale-115 active:scale-95"
                >
                  <Star
                    className={`size-7 transition-colors ${
                      star <= (customerHover || customerRating)
                        ? "fill-amber-400 text-amber-400 drop-shadow-xs"
                        : "fill-neutral-100 text-neutral-300"
                    }`}
                  />
                </button>
              ))}
            </div>

            {/* Quick Tags */}
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-neutral-500 mb-1.5">
                {t("Customer Delivery Experience")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {customerTagOptions.map((tag) => {
                  const active = selectedCustomerTags.includes(tag.value);
                  return (
                    <button
                      key={tag.value}
                      type="button"
                      onClick={() => toggleCustomerTag(tag.value)}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-xl transition-all ${
                        active
                          ? "bg-[#00C853] text-white shadow-xs"
                          : "bg-white border border-neutral-200 text-neutral-700 hover:border-neutral-300"
                      }`}
                    >
                      {active ? `✓ ${tag.label}` : `+ ${tag.label}`}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Comment */}
            <div>
              <textarea
                value={customerFeedback}
                onChange={(e) => setCustomerFeedback(e.target.value)}
                placeholder={t("Write feedback for customer (optional)...")}
                rows={2}
                className="w-full rounded-xl border border-neutral-200 bg-white p-2.5 text-xs font-semibold text-black placeholder:text-neutral-400 focus:border-[#00C853] focus:outline-hidden"
              />
            </div>
          </div>

          {/* SECTION 2: RATE PARTNER STORE */}
          <div className="rounded-2xl border border-neutral-200 bg-neutral-50/40 p-4.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex size-7 items-center justify-center rounded-xl bg-neutral-800 text-white">
                  <Store className="size-4" />
                </span>
                <div>
                  <h4 className="text-xs font-black text-black uppercase tracking-wide">
                    {t("Rate Partner Store")}
                  </h4>
                  <p className="text-[11px] font-bold text-neutral-600">{resolvedStoreName}</p>
                </div>
              </div>
              <span className="text-xs font-black text-neutral-800 bg-neutral-200/70 px-2 py-0.5 rounded-full">
                {storeRating} / 5
              </span>
            </div>

            {/* Stars */}
            <div className="flex items-center justify-center gap-2 py-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setStoreRating(star)}
                  onMouseEnter={() => setStoreHover(star)}
                  onMouseLeave={() => setStoreHover(0)}
                  className="p-1 transition-transform hover:scale-115 active:scale-95"
                >
                  <Star
                    className={`size-7 transition-colors ${
                      star <= (storeHover || storeRating)
                        ? "fill-amber-400 text-amber-400 drop-shadow-xs"
                        : "fill-neutral-100 text-neutral-300"
                    }`}
                  />
                </button>
              ))}
            </div>

            {/* Quick Tags */}
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-neutral-500 mb-1.5">
                {t("Store Readiness & Handover")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {storeTagOptions.map((tag) => {
                  const active = selectedStoreTags.includes(tag.value);
                  return (
                    <button
                      key={tag.value}
                      type="button"
                      onClick={() => toggleStoreTag(tag.value)}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-xl transition-all ${
                        active
                          ? "bg-neutral-900 text-white shadow-xs"
                          : "bg-white border border-neutral-200 text-neutral-700 hover:border-neutral-300"
                      }`}
                    >
                      {active ? `✓ ${tag.label}` : `+ ${tag.label}`}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Comment */}
            <div>
              <textarea
                value={storeFeedback}
                onChange={(e) => setStoreFeedback(e.target.value)}
                placeholder={t("Write feedback for partner store (optional)...")}
                rows={2}
                className="w-full rounded-xl border border-neutral-200 bg-white p-2.5 text-xs font-semibold text-black placeholder:text-neutral-400 focus:border-[#00C853] focus:outline-hidden"
              />
            </div>
          </div>

          {/* Trust Badge & Submit CTA */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-neutral-500">
              <ShieldCheck className="size-4 text-[#00C853]" />
              {t("Captain feedback helps reward great customers and best partner stores")}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 flex items-center justify-center gap-2 rounded-2xl bg-[#00C853] hover:bg-[#00B248] text-white font-black text-sm shadow-md active:scale-98 transition-all disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> {t("Submitting Ratings...")}
                </>
              ) : (
                t("Submit Mutual Ratings ⭐")
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
