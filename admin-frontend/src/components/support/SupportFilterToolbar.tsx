import { Filter, Layers, MapPin, Search, ShieldAlert, X } from "lucide-react";

import { ScopedFilterBar } from "../layout/PagePrimitives";
import { DateRangeControl } from "../ui/DateRangeControl";
import type { SupportFilters, SupportTimeframe } from "../../api/support";

const TIMEFRAME_PILLS: Array<{ value: SupportTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

export function SupportFilterToolbar({
  filters,
  categories,
  cities,
  onChange,
  onReset,
}: {
  filters: SupportFilters;
  categories: string[];
  cities: string[];
  onChange: (next: SupportFilters) => void;
  onReset: () => void;
}) {
  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
  const hasActiveFilter =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.status !== "all" ||
    filters.priority !== "all" ||
    filters.category !== "all" ||
    filters.city !== "all" ||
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
          placeholder="Search ticket #, name, phone, order..."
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

      {/* Right Dropdown Filters */}
      <div className="flex items-center gap-1.5 ml-auto shrink-0">
        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <Filter className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.status}
            onChange={(e) => onChange({ ...filters, status: e.target.value })}
            aria-label="Filter Status"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            <option value="all">All Status</option>
            <option value="pending">Pending Queue</option>
            <option value="Open">Open</option>
            <option value="In progress">In Progress</option>
            <option value="Awaiting customer">Awaiting Reply</option>
            <option value="Escalated">Escalated</option>
            <option value="solved">Solved / Closed</option>
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <ShieldAlert className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.priority}
            onChange={(e) => onChange({ ...filters, priority: e.target.value })}
            aria-label="Filter Priority"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            <option value="all">All Priority</option>
            <option value="Urgent">Urgent</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <Layers className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.category}
            onChange={(e) => onChange({ ...filters, category: e.target.value })}
            aria-label="Filter Category"
            className="bg-transparent text-xs font-medium text-[#171717] max-w-[140px] focus:outline-none cursor-pointer"
          >
            <option value="all">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {cities.length > 0 ? (
          <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
            <MapPin className="size-3.5 text-[#717680] shrink-0" />
            <select
              value={filters.city}
              onChange={(e) => onChange({ ...filters, city: e.target.value })}
              aria-label="Filter City"
              className="bg-transparent text-xs font-medium text-[#171717] max-w-[120px] focus:outline-none cursor-pointer"
            >
              <option value="all">All Cities</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
    </ScopedFilterBar>
  );
}

