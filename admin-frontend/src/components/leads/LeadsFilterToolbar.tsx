import { Filter, Layers, MapPin, PhoneCall, Search, X } from "lucide-react";

import { ScopedFilterBar } from "../layout/PagePrimitives";
import { DateRangeControl } from "../ui/DateRangeControl";
import type { LeadsFilters, LeadsTimeframe } from "../../api/leads";
import { LEAD_CATEGORY_META } from "../../lib/leads-kpis";

const TIMEFRAME_PILLS: Array<{ value: LeadsTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

export function LeadsFilterToolbar({
  filters,
  cities,
  onChange,
  onReset,
}: {
  filters: LeadsFilters;
  cities: string[];
  onChange: (next: LeadsFilters) => void;
  onReset: () => void;
}) {
  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
  const hasActiveFilter =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.category !== "all" ||
    filters.statusBucket !== "all" ||
    filters.city !== "all" ||
    filters.callbackOnly ||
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

      {/* Custom Portal Date Picker */}
      <DateRangeControl
        dateFrom={filters.dateFrom || ""}
        dateTo={filters.dateTo || ""}
        onApply={(from, to) => onChange({ ...filters, dateFrom: from, dateTo: to })}
        onClear={() => onChange({ ...filters, dateFrom: "", dateTo: "" })}
      />

      {/* Search */}
      <div className="relative flex-1 min-w-[180px] max-w-xs shrink-0">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
        <input
          value={filters.q}
          onChange={(e) => onChange({ ...filters, q: e.target.value })}
          placeholder="Search name, phone, email, ticket..."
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

      {/* Single-line Dropdowns */}
      <div className="flex items-center gap-1.5 ml-auto shrink-0">
        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <Layers className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.category}
            onChange={(e) => onChange({ ...filters, category: e.target.value })}
            aria-label="Category"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            {LEAD_CATEGORY_META.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <Filter className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.statusBucket}
            onChange={(e) => onChange({ ...filters, statusBucket: e.target.value })}
            aria-label="Pipeline Stage"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            <option value="all">All Stages</option>
            <option value="today">Today&apos;s Leads</option>
            <option value="pending">Pending Action</option>
            <option value="in_progress">In Follow-Up</option>
            <option value="success">Success / Converted</option>
            <option value="closed">Dismissed / Closed</option>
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

        <button
          type="button"
          onClick={() => onChange({ ...filters, callbackOnly: !filters.callbackOnly })}
          className={`inline-flex items-center gap-1 h-8 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
            filters.callbackOnly
              ? "border-[#286cf0] bg-[#eff4ff] text-[#286cf0]"
              : "border-[#d5d7da] bg-white text-[#717680] hover:text-[#171717]"
          }`}
        >
          <PhoneCall className="size-3.5" />
          <span>Callbacks</span>
        </button>
      </div>
    </ScopedFilterBar>
  );
}

