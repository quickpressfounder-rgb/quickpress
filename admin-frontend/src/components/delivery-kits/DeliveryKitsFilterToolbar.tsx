import { CreditCard, MapPin, Package, Search, Truck, X } from "lucide-react";

import { ScopedFilterBar } from "../layout/PagePrimitives";
import { DateRangeControl } from "../ui/DateRangeControl";
import type {
  DeliveryKitsFilters,
  DeliveryKitsTimeframe,
} from "../../api/delivery-kits";

const TIMEFRAME_PILLS: Array<{ value: DeliveryKitsTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

export function DeliveryKitsFilterToolbar({
  filters,
  cities,
  kitPackages,
  onChange,
  onReset,
}: {
  filters: DeliveryKitsFilters;
  cities: string[];
  kitPackages: Array<{ id: string; name: string }>;
  onChange: (next: DeliveryKitsFilters) => void;
  onReset: () => void;
}) {
  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
  const hasActiveFilter =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.city !== "all" ||
    filters.paymentType !== "all" ||
    filters.fulfillmentStatus !== "all" ||
    filters.kitId !== "all" ||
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
          placeholder="Search rider, phone, address, tracking..."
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

      {/* Single-line Attribute Dropdowns */}
      <div className="flex items-center gap-1.5 ml-auto shrink-0">
        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <CreditCard className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.paymentType}
            onChange={(e) => onChange({ ...filters, paymentType: e.target.value })}
            aria-label="Payment Plan"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            <option value="all">All Plans (EMI &amp; Full)</option>
            <option value="PART_PAYMENT">EMI / Part Payment</option>
            <option value="FULL_PAYMENT">Full Payment</option>
            <option value="BALANCE_DUE">Balance Due Only</option>
          </select>
        </div>

        <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
          <Truck className="size-3.5 text-[#717680] shrink-0" />
          <select
            value={filters.fulfillmentStatus}
            onChange={(e) => onChange({ ...filters, fulfillmentStatus: e.target.value })}
            aria-label="Kit Status"
            className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
          >
            <option value="all">All Statuses</option>
            <option value="PENDING_DISPATCH">Pending Dispatch</option>
            <option value="PACKED">Packed / Ready</option>
            <option value="DISPATCHED">Dispatched</option>
            <option value="DELIVERED">Delivered</option>
            <option value="CANCELLED">Cancelled</option>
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

        {kitPackages.length > 0 ? (
          <div className="flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2">
            <Package className="size-3.5 text-[#717680] shrink-0" />
            <select
              value={filters.kitId}
              onChange={(e) => onChange({ ...filters, kitId: e.target.value })}
              aria-label="Kit Tier"
              className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
            >
              <option value="all">All Kit Tiers</option>
              {kitPackages.map((kp) => (
                <option key={kp.id} value={kp.id}>
                  {kp.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
    </ScopedFilterBar>
  );
}

