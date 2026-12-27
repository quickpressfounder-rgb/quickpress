import { CreditCard, Layers, MapPin, RotateCcw, Search, ShieldCheck, X } from "lucide-react";

import { DateRangeControl } from "../ui/DateRangeControl";
import { ScopedFilterBar } from "../layout/PagePrimitives";
import type { CrmFilters, CrmLocationData, CrmTimeframe } from "../../api/crm";

const TIMEFRAME_PILLS: Array<{ value: CrmTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

export function CrmFilterToolbar({
  filters,
  locations,
  onChange,
  onReset,
}: {
  filters: CrmFilters;
  locations?: CrmLocationData | undefined;
  onChange: (next: CrmFilters) => void;
  onReset: () => void;
}) {
  const availableStates = locations?.states || [];
  const availableCities = (locations?.cities || []).filter(
    (c) => filters.state === "all" || c.state.toLowerCase() === filters.state.toLowerCase()
  );
  const availablePincodes = (() => {
    if (filters.city === "all") {
      const s = new Set<string>();
      availableCities.forEach((c) => c.pincodes.forEach((p) => s.add(p)));
      return Array.from(s).sort();
    }
    return availableCities.find((c) => c.city.toLowerCase() === filters.city.toLowerCase())?.pincodes || [];
  })();

  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
  const hasFiltersApplied =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.state !== "all" ||
    filters.city !== "all" ||
    filters.pincode !== "all" ||
    filters.entityType !== "all" ||
    filters.status !== "all" ||
    filters.partnerTrack !== "all" ||
    filters.paymentMode !== "all" ||
    Boolean(filters.q.trim());

  return (
    <div className="space-y-2.5">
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
            placeholder="Search name, phone, UID, plate..."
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
              value={filters.state}
              onChange={(e) =>
                onChange({ ...filters, state: e.target.value, city: "all", pincode: "all" })
              }
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All States</option>
              {availableStates.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <select
              value={filters.city}
              onChange={(e) => onChange({ ...filters, city: e.target.value, pincode: "all" })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All Cities</option>
              {availableCities.map((c) => (
                <option key={c.city} value={c.city}>
                  {c.city}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <select
              value={filters.pincode}
              onChange={(e) => onChange({ ...filters, pincode: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All PINs</option>
              {availablePincodes.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <ShieldCheck className="size-3.5 text-muted-foreground shrink-0" />
            <select
              value={filters.status}
              onChange={(e) => onChange({ ...filters, status: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="pending_kyc">Pending KYC</option>
              <option value="suspended">Suspended</option>
              <option value="blocked">Blocked</option>
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <Layers className="size-3.5 text-muted-foreground shrink-0" />
            <select
              value={filters.partnerTrack}
              onChange={(e) => onChange({ ...filters, partnerTrack: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All Tracks</option>
              <option value="independent">Independent</option>
              <option value="regional_chain">Regional Chain</option>
              <option value="franchise_collab">Franchise Collab</option>
              <option value="own_fleet">Own Fleet</option>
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
              <option value="online">Online / UPI</option>
              <option value="cod">COD Cash</option>
              <option value="wallet">Wallet</option>
            </select>
          </div>

          {hasFiltersApplied && (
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
    </div>
  );
}

