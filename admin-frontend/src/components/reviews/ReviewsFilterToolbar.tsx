import { Building2, MapPin, Search, Star, Truck, Users, X } from "lucide-react";

import { ScopedFilterBar } from "../layout/PagePrimitives";
import { DateRangeControl } from "../ui/DateRangeControl";
import type { ReviewsFilters, ReviewsTimeframe } from "../../api/reviews";

const TIMEFRAME_PILLS: Array<{ value: ReviewsTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

export function ReviewsFilterToolbar({
  filters,
  cities,
  partners,
  riders,
  onChange,
  onReset,
}: {
  filters: ReviewsFilters;
  cities: string[];
  partners: Array<{ id: string; name: string }>;
  riders: Array<{ id: string; name: string }>;
  onChange: (next: ReviewsFilters) => void;
  onReset: () => void;
}) {
  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
  const hasActiveFilter =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.role !== "all" ||
    filters.city !== "all" ||
    filters.partnerId !== "all" ||
    filters.riderId !== "all" ||
    filters.ratingFilter !== "all" ||
    Boolean(filters.q.trim());

  return (
    <ScopedFilterBar singleLine showReset={hasActiveFilter} onReset={onReset}>
      {/* Timeframe Switcher */}
      <div className="flex items-center rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5 shrink-0">
        {TIMEFRAME_PILLS.map((pill) => {
          const active = !hasCustomDates && filters.timeframe === pill.value;
          return (
            <button
              key={pill.value}
              type="button"
              onClick={() =>
                onChange({
                  ...filters,
                  timeframe: pill.value,
                  dateFrom: "",
                  dateTo: "",
                })
              }
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? "bg-white text-[#171717] shadow-2xs"
                  : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              {pill.label}
            </button>
          );
        })}
      </div>

      <DateRangeControl
        dateFrom={filters.dateFrom || ""}
        dateTo={filters.dateTo || ""}
        onApply={(from, to) => onChange({ ...filters, dateFrom: from, dateTo: to })}
        onClear={() => onChange({ ...filters, dateFrom: "", dateTo: "" })}
      />

      {/* Search */}
      <div className="relative flex-1 min-w-[170px] max-w-xs shrink-0">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
        <input
          value={filters.q}
          onChange={(e) => onChange({ ...filters, q: e.target.value })}
          placeholder="Search order, store, captain, tag..."
          className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-7 text-xs font-medium text-[#171717] placeholder:text-[#717680] focus:border-[#286cf0] focus:outline-none"
        />
        {filters.q ? (
          <button
            type="button"
            onClick={() => onChange({ ...filters, q: "" })}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-[#717680] hover:text-[#171717] cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>

      {/* Filters Right Group */}
      <div className="flex items-center gap-1.5 ml-auto shrink-0">
        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <Users className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.role}
            onChange={(e) =>
              onChange({ ...filters, role: e.target.value as ReviewsFilters["role"] })
            }
            aria-label="Rating Role"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            <option value="all">All Parties</option>
            <option value="partner">Partner Stores</option>
            <option value="rider">Delivery Captains</option>
            <option value="customer">Customer Courtesy</option>
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <Building2 className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.partnerId}
            onChange={(e) => onChange({ ...filters, partnerId: e.target.value })}
            aria-label="Filter Partner"
            className="bg-transparent text-xs font-medium text-[#171717] max-w-[140px] focus:outline-none cursor-pointer"
          >
            <option value="all">All Partners</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <Truck className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.riderId}
            onChange={(e) => onChange({ ...filters, riderId: e.target.value })}
            aria-label="Filter Captain"
            className="bg-transparent text-xs font-medium text-[#171717] max-w-[140px] focus:outline-none cursor-pointer"
          >
            <option value="all">All Captains</option>
            {riders.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <Star className="size-3.5 text-amber-500 shrink-0" />
          <select
            value={filters.ratingFilter}
            onChange={(e) =>
              onChange({
                ...filters,
                ratingFilter: e.target.value as ReviewsFilters["ratingFilter"],
              })
            }
            aria-label="Star Filter"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            <option value="all">All Stars</option>
            <option value="5">5★ Perfect</option>
            <option value="4">4★ Good</option>
            <option value="3_or_less">&le;3★ Low / Flagged</option>
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <MapPin className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.city}
            onChange={(e) => onChange({ ...filters, city: e.target.value })}
            aria-label="City"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            <option value="all">All Cities</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>
    </ScopedFilterBar>
  );
}

