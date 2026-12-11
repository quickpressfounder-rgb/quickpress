import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Check, Loader2, Star } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { apiPost } from "@/api/customer/api/http-client";
import { fetchOrderDetail } from "@/api/customer/order-api";
import { useAuthGuard } from "@/hooks/useAuthGuard";

type RateSearch = {
  storeName?: string | undefined;
  riderName?: string | undefined;
  code?: string | undefined;
  tipAmount?: number | undefined;
};

export const Route = createFileRoute("/rate/$orderId")({
  validateSearch: (search: Record<string, unknown>): RateSearch => ({
    storeName: typeof search["storeName"] === "string" ? search["storeName"] : undefined,
    riderName: typeof search["riderName"] === "string" ? search["riderName"] : undefined,
    code: typeof search["code"] === "string" ? search["code"] : undefined,
    tipAmount:
      search["tipAmount"] !== undefined && !isNaN(Number(search["tipAmount"]))
        ? Number(search["tipAmount"])
        : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Rate Your Order — QuickPress" },
      { name: "description", content: "Rate your QuickPress laundry partner and delivery captain." },
    ],
  }),
  component: RateOrderScreen,
});

const STORE_TAGS = [
  "Clean Wash",
  "Fresh Fragrance",
  "Neat Fold",
  "Steam Iron",
  "On Time",
  "Fabric Care",
];

const RIDER_TAGS = [
  "On Time",
  "Polite",
  "Careful Pickup",
  "Smooth Delivery",
];

const TIP_OPTIONS = [0, 10, 20, 50];

function RateOrderScreen() {
  useAuthGuard();
  const navigate = useNavigate();
  const { orderId } = Route.useParams();
  const search = Route.useSearch();

  const [storeName, setStoreName] = useState(search.storeName || "Laundry Store");
  const [riderName, setRiderName] = useState(search.riderName || "Delivery Captain");
  const [orderCode, setOrderCode] = useState(search.code || orderId);

  const [storeRating, setStoreRating] = useState(5);
  const [selectedStoreTags, setSelectedStoreTags] = useState<string[]>([
    "Clean Wash",
    "Neat Fold",
  ]);
  const [storeFeedback, setStoreFeedback] = useState("");

  const [riderRating, setRiderRating] = useState(5);
  const [selectedRiderTags, setSelectedRiderTags] = useState<string[]>([
    "On Time",
    "Polite",
  ]);
  const [riderFeedback, setRiderFeedback] = useState("");
  const [tipAmount, setTipAmount] = useState<number>(() => search.tipAmount ?? 0);

  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchOrderDetail(orderId)
      .then((detail) => {
        if (!alive || !detail) return;
        if (detail.code) setOrderCode(detail.code);
        if (detail.partner?.name) setStoreName(detail.partner.name);
        if (
          detail.rider?.name &&
          !detail.rider.name.toLowerCase().includes("not assigned") &&
          !detail.rider.name.toLowerCase().includes("assigning")
        ) {
          setRiderName(detail.rider.name);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [orderId]);

  const toggleTag = (
    list: string[],
    setter: (next: string[]) => void,
    tag: string,
  ) => {
    setter(list.includes(tag) ? list.filter((t) => t !== tag) : [...list, tag]);
  };

  const goBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      void navigate({ to: "/track/$orderId", params: { orderId } });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || submitted) return;
    setSubmitting(true);
    try {
      await apiPost(`/api/orders/${orderId}/review`, {
        storeRating,
        storeFeedback: storeFeedback.trim(),
        storeTags: selectedStoreTags,
        riderRating,
        riderFeedback: riderFeedback.trim(),
        riderTags: selectedRiderTags,
        tipAmount,
      });
      setSubmitted(true);
      toast.success("Thank you for your review!");
      window.setTimeout(() => {
        goBack();
      }, 900);
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit review. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative min-h-screen bg-[#f8fafc] dark:bg-zinc-950 text-foreground pb-28">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col">
        {/* Clean Editorial Top Bar */}
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md px-4 pb-3.5 pt-[max(0.875rem,calc(env(safe-area-inset-top,0px)+0.5rem))]">
          <button
            type="button"
            aria-label="Go back"
            onClick={goBack}
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-muted active:scale-[0.95]"
          >
            <ArrowLeft className="size-4.5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] font-bold tracking-tight text-foreground">
              Rate your order
            </h1>
            <p className="truncate text-[11px] font-medium text-muted-foreground">
              Order #{orderCode} · Delivered
            </p>
          </div>
        </header>

        {submitted ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <div className="flex size-14 items-center justify-center rounded-full bg-[#0c831f]/10 text-[#0c831f]">
              <Check className="size-7 stroke-[2.5]" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-foreground">Review submitted</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Your feedback helps {storeName} and {riderName} maintain service quality.
            </p>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 space-y-3 px-4 pt-3.5">
            {/* 1. Store Rating Card */}
            <section className="rounded-2xl border border-border bg-card p-4">
              <p className="text-[12px] font-medium text-muted-foreground">Laundromat Store</p>
              <h2 className="mt-0.5 text-[15px] font-bold text-foreground">{storeName}</h2>

              <div className="mt-3 flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => {
                  const active = star <= storeRating;
                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setStoreRating(star)}
                      aria-label={`Rate store ${star} stars`}
                      className={`flex size-10 items-center justify-center rounded-xl border transition-colors ${
                        active
                          ? "border-[#0c831f] bg-[#0c831f]/10 text-[#0c831f]"
                          : "border-border bg-background text-muted-foreground hover:border-foreground/30"
                      }`}
                    >
                      <Star className={`size-4.5 ${active ? "fill-current" : ""}`} />
                    </button>
                  );
                })}
              </div>

              <div className="mt-3.5 flex flex-wrap gap-1.5">
                {STORE_TAGS.map((tag) => {
                  const active = selectedStoreTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(selectedStoreTags, setSelectedStoreTags, tag)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? "border-[#0c831f] bg-[#0c831f]/10 font-semibold text-[#0c831f]"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>

              <textarea
                rows={2}
                value={storeFeedback}
                onChange={(e) => setStoreFeedback(e.target.value)}
                placeholder="Share feedback about garment quality (optional)"
                className="mt-3.5 w-full resize-none rounded-xl border border-border bg-muted/40 p-3 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-[#0c831f]"
              />
            </section>

            {/* 2. Delivery Captain Rating Card */}
            <section className="rounded-2xl border border-border bg-card p-4">
              <p className="text-[12px] font-medium text-muted-foreground">Delivery Captain</p>
              <h2 className="mt-0.5 text-[15px] font-bold text-foreground">{riderName}</h2>

              <div className="mt-3 flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => {
                  const active = star <= riderRating;
                  return (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRiderRating(star)}
                      aria-label={`Rate captain ${star} stars`}
                      className={`flex size-10 items-center justify-center rounded-xl border transition-colors ${
                        active
                          ? "border-[#0c831f] bg-[#0c831f]/10 text-[#0c831f]"
                          : "border-border bg-background text-muted-foreground hover:border-foreground/30"
                      }`}
                    >
                      <Star className={`size-4.5 ${active ? "fill-current" : ""}`} />
                    </button>
                  );
                })}
              </div>

              <div className="mt-3.5 flex flex-wrap gap-1.5">
                {RIDER_TAGS.map((tag) => {
                  const active = selectedRiderTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(selectedRiderTags, setSelectedRiderTags, tag)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? "border-[#0c831f] bg-[#0c831f]/10 font-semibold text-[#0c831f]"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                value={riderFeedback}
                onChange={(e) => setRiderFeedback(e.target.value)}
                placeholder="Optional note for captain"
                className="mt-3.5 h-10 w-full rounded-xl border border-border bg-muted/40 px-3 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-[#0c831f]"
              />
            </section>

            {/* 3. Captain Tip Card */}
            <section className="rounded-2xl border border-border bg-card p-4">
              <p className="text-[13px] font-bold text-foreground">Add tip for Captain</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {TIP_OPTIONS.map((amt) => {
                  const active = tipAmount === amt;
                  return (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setTipAmount(amt)}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "border-[#0c831f] bg-[#0c831f]/10 text-[#0c831f]"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {amt === 0 ? "No tip" : `₹${amt}`}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Sticky Bottom Submit CTA */}
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md">
              <div className="mx-auto w-full max-w-md px-4 pb-[max(1rem,calc(env(safe-area-inset-bottom,0px)+0.5rem))] pt-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 text-sm font-bold text-white transition-all hover:bg-zinc-800 active:scale-[0.985] disabled:opacity-60 dark:bg-white dark:text-zinc-950"
                >
                  {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
                  <span>{submitting ? "Submitting…" : "Submit Review"}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}

