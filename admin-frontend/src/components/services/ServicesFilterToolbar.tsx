import {
  Building2,
  Database,
  Filter,
  MapPin,
  RotateCcw,
  Search,
  Tag,
  X,
} from "lucide-react";

import { ScopedFilterBar } from "../layout/PagePrimitives";
import { DateRangeControl } from "../ui/DateRangeControl";
import type { ServicesFilters, ServicesTimeframe } from "../../api/services";

const TIMEFRAME_PILLS: Array<{ value: ServicesTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

export function ServicesFilterToolbar({
  filters,
  cities,
  pincodes,
  categories,
  partners,
  onChange,
  onReset,
}: {
  filters: ServicesFilters;
  cities: string[];
  pincodes: string[];
  categories: string[];
  partners: Array<{ id: string; name: string }>;
  onChange: (next: ServicesFilters) => void;
  onReset: () => void;
}) {
  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
  const hasActiveFilter =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.city !== "all" ||
    filters.pincode !== "all" ||
    filters.category !== "all" ||
    filters.partnerId !== "all" ||
    filters.source !== "all" ||
    filters.status !== "all" ||
    Boolean(filters.q.trim());

  return (
    <div className="space-y-2">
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

        {/* Portal Date Picker */}
        <DateRangeControl
          dateFrom={filters.dateFrom || ""}
          dateTo={filters.dateTo || ""}
          onApply={(from, to) => onChange({ ...filters, dateFrom: from, dateTo: to })}
          onClear={() => onChange({ ...filters, dateFrom: "", dateTo: "" })}
        />

        {/* Global Search */}
        <div className="relative flex-1 min-w-[200px] max-w-xs shrink-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
          <input
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
            placeholder="Search service, PIN, city, store..."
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

        {/* Scoped Selectors */}
        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
            <MapPin className="size-3.5 text-[#717680] shrink-0" />
            <select
              value={filters.city}
              onChange={(e) => onChange({ ...filters, city: e.target.value, pincode: "all" })}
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

          <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
            <Filter className="size-3.5 text-[#717680] shrink-0" />
            <select
              value={filters.pincode}
              onChange={(e) => onChange({ ...filters, pincode: e.target.value })}
              className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
            >
              <option value="all">All PINs</option>
              {pincodes.map((pin) => (
                <option key={pin} value={pin}>
                  PIN {pin}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
            <Tag className="size-3.5 text-[#717680] shrink-0" />
            <select
              value={filters.category}
              onChange={(e) => onChange({ ...filters, category: e.target.value })}
              className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
            >
              <option value="all">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
            <Building2 className="size-3.5 text-[#717680] shrink-0" />
            <select
              value={filters.partnerId}
              onChange={(e) => onChange({ ...filters, partnerId: e.target.value })}
              className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer max-w-[130px]"
            >
              <option value="all">All Stores</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
            <Database className="size-3.5 text-[#717680] shrink-0" />
            <select
              value={filters.source}
              onChange={(e) => onChange({ ...filters, source: e.target.value })}
              className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
            >
              <option value="all">All Sources</option>
              <option value="master">Master Catalog</option>
              <option value="store_custom">Store Custom</option>
              <option value="order_recorded">Order Recorded</option>
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
            <select
              value={filters.status}
              onChange={(e) => onChange({ ...filters, status: e.target.value })}
              className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Paused</option>
            </select>
          </div>

          {hasActiveFilter ? (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RotateCcw className="size-3" />
            </button>
          ) : null}
        </div>
      </ScopedFilterBar>
    </div>
  );
}

