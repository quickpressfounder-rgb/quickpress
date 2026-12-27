import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Award,
  Building2,
  Download,
  ExternalLink,
  Layers,
  RefreshCw,
  Star,
  Truck,
  User,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import {
  PageHeaderBar,
  PanelCard,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { ReviewsFilterToolbar } from "../components/reviews/ReviewsFilterToolbar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import {
  DEFAULT_REVIEWS_FILTERS,
  fetchOrder360Reviews,
  fetchReviewsCommand,
  type ReviewsFilters,
} from "../api/reviews";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/reviews")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "360° Mutual Reviews & Rating Audit",
      "Filterable Partner Store and Delivery Captain ratings alongside order 360° mutual reviews."
    ),
  component: AdminReviewsScreen,
});

function RatingStars({ rating = 0 }: { rating?: number }) {
  return (
    <div className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((s) => (
        <Star
          key={s}
          className={`size-3.5 ${
            s <= rating ? "fill-amber-400 text-amber-400" : "text-[#e5e5e5]"
          }`}
        />
      ))}
      <span className="ml-1 text-xs font-semibold tabular-nums text-[#171717]">
        {rating}.0
      </span>
    </div>
  );
}

export function AdminReviewsScreen() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<ReviewsFilters>(DEFAULT_REVIEWS_FILTERS);
  const [debouncedQ, setDebouncedQ] = useState("");
  const [activeTab, setActiveTab] = useState<"partners" | "riders" | "stream">(
    "partners"
  );
  const [inspectOrderId, setInspectOrderId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q), 200);
    return () => clearTimeout(t);
  }, [filters.q]);

  const effectiveFilters = useMemo(
    () => ({ ...filters, q: debouncedQ }),
    [filters, debouncedQ]
  );

  const commandQuery = useQuery({
    queryKey: ["admin", "reviews", "command", effectiveFilters],
    queryFn: () => fetchReviewsCommand(effectiveFilters),
    placeholderData: keepPreviousData,
    staleTime: 15000,
  });

  const { data: reviews360, isLoading: isLoading360 } = useQuery({
    queryKey: ["admin", "reviews-360", inspectOrderId],
    queryFn: () => (inspectOrderId ? fetchOrder360Reviews(inspectOrderId) : null),
    enabled: Boolean(inspectOrderId),
  });

  const data = commandQuery.data;
  const sm = data?.summary;
  const partnerRatings = data?.partnerRatings || [];
  const riderRatings = data?.riderRatings || [];
  const reviews = data?.reviews || [];
  const facets = data?.facets || { cities: [], partners: [], riders: [] };

  const handleExportCsv = () => {
    if (activeTab === "partners") {
      if (partnerRatings.length === 0) return;
      exportCsvData("partner_ratings_directory", partnerRatings);
    } else if (activeTab === "riders") {
      if (riderRatings.length === 0) return;
      exportCsvData("rider_ratings_directory", riderRatings);
    } else {
      if (reviews.length === 0) return;
      exportCsvData("mutual_reviews_audit", reviews);
    }
  };

  return (
    <AdminShell title="360° Mutual Reviews & Rating Audit">
      <div className="space-y-5">
        <PageHeaderBar
          title="360° Mutual Reviews & Ratings"
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <Download className="size-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void commandQuery.refetch();
                  toast.success("Ratings synced");
                }}
                disabled={commandQuery.isFetching}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw
                  className={`size-3.5 ${commandQuery.isFetching ? "animate-spin" : ""}`}
                />
                <span>Refresh</span>
              </button>
            </div>
          }
        />

        <ReviewsFilterToolbar
          filters={filters}
          cities={facets.cities}
          partners={facets.partners}
          riders={facets.riders}
          onChange={setFilters}
          onReset={() => setFilters(DEFAULT_REVIEWS_FILTERS)}
        />

        {/* 4 Summary Tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <TappableKpiTile
            label="Partner Store Avg Rating"
            value={`${(sm?.avgStoreRating ?? 0).toFixed(1)} ★`}
            subtext={`${sm?.partnerRatingsCount ?? 0} partner ratings`}
            icon={<Building2 className="size-4" />}
            active={activeTab === "partners"}
            onClick={() => setActiveTab("partners")}
          />
          <TappableKpiTile
            label="Captain Fleet Avg Rating"
            value={`${(sm?.avgRiderRating ?? 0).toFixed(1)} ★`}
            subtext={`${sm?.riderRatingsCount ?? 0} captain ratings · ₹${(sm?.tipsTotalAmount ?? 0).toLocaleString("en-IN")} tips`}
            icon={<Truck className="size-4" />}
            active={activeTab === "riders"}
            onClick={() => setActiveTab("riders")}
          />
          <TappableKpiTile
            label="Total 360° Reviews"
            value={<AnimatedCounter value={sm?.totalReviews ?? 0} format="number" />}
            subtext={`Customer avg ${(sm?.avgCustomerRating ?? 0).toFixed(1)}★ (${sm?.customerRatingsCount ?? 0})`}
            icon={<Star className="size-4" />}
            active={activeTab === "stream" && filters.ratingFilter !== "3_or_less"}
            onClick={() => setActiveTab("stream")}
          />
          <TappableKpiTile
            label="Low Ratings (≤3★ Flagged)"
            value={<AnimatedCounter value={sm?.flaggedLowCount ?? 0} format="number" />}
            subtext="Needs quality follow-up"
            icon={<AlertTriangle className="size-4" />}
            tone={(sm?.flaggedLowCount ?? 0) > 0 ? "danger" : "default"}
            active={filters.ratingFilter === "3_or_less"}
            onClick={() => {
              setFilters((prev) => ({
                ...prev,
                ratingFilter: prev.ratingFilter === "3_or_less" ? "all" : "3_or_less",
              }));
              setActiveTab("stream");
            }}
          />
        </div>

        {/* Clean Tab Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {[
            {
              id: "partners" as const,
              label: "Partner Ratings",
              count: partnerRatings.length,
              icon: Building2,
            },
            {
              id: "riders" as const,
              label: "Rider Ratings",
              count: riderRatings.length,
              icon: Truck,
            },
            {
              id: "stream" as const,
              label: "All Mutual Reviews",
              count: reviews.length,
              icon: Layers,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`shrink-0 inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[#171717] text-white"
                    : "bg-white border border-[#e5e5e5] text-[#171717] hover:bg-[#fafafa]"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                    active ? "bg-white/20 text-white" : "bg-[#f5f5f5] text-[#717680]"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Partner Ratings Directory */}
        {activeTab === "partners" ? (
          <PanelCard title={`Partner Store Ratings (${partnerRatings.length})`}>
            {commandQuery.isLoading ? (
              <div className="h-44 rounded-lg bg-[#f5f5f5] animate-pulse" />
            ) : partnerRatings.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#717680]">
                No partner ratings match the selected filters.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Partner Store</th>
                      <th>City</th>
                      <th>Rating &amp; Tier</th>
                      <th className="text-right">Reviews</th>
                      <th className="text-right">5★ / Low (≤3★)</th>
                      <th>Top Feedback Tags</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {partnerRatings.map((p) => (
                      <tr
                        key={p.partnerId}
                        onClick={() =>
                          setFilters((prev) => ({
                            ...prev,
                            partnerId: prev.partnerId === p.partnerId ? "all" : p.partnerId,
                          }))
                        }
                        className="cursor-pointer"
                      >
                        <td>
                          <p className="font-semibold text-[#171717]">{p.name}</p>
                          <p className="font-mono text-[11px] text-[#717680]">{p.partnerId}</p>
                        </td>
                        <td>{p.city || "—"}</td>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900 tabular-nums">
                              <Star className="size-3 fill-amber-400 text-amber-400" />
                              {p.reviewsCount > 0 ? p.avgRating.toFixed(1) : "New"}
                            </span>
                            <span className="text-[11px] text-[#717680]">{p.tier}</span>
                          </div>
                        </td>
                        <td className="text-right font-semibold tabular-nums">
                          {p.reviewsCount}
                        </td>
                        <td className="text-right tabular-nums">
                          <span className="font-semibold text-[#00a85b]">{p.fiveStarCount}</span>
                          <span className="mx-1 text-[#717680]">/</span>
                          <span
                            className={`font-semibold ${
                              p.lowStarCount > 0 ? "text-[#eb4137]" : "text-[#717680]"
                            }`}
                          >
                            {p.lowStarCount}
                          </span>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {(p.topTags || []).slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-[#fafafa] border border-[#e5e5e5] px-2 py-0.5 text-[11px] text-[#171717]"
                              >
                                {tag}
                              </span>
                            ))}
                            {(p.topTags || []).length === 0 ? (
                              <span className="text-xs text-[#717680]">—</span>
                            ) : null}
                          </div>
                        </td>
                        <td
                          className="text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setFilters((prev) => ({ ...prev, partnerId: p.partnerId }));
                                setActiveTab("stream");
                              }}
                              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                            >
                              Reviews ({p.reviewsCount})
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void navigate({
                                  to: "/partners/$partnerId" as any,
                                  params: { partnerId: p.partnerId } as any,
                                })
                              }
                              className="inline-flex items-center gap-1 h-8 rounded-lg bg-[#286cf0] px-2.5 text-xs font-medium text-white hover:bg-[#1e5bd8] cursor-pointer"
                            >
                              <span>Store 360°</span>
                              <ExternalLink className="size-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>
        ) : null}

        {/* TAB 2: Rider Ratings Directory */}
        {activeTab === "riders" ? (
          <PanelCard title={`Delivery Captain & Rider Ratings (${riderRatings.length})`}>
            {commandQuery.isLoading ? (
              <div className="h-44 rounded-lg bg-[#f5f5f5] animate-pulse" />
            ) : riderRatings.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#717680]">
                No captain ratings match the selected filters.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Rider / Captain</th>
                      <th>City</th>
                      <th>Rating &amp; Quality Tier</th>
                      <th className="text-right">Reviews</th>
                      <th className="text-right">5★ / Low (≤3★)</th>
                      <th className="text-right">Tips Earned</th>
                      <th>Top Tags</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {riderRatings.map((r) => (
                      <tr
                        key={r.riderId}
                        onClick={() =>
                          setFilters((prev) => ({
                            ...prev,
                            riderId: prev.riderId === r.riderId ? "all" : r.riderId,
                          }))
                        }
                        className="cursor-pointer"
                      >
                        <td>
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-[#171717]">{r.name}</p>
                            {r.isOwnFleet ? (
                              <span className="rounded bg-[#fafafa] border border-[#e5e5e5] px-1.5 py-0.5 text-[10px] font-semibold text-[#717680]">
                                Own Fleet
                              </span>
                            ) : null}
                          </div>
                          <p className="font-mono text-[11px] text-[#717680]">{r.riderId}</p>
                        </td>
                        <td>{r.city || "—"}</td>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900 tabular-nums">
                              <Star className="size-3 fill-amber-400 text-amber-400" />
                              {r.reviewsCount > 0 ? r.avgRating.toFixed(1) : "New"}
                            </span>
                            <span className="text-[11px] text-[#717680]">
                              {r.tier}
                              {r.perTripBonus > 0 ? ` (+₹${r.perTripBonus}/trip)` : ""}
                            </span>
                          </div>
                        </td>
                        <td className="text-right font-semibold tabular-nums">
                          {r.reviewsCount}
                        </td>
                        <td className="text-right tabular-nums">
                          <span className="font-semibold text-[#00a85b]">{r.fiveStarCount}</span>
                          <span className="mx-1 text-[#717680]">/</span>
                          <span
                            className={`font-semibold ${
                              r.lowStarCount > 0 ? "text-[#eb4137]" : "text-[#717680]"
                            }`}
                          >
                            {r.lowStarCount}
                          </span>
                        </td>
                        <td className="text-right font-semibold text-[#00a85b] tabular-nums">
                          ₹{r.tipsEarned.toLocaleString("en-IN")}
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {(r.topTags || []).slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-[#fafafa] border border-[#e5e5e5] px-2 py-0.5 text-[11px] text-[#171717]"
                              >
                                {tag}
                              </span>
                            ))}
                            {(r.topTags || []).length === 0 ? (
                              <span className="text-xs text-[#717680]">—</span>
                            ) : null}
                          </div>
                        </td>
                        <td
                          className="text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setFilters((prev) => ({ ...prev, riderId: r.riderId }));
                                setActiveTab("stream");
                              }}
                              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                            >
                              Reviews ({r.reviewsCount})
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void navigate({
                                  to: "/riders/$riderId" as any,
                                  params: { riderId: r.riderId } as any,
                                })
                              }
                              className="inline-flex items-center gap-1 h-8 rounded-lg bg-[#286cf0] px-2.5 text-xs font-medium text-white hover:bg-[#1e5bd8] cursor-pointer"
                            >
                              <span>Rider 360°</span>
                              <ExternalLink className="size-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>
        ) : null}

        {/* TAB 3: Mutual Review Stream */}
        {activeTab === "stream" ? (
          <PanelCard title={`360° Mutual Reviews Log (${reviews.length})`}>
            {commandQuery.isLoading ? (
              <div className="h-44 rounded-lg bg-[#f5f5f5] animate-pulse" />
            ) : reviews.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#717680]">
                No mutual reviews match current filters.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
                <table className="table-default">
                  <thead>
                    <tr>
                      <th>Order &amp; Date</th>
                      <th>Submitted By</th>
                      <th>Store &amp; Captain Ratings</th>
                      <th>Comment &amp; Tags</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reviews.map((r) => (
                      <tr key={r.id}>
                        <td className="whitespace-nowrap">
                          <span className="font-mono font-semibold text-[#171717] block">
                            #{r.orderCode || r.orderId}
                          </span>
                          <span className="text-[11px] text-[#717680]">
                            {new Date(r.createdAt).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}{" "}
                            {r.city ? `· ${r.city}` : ""}
                          </span>
                        </td>
                        <td>
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-semibold text-[#171717] capitalize">
                            {r.sourceRole === "partner" ? (
                              <Building2 className="size-3 text-[#286cf0]" />
                            ) : r.sourceRole === "rider" ? (
                              <Truck className="size-3 text-amber-600" />
                            ) : (
                              <User className="size-3 text-[#00a85b]" />
                            )}
                            {r.sourceRole}
                          </span>
                          <p className="mt-1 font-medium text-[#171717]">
                            {r.sourceRole === "customer"
                              ? r.customerName || "Customer"
                              : r.sourceRole === "partner"
                              ? r.storeName || "Partner Store"
                              : r.riderName || "Delivery Captain"}
                          </p>
                        </td>
                        <td className="space-y-1.5">
                          {r.storeRating ? (
                            <div className="flex items-center gap-2 text-xs">
                              <span className="text-[#717680] w-16">Store:</span>
                              <RatingStars rating={r.storeRating} />
                              {r.storeName ? (
                                <span className="text-[11px] text-[#717680]">({r.storeName})</span>
                              ) : null}
                            </div>
                          ) : null}
                          {r.riderRating ? (
                            <div className="flex items-center gap-2 text-xs">
                              <span className="text-[#717680] w-16">Captain:</span>
                              <RatingStars rating={r.riderRating} />
                              {r.riderName ? (
                                <span className="text-[11px] text-[#717680]">({r.riderName})</span>
                              ) : null}
                            </div>
                          ) : null}
                          {r.customerRating ? (
                            <div className="flex items-center gap-2 text-xs">
                              <span className="text-[#717680] w-16">Customer:</span>
                              <RatingStars rating={r.customerRating} />
                            </div>
                          ) : null}
                        </td>
                        <td className="max-w-xs space-y-1">
                          {(r.storeFeedback || r.riderFeedback || r.customerFeedback) ? (
                            <p className="text-xs text-[#171717] line-clamp-2">
                              {r.storeFeedback || r.riderFeedback || r.customerFeedback}
                            </p>
                          ) : null}
                          <div className="flex flex-wrap gap-1">
                            {[
                              ...(r.storeTags || []),
                              ...(r.riderTags || []),
                              ...(r.customerTags || []),
                            ]
                              .slice(0, 4)
                              .map((tag, i) => (
                                <span
                                  key={i}
                                  className="rounded bg-[#fafafa] border border-[#e5e5e5] px-1.5 py-0.5 text-[10px] text-[#717680]"
                                >
                                  {tag}
                                </span>
                              ))}
                          </div>
                        </td>
                        <td className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setInspectOrderId(r.orderId)}
                              className="inline-flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                            >
                              <Layers className="size-3.5 text-[#286cf0]" />
                              <span>360° Loop</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void navigate({
                                  to: "/orders/$orderId" as any,
                                  params: { orderId: r.orderCode || r.orderId } as any,
                                })
                              }
                              className="inline-flex items-center gap-1 h-8 rounded-lg bg-[#286cf0] px-2.5 text-xs font-medium text-white hover:bg-[#1e5bd8] cursor-pointer"
                            >
                              <span>Order</span>
                              <ExternalLink className="size-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>
        ) : null}
      </div>

      {/* Order 360° Mutual Ratings Modal */}
      <Dialog open={Boolean(inspectOrderId)} onOpenChange={(open) => !open && setInspectOrderId(null)}>
        <DialogContent className="max-w-2xl rounded-xl border border-[#e5e5e5] bg-white p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
              <Award className="size-4 text-[#286cf0]" />
              Order #{inspectOrderId} — 360° Mutual Ratings
            </DialogTitle>
          </DialogHeader>

          {isLoading360 ? (
            <div className="py-10 text-center text-xs text-[#717680]">Loading mutual ratings...</div>
          ) : !reviews360 ? (
            <div className="py-8 text-center text-xs text-[#717680]">
              No mutual feedback records found for this order.
            </div>
          ) : (
            <div className="space-y-4 pt-2 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-1.5">
                  <span className="font-semibold text-[#171717] flex items-center gap-1.5">
                    <User className="size-3.5 text-[#286cf0]" /> Customer Gave
                  </span>
                  <p>To Store: <strong>{reviews360.mutualRatings?.customerGaveStore ?? "—"} ★</strong></p>
                  <p>To Captain: <strong>{reviews360.mutualRatings?.customerGaveRider ?? "—"} ★</strong></p>
                </div>
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-1.5">
                  <span className="font-semibold text-[#171717] flex items-center gap-1.5">
                    <Building2 className="size-3.5 text-[#00a85b]" /> Partner Gave
                  </span>
                  <p>To Captain: <strong>{reviews360.mutualRatings?.partnerGaveRider ?? "—"} ★</strong></p>
                  <p>To Customer: <strong>{reviews360.mutualRatings?.partnerGaveCustomer ?? "—"} ★</strong></p>
                </div>
                <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-1.5">
                  <span className="font-semibold text-[#171717] flex items-center gap-1.5">
                    <Truck className="size-3.5 text-amber-600" /> Captain Gave
                  </span>
                  <p>To Customer: <strong>{reviews360.mutualRatings?.riderGaveCustomer ?? "—"} ★</strong></p>
                  <p>To Store: <strong>{reviews360.mutualRatings?.riderGaveStore ?? "—"} ★</strong></p>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}
