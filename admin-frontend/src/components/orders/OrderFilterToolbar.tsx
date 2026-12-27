import { CreditCard, Layers, MapPin, RotateCcw, Search, Sparkles, X } from "lucide-react";

import { DateRangeControl } from "../ui/DateRangeControl";
import { ScopedFilterBar } from "../layout/PagePrimitives";
import type { OrdersFilters, OrdersTimeframe } from "../../api/orders";

const TIMEFRAME_PILLS: Array<{ value: OrdersTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

export function OrderFilterToolbar({
  filters,
  cities,
  onChange,
  onReset,
}: {
  filters: OrdersFilters;
  cities: string[];
  onChange: (next: OrdersFilters) => void;
  onReset: () => void;
}) {
  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
  const hasActiveFilter =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.city !== "all" ||
    filters.service !== "all" ||
    filters.fleetTrack !== "all" ||
    filters.paymentMode !== "all" ||
    Boolean(filters.q.trim());

  return (
    <ScopedFilterBar singleLine>
      <div className="flex items-center rounded-xl border border-input bg-background p-0.5 shrink-0">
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
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground hover:bg-accent"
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

      <div className="relative flex-1 min-w-[180px] max-w-xs shrink-0">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
        <input
          value={filters.q}
          onChange={(e) => onChange({ ...filters, q: e.target.value })}
          placeholder="Search #QP order, customer, phone, bag tag..."
          className="h-8 w-full rounded-xl border border-input bg-background pl-8 pr-7 text-xs font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none"
        />
        {filters.q && (
          <button
            type="button"
            onClick={() => onChange({ ...filters, q: "" })}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5 ml-auto shrink-0">
        <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
          <MapPin className="size-3.5 text-muted-foreground shrink-0" />
          <select
            value={filters.city}
            onChange={(e) => onChange({ ...filters, city: e.target.value })}
            className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
          >
            <option value="all">All Cities</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
          <Sparkles className="size-3.5 text-muted-foreground shrink-0" />
          <select
            value={filters.service}
            onChange={(e) => onChange({ ...filters, service: e.target.value })}
            className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
          >
            <option value="all">All Services</option>
            <option value="wash">Wash &amp; Iron</option>
            <option value="dry">Dry Cleaning</option>
            <option value="iron">Steam Press</option>
            <option value="shoe">Shoe Care</option>
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
          <Layers className="size-3.5 text-muted-foreground shrink-0" />
          <select
            value={filters.fleetTrack}
            onChange={(e) => onChange({ ...filters, fleetTrack: e.target.value })}
            className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
          >
            <option value="all">All Tracks</option>
            <option value="quickpress_fleet">QuickPress Fleet</option>
            <option value="own_fleet">Own Fleet Stores</option>
            <option value="two_way">2-Way Split Ride</option>
            <option value="independent">Independent Track</option>
            <option value="regional_chain">Regional Chain</option>
            <option value="franchise_collab">Franchise Collab</option>
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
          <CreditCard className="size-3.5 text-muted-foreground shrink-0" />
          <select
            value={filters.paymentMode}
            onChange={(e) => onChange({ ...filters, paymentMode: e.target.value })}
            className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
          >
            <option value="all">All Pay</option>
            <option value="online">Online / Paid</option>
            <option value="cod">COD All</option>
            <option value="cod_pending">COD Unpaid</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 h-8 rounded-xl border border-input bg-card px-2.5 text-xs font-bold text-foreground hover:bg-accent cursor-pointer shrink-0"
          >
            <RotateCcw className="size-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>
    </ScopedFilterBar>
  );
}

