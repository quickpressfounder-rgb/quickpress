import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  MessageSquare,
  Package,
  Search,
  Send,
  Star,
  Store,
  ThumbsUp,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import {
  fetchPartnerCommissionTier,
  type PartnerCommissionTier,
} from "../api/partner/partner-commission-api";
import {
  computeReviewStats,
  fetchPartnerReviews,
  submitPartnerReviewReply,
  type PartnerReview,
  type ReviewStats,
} from "../api/partner/partner-reviews-api";
import { PullToRefresh } from "../components/dashboard/PullToRefresh";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { useLanguage } from "../lib/i18n";
import { partnerRoutes } from "../navigation/partner-routes";

function formatReviewDate(dateStr: string, language: string): string {
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleString(`${language}-IN`, {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return dateStr;
  }
}

const SMART_REPLY_TEMPLATES = [
  "Thank you so much for trusting QuickPress with your garments! Glad you loved the finish and packaging.",
  "Thanks for the wonderful review! Our master ironers take extra pride in crisp folds. Looking forward to serving you again!",
  "Thank you for your valuable feedback! We appreciate your support and strive to deliver pure freshness every time.",
  "We sincerely apologize for any delay. We have tightened slot dispatch to ensure faster delivery next time.",
];

export function PartnerReviewsScreen() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const [reviews, setReviews] = useState<PartnerReview[]>([]);
  const [commissionTier, setCommissionTier] = useState<PartnerCommissionTier | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedRating, setSelectedRating] = useState<number | "all">("all");
  const [replyFilter, setReplyFilter] = useState<"all" | "pending" | "replied">("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Reply Composer State
  const [activeReplyId, setActiveReplyId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [submittingReply, setSubmittingReply] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [data, tierData] = await Promise.all([
        fetchPartnerReviews(),
        fetchPartnerCommissionTier().catch(() => null),
      ]);
      setReviews(data);
      if (tierData) setCommissionTier(tierData);
    } catch {
      toast.error(t("Failed to load customer reviews.", "Failed to load customer reviews."));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const stats: ReviewStats = useMemo(() => computeReviewStats(reviews), [reviews]);

  const pendingReplyCount = useMemo(
    () => reviews.filter((r) => !r.reply || r.reply.trim().length === 0).length,
    [reviews],
  );

  const filteredReviews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reviews.filter((r) => {
      if (selectedRating !== "all" && Math.round(r.rating) !== selectedRating) {
        return false;
      }
      const hasReply = Boolean(r.reply && r.reply.trim().length > 0);
      if (replyFilter === "pending" && hasReply) return false;
      if (replyFilter === "replied" && !hasReply) return false;
      if (q) {
        const matchesName = r.customerName.toLowerCase().includes(q);
        const matchesComment = r.comment.toLowerCase().includes(q);
        const matchesOrder = r.orderCode?.toLowerCase().includes(q);
        const matchesService = r.serviceName?.toLowerCase().includes(q);
        if (!matchesName && !matchesComment && !matchesOrder && !matchesService) {
          return false;
        }
      }
      return true;
    });
  }, [reviews, selectedRating, replyFilter, searchQuery]);

  const handleStartReply = (review: PartnerReview) => {
    setActiveReplyId(review.id);
    setReplyText(review.reply || "");
  };

  const handleCancelReply = () => {
    setActiveReplyId(null);
    setReplyText("");
  };

  const handleSubmitReply = async (reviewId: string) => {
    if (!replyText.trim()) {
      toast.error(t("Please enter a reply message before posting.", "Please enter a reply message before posting."));
      return;
    }
    setSubmittingReply(true);
    try {
      const updated = await submitPartnerReviewReply(reviewId, replyText);
      setReviews((prev) =>
        prev.map((r) =>
          r.id === reviewId
            ? {
                ...r,
                ...(updated.reply !== undefined ? { reply: updated.reply } : {}),
                ...(updated.repliedAt !== undefined ? { repliedAt: updated.repliedAt } : {}),
              }
            : r,
        ),
      );
      toast.success(
        t(
          "Reply posted! It is now visible on your customer store profile.",
          "Reply posted! It is now visible on your customer store profile.",
        ),
      );
      setActiveReplyId(null);
      setReplyText("");
    } catch {
      toast.error(t("Failed to post reply. Please try again.", "Failed to post reply. Please try again."));
    } finally {
      setSubmittingReply(false);
    }
  };

  const isSuperTier = Boolean(commissionTier && (commissionTier.ratingModifierPct ?? 0) < 0);
  const isLowRatingTier = Boolean(commissionTier?.lowRatingAlert);

  return (
    <PartnerLayout
      activeTab="profile"
      title={t("Reviews & Ratings", "Reviews & Ratings")}
      subtitle={`${stats.averageRating} ★ · ${stats.totalReviews} ${t("Verified Reviews", "Verified Reviews")}`}
    >
      <div className="min-h-full bg-[#F6F7F9] pb-24 md:pb-12 text-zinc-950">
        {/* Sticky Unified Header */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md app-header-safe">
          <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (window.history.length > 1) {
                    window.history.back();
                  } else {
                    navigate({ to: partnerRoutes.profile });
                  }
                }}
                aria-label="Go back"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-900 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowLeft className="size-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-[15px] sm:text-base font-extrabold tracking-tight text-zinc-950 truncate">
                  {t("Reviews & Ratings", "Reviews & Ratings")}
                </h1>
                <p className="text-[11px] font-semibold text-zinc-500 tabular-nums truncate">
                  {stats.averageRating} ★ · {stats.totalReviews} {t("Verified Reviews", "Verified Reviews")}
                </p>
              </div>
            </div>

            <span className="shrink-0 rounded-full border border-[#DBE4FF] bg-[#F4F7FF] px-3 py-1 text-[11px] font-extrabold text-[#0055FF] tabular-nums">
              {stats.responseRate}% {t("Replied", "Replied")}
            </span>
          </div>
        </header>

        {/* Main Workspace */}
        <div className="mx-auto w-full max-w-4xl px-4 py-4 sm:px-6 sm:py-6">
          <PullToRefresh onRefresh={loadData}>
            <div className="space-y-3.5">
              {/* 1. Commission Tier & Quality Impact Card */}
              {commissionTier && (
                <section
                  className={`rounded-[20px] border border-zinc-200/90 border-t-[3px] bg-white p-4 ${
                    isLowRatingTier
                      ? "border-t-rose-600"
                      : isSuperTier
                        ? "border-t-emerald-600"
                        : "border-t-[#0055FF]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-extrabold text-zinc-950">
                        {commissionTier.ratingTier || t("Standard Partner", "Standard Partner")}
                      </span>
                      <span className="rounded-full bg-[#F4F7FF] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#0055FF] tabular-nums">
                        {commissionTier.commissionRatePct}% {t("Fee", "Fee")}
                      </span>
                      {(commissionTier.ratingModifierPct ?? 0) !== 0 && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold tabular-nums ${
                            (commissionTier.ratingModifierPct ?? 0) < 0
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {(commissionTier.ratingModifierPct ?? 0) > 0 ? "+" : ""}
                          {commissionTier.ratingModifierPct}% {t("Boost", "Boost")}
                        </span>
                      )}
                    </div>

                    {(commissionTier.qualityBonusPerOrder ?? 0) > 0 && (
                      <span className="font-mono text-xs font-extrabold text-emerald-700">
                        +₹{commissionTier.qualityBonusPerOrder}/{t("order", "order")}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11.5px] font-medium text-zinc-500 leading-relaxed">
                    {commissionTier.ratingBenefitText ||
                      t(
                        "Reach 4.7★+ Bayesian rating across 5+ verified orders to unlock Super Partner -1.5% commission discount + ₹5/order Quality Bonus.",
                        "Reach 4.7★+ Bayesian rating across 5+ verified orders to unlock Super Partner -1.5% commission discount + ₹5/order Quality Bonus.",
                      )}
                  </p>
                </section>
              )}

              {/* 2. Unified Store Rating Scorecard */}
              <section className="rounded-[22px] border border-zinc-200/90 bg-white p-4 sm:p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                  <div>
                    <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-zinc-500">
                      {t("Store Rating", "Store Rating")}
                    </span>
                    <div className="mt-1 flex items-baseline gap-2.5">
                      <span className="text-3xl sm:text-4xl font-black tracking-tight text-zinc-950 tabular-nums">
                        {stats.averageRating}
                      </span>
                      <div className="flex items-center gap-0.5 text-amber-500">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`size-4 ${
                              s <= Math.round(stats.averageRating)
                                ? "fill-amber-400 text-amber-500"
                                : "fill-zinc-100 text-zinc-300"
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                    <p className="mt-1 text-[11.5px] font-semibold text-zinc-500 tabular-nums">
                      {stats.totalReviews} {t("verified orders", "verified orders")} ·{" "}
                      <span className="text-[#0055FF] font-bold">
                        {stats.responseRate}% {t("replied", "replied")}
                      </span>
                    </p>
                  </div>

                  {/* Interactive Star Distribution Bars */}
                  <div className="w-full sm:max-w-[230px] space-y-1.5">
                    {[5, 4, 3, 2, 1].map((star) => {
                      const count = (stats.breakdown as Record<number, number>)[star] || 0;
                      const percent =
                        stats.totalReviews > 0 ? Math.round((count / stats.totalReviews) * 100) : 0;
                      const isSelected = selectedRating === star;
                      return (
                        <button
                          key={star}
                          type="button"
                          onClick={() =>
                            setSelectedRating((prev) => (prev === star ? "all" : star))
                          }
                          className={`flex w-full items-center gap-2 rounded-lg px-1.5 py-0.5 text-[11px] font-bold transition-colors cursor-pointer ${
                            isSelected ? "bg-[#F4F7FF] text-[#0055FF]" : "hover:bg-zinc-50 text-zinc-700"
                          }`}
                        >
                          <span className="w-6 text-left tabular-nums">{star}★</span>
                          <div className="flex-1 h-1.5 rounded-full bg-zinc-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                star >= 4
                                  ? "bg-[#0055FF]"
                                  : star === 3
                                    ? "bg-amber-500"
                                    : "bg-rose-500"
                              }`}
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <span className="w-6 text-right text-zinc-400 tabular-nums">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {stats.highlights.length > 0 && (
                  <div className="mt-3.5 pt-3 border-t border-zinc-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {stats.highlights.map((h, idx) => (
                      <span
                        key={h.tag}
                        className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                          idx === 0
                            ? "border-[#DBE4FF] bg-[#F4F7FF] text-[#0055FF]"
                            : "border-zinc-200 bg-[#F6F7F9] text-zinc-700"
                        }`}
                      >
                        <span>{h.tag}</span>
                        <span className="opacity-65 tabular-nums">({h.count})</span>
                      </span>
                    ))}
                  </div>
                )}
              </section>

              {/* 3. Single-Row Filters & Search */}
              <section className="rounded-[20px] border border-zinc-200/90 bg-white p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setReplyFilter("all")}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-bold transition-all cursor-pointer ${
                      replyFilter === "all"
                        ? "bg-[#0055FF] text-white shadow-[0_3px_10px_-2px_rgba(0,85,255,0.35)]"
                        : "bg-[#F6F7F9] text-zinc-700 hover:bg-zinc-200/70"
                    }`}
                  >
                    {t("All", "All")} ({reviews.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setReplyFilter("pending")}
                    className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11.5px] font-bold transition-all cursor-pointer ${
                      replyFilter === "pending"
                        ? "bg-[#0055FF] text-white shadow-[0_3px_10px_-2px_rgba(0,85,255,0.35)]"
                        : "border border-[#DBE4FF] bg-[#F4F7FF] text-[#0055FF] hover:bg-[#EBF1FF]"
                    }`}
                  >
                    <span>{t("Needs Reply", "Needs Reply")}</span>
                    {pendingReplyCount > 0 && (
                      <span
                        className={`rounded-full px-1.5 text-[10px] font-extrabold tabular-nums ${
                          replyFilter === "pending"
                            ? "bg-white/25 text-white"
                            : "bg-[#DBE4FF] text-[#0055FF]"
                        }`}
                      >
                        {pendingReplyCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setReplyFilter("replied")}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-bold transition-all cursor-pointer ${
                      replyFilter === "replied"
                        ? "bg-[#0055FF] text-white shadow-[0_3px_10px_-2px_rgba(0,85,255,0.35)]"
                        : "bg-[#F6F7F9] text-zinc-700 hover:bg-zinc-200/70"
                    }`}
                  >
                    {t("Replied", "Replied")} ({reviews.length - pendingReplyCount})
                  </button>

                  <span className="text-zinc-200 px-0.5">|</span>

                  <button
                    type="button"
                    onClick={() => setSelectedRating("all")}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                      selectedRating === "all"
                        ? "bg-zinc-900 text-white"
                        : "bg-[#F6F7F9] text-zinc-600 hover:bg-zinc-200/70"
                    }`}
                  >
                    {t("All ★", "All ★")}
                  </button>

                  {[5, 4, 3, 2, 1].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() =>
                        setSelectedRating((prev) => (prev === st ? "all" : st))
                      }
                      className={`shrink-0 inline-flex items-center gap-0.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer tabular-nums ${
                        selectedRating === st
                          ? "bg-[#0055FF] text-white"
                          : "border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                      }`}
                    >
                      <span>{st}★</span>
                    </button>
                  ))}
                </div>

                <div className="relative w-full">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    placeholder={t(
                      "Search customer name, service or order #...",
                      "Search customer name, service or order #...",
                    )}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-9.5 w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] pl-9 pr-3 text-xs font-medium text-zinc-950 placeholder:text-zinc-400 focus:border-[#0055FF] focus:bg-white focus:outline-none"
                  />
                </div>
              </section>

              {/* 4. Reviews Feed */}
              {loading ? (
                <div className="rounded-[20px] border border-zinc-200/90 bg-white py-14 text-center">
                  <div className="mx-auto size-6 animate-spin rounded-full border-2 border-[#0055FF] border-t-transparent" />
                  <p className="mt-3 text-xs font-bold text-zinc-500">
                    {t("Loading customer reviews...", "Loading customer reviews...")}
                  </p>
                </div>
              ) : filteredReviews.length === 0 ? (
                <div className="rounded-[20px] border border-zinc-200/90 bg-white p-10 text-center space-y-2">
                  <MessageSquare className="mx-auto size-9 text-zinc-300" />
                  <h3 className="text-sm font-extrabold text-zinc-950">
                    {reviews.length === 0
                      ? t("No Customer Reviews Yet", "No Customer Reviews Yet")
                      : t("No matching reviews found", "No matching reviews found")}
                  </h3>
                  <p className="mx-auto max-w-sm text-xs font-medium text-zinc-500">
                    {reviews.length === 0
                      ? t(
                          "Ratings, tags, and feedback posted by verified customers for completed orders will appear here automatically.",
                          "Ratings, tags, and feedback posted by verified customers for completed orders will appear here automatically.",
                        )
                      : t(
                          "Try adjusting your rating or reply filter to see other reviews.",
                          "Try adjusting your rating or reply filter to see other reviews.",
                        )}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredReviews.map((review) => {
                    const isReplying = activeReplyId === review.id;
                    const hasReplied = Boolean(review.reply && review.reply.trim().length > 0);

                    return (
                      <article
                        key={review.id}
                        className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 transition-colors hover:border-zinc-300"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#DBE4FF] bg-[#F4F7FF] text-sm font-extrabold text-[#0055FF]">
                              {review.customerName ? review.customerName.charAt(0).toUpperCase() : "C"}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <h3 className="text-[13.5px] font-extrabold text-zinc-950 truncate">
                                  {review.customerName}
                                </h3>
                                <span className="rounded-full border border-zinc-200 bg-[#F6F7F9] px-2 py-0.2 text-[10px] font-bold text-zinc-600">
                                  {t("Verified", "Verified")}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-zinc-500">
                                <span className="flex items-center gap-0.5">
                                  {[1, 2, 3, 4, 5].map((s) => (
                                    <Star
                                      key={s}
                                      className={`size-3 ${
                                        s <= review.rating
                                          ? "fill-amber-400 text-amber-500"
                                          : "fill-zinc-100 text-zinc-300"
                                      }`}
                                    />
                                  ))}
                                </span>
                                <span className="text-zinc-300">·</span>
                                <span className="tabular-nums">{formatReviewDate(review.date, language)}</span>
                              </div>
                            </div>
                          </div>

                          {review.orderCode && (
                            <Link
                              to={partnerRoutes.orderDetails}
                              params={{ orderId: review.orderId || review.orderCode }}
                              className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-[#F6F7F9] px-2.5 py-1 text-[11px] font-bold text-zinc-900 hover:bg-zinc-100 transition-colors shrink-0 tabular-nums"
                              title={t("View Order Details", "View Order Details")}
                            >
                              <Package className="size-3 text-zinc-500" />
                              <span>#{review.orderCode}</span>
                            </Link>
                          )}
                        </div>

                        {review.serviceName && (
                          <p className="mt-2 text-[11px] font-bold text-zinc-500">
                            {review.serviceName}
                          </p>
                        )}

                        <p className="mt-2 text-[12.5px] font-medium text-zinc-800 leading-relaxed">
                          "{review.comment}"
                        </p>

                        {review.tags && review.tags.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            {review.tags.map((tag) => (
                              <span
                                key={tag}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#DBE4FF] bg-[#F4F7FF] px-2 py-0.5 text-[10.5px] font-bold text-[#0055FF]"
                              >
                                <ThumbsUp className="size-2.5" />
                                <span>{tag}</span>
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Existing Store Reply */}
                        {hasReplied && !isReplying && (
                          <div className="mt-3.5 rounded-[14px] border border-zinc-200 bg-[#F6F7F9] p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-extrabold text-zinc-950">
                                <Store className="size-3.5 text-[#0055FF]" />
                                <span>{t("Your Store Reply", "Your Store Reply")}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleStartReply(review)}
                                className="text-[11px] font-bold text-[#0055FF] hover:underline cursor-pointer"
                              >
                                {t("Edit", "Edit")}
                              </button>
                            </div>
                            <p className="mt-1.5 text-[12px] font-medium text-zinc-700 leading-relaxed">
                              {review.reply}
                            </p>
                            {review.repliedAt && (
                              <p className="mt-1 text-[10px] font-medium text-zinc-400 tabular-nums">
                                {t("Replied", "Replied")} {formatReviewDate(review.repliedAt, language)}
                              </p>
                            )}
                          </div>
                        )}

                        {/* Pending Reply Row */}
                        {!hasReplied && !isReplying && (
                          <div className="mt-3.5 pt-3 border-t border-zinc-100 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-amber-700">
                              {t("Awaiting store reply", "Awaiting store reply")}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleStartReply(review)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-3.5 py-1.5 text-[11.5px] font-extrabold text-white active:scale-95 transition-all cursor-pointer"
                            >
                              <MessageSquare className="size-3.5" />
                              <span>{t("Reply", "Reply")}</span>
                            </button>
                          </div>
                        )}

                        {/* Smart Reply Composer */}
                        {isReplying && (
                          <div className="mt-3.5 rounded-[15px] border border-[#DBE4FF] bg-[#F4F7FF] p-3.5 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12px] font-extrabold text-[#0055FF] flex items-center gap-1.5">
                                <Store className="size-3.5" />
                                <span>
                                  {t("Reply to", "Reply to")} {review.customerName}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={handleCancelReply}
                                aria-label="Cancel reply"
                                className="text-zinc-500 hover:text-zinc-900 cursor-pointer"
                              >
                                <X className="size-4" />
                              </button>
                            </div>

                            <div className="flex flex-wrap gap-1.5">
                              {SMART_REPLY_TEMPLATES.map((tmpl, idx) => {
                                const localizedTmpl = t(tmpl, tmpl);
                                return (
                                  <button
                                    key={idx}
                                    type="button"
                                    onClick={() => setReplyText(localizedTmpl)}
                                    className="rounded-lg border border-[#DBE4FF] bg-white px-2.5 py-1 text-left text-[10.5px] font-semibold text-zinc-700 hover:border-[#0055FF] hover:text-[#0055FF] transition-colors cursor-pointer"
                                  >
                                    "{localizedTmpl.slice(0, 44)}..."
                                  </button>
                                );
                              })}
                            </div>

                            <textarea
                              rows={3}
                              value={replyText}
                              onChange={(e) => setReplyText(e.target.value)}
                              placeholder={t(
                                "Write a polite response to this customer...",
                                "Write a polite response to this customer...",
                              )}
                              className="w-full rounded-xl border border-[#DBE4FF] bg-white p-3 text-xs font-medium text-zinc-950 placeholder:text-zinc-400 focus:border-[#0055FF] focus:outline-none"
                            />

                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[10px] font-medium text-zinc-500">
                                {t("Visible publicly on your customer store page", "Visible publicly on your customer store page")}
                              </p>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={handleCancelReply}
                                  className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-[11.5px] font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                                >
                                  {t("Cancel", "Cancel")}
                                </button>
                                <button
                                  type="button"
                                  disabled={submittingReply || !replyText.trim()}
                                  onClick={() => handleSubmitReply(review.id)}
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-3.5 py-1.5 text-[11.5px] font-extrabold text-white disabled:opacity-50 active:scale-95 transition-all cursor-pointer"
                                >
                                  {submittingReply ? (
                                    <span className="size-3 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                  ) : (
                                    <Send className="size-3.5" />
                                  )}
                                  <span>{t("Post Reply", "Post Reply")}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </PullToRefresh>
        </div>
      </div>

      <Toaster />
    </PartnerLayout>
  );
}
