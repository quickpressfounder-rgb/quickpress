import { MapPin, Search, ShieldCheck, Users, X } from "lucide-react";

import { ScopedFilterBar } from "../layout/PagePrimitives";
import { DateRangeControl } from "../ui/DateRangeControl";
import type { CustomersFilters, CustomersTimeframe } from "../../api/customers";

const TIMEFRAME_PILLS: Array<{ value: CustomersTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

export function CustomersFilterToolbar({
  filters,
  cities,
  onChange,
  onReset,
}: {
  filters: CustomersFilters;
  cities: string[];
  onChange: (next: CustomersFilters) => void;
  onReset: () => void;
}) {
  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
  const hasActiveFilter =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.segment !== "all" ||
    filters.status !== "all" ||
    filters.city !== "all" ||
    filters.sortBy !== "newest" ||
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
      <div className="relative flex-1 min-w-[180px] max-w-xs shrink-0">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
        <input
          value={filters.q}
          onChange={(e) => onChange({ ...filters, q: e.target.value })}
          placeholder="Search name, phone, email, ID..."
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

      {/* Right Cohort Filters */}
      <div className="flex items-center gap-1.5 ml-auto shrink-0">
        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <Users className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.segment}
            onChange={(e) => onChange({ ...filters, segment: e.target.value })}
            aria-label="Customer Segment"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            <option value="all">All Segments</option>
            <option value="vip">VIP & Quick+ Members</option>
            <option value="repeat">Repeat Buyers (2+)</option>
            <option value="today">Today Signups</option>
            <option value="high_spend">High Spend (₹1,000+)</option>
            <option value="dormant">Dormant (30d+ Inactive)</option>
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <ShieldCheck className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.status}
            onChange={(e) => onChange({ ...filters, status: e.target.value })}
            aria-label="Account Status"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Suspended">Suspended</option>
            <option value="Blocked">Blocked</option>
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <MapPin className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.city}
            onChange={(e) => onChange({ ...filters, city: e.target.value })}
            aria-label="Filter City"
            className="bg-transparent text-xs font-medium text-[#171717] max-w-[130px] focus:outline-none cursor-pointer"
          >
            <option value="all">All Cities</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <select
          value={filters.sortBy}
          onChange={(e) =>
            onChange({
              ...filters,
              sortBy: e.target.value as CustomersFilters["sortBy"],
            })
          }
          aria-label="Sort Customers"
          className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] focus:border-[#286cf0] focus:outline-none cursor-pointer"
        >
          <option value="newest">Sort: Newest Joined</option>
          <option value="active">Sort: Recently Active</option>
          <option value="spend">Sort: Highest Spend</option>
          <option value="orders">Sort: Most Orders</option>
          <option value="name">Sort: Name (A-Z)</option>
        </select>
      </div>
    </ScopedFilterBar>
  );
}

