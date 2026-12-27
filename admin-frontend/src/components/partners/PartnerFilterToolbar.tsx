import {
  Building2,
  CreditCard,
  Filter,
  MapPin,
  RotateCcw,
  Search,
  ShieldCheck,
  Truck,
  X,
} from "lucide-react";

import { ScopedFilterBar } from "../layout/PagePrimitives";
import { DateRangeControl } from "../ui/DateRangeControl";
import type { PartnersFilters, PartnersTimeframe } from "../../api/partners";

const TIMEFRAME_PILLS: Array<{ value: PartnersTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

export function PartnerFilterToolbar({
  filters,
  cities,
  pincodes,
  onChange,
  onReset,
}: {
  filters: PartnersFilters;
  cities: string[];
  pincodes: string[];
  onChange: (next: PartnersFilters) => void;
  onReset: () => void;
}) {
  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
  const hasActiveFilter =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.city !== "all" ||
    filters.pincode !== "all" ||
    filters.track !== "all" ||
    filters.gstType !== "all" ||
    filters.fleet !== "all" ||
    filters.status !== "all" ||
    filters.kycStatus !== "all" ||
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

        <div className="relative flex-1 min-w-[200px] max-w-xs shrink-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <input
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
            placeholder="Search store, owner, phone, GSTIN, PAN, PIN..."
            className="h-8 w-full rounded-xl border border-input bg-background pl-8 pr-7 text-xs font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {filters.q ? (
            <button
              type="button"
              onClick={() => onChange({ ...filters, q: "" })}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <MapPin className="size-3.5 text-muted-foreground shrink-0" />
            <select
              value={filters.city}
              onChange={(e) => onChange({ ...filters, city: e.target.value, pincode: "all" })}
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
            <MapPin className="size-3 text-primary shrink-0" />
            <select
              value={filters.pincode}
              onChange={(e) => onChange({ ...filters, pincode: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All PINs</option>
              {pincodes.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <Building2 className="size-3.5 text-muted-foreground shrink-0" />
            <select
              value={filters.track}
              onChange={(e) => onChange({ ...filters, track: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All Tracks</option>
              <option value="independent">Independent (25%)</option>
              <option value="regional_chain">Regional Chain (15-18%)</option>
              <option value="franchise_collab">Franchise Collab (12-15%)</option>
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <CreditCard className="size-3.5 text-muted-foreground shrink-0" />
            <select
              value={filters.gstType}
              onChange={(e) => onChange({ ...filters, gstType: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All GST Modes</option>
              <option value="regular">Registered GSTIN (18%)</option>
              <option value="unregistered">Unregistered (&lt;₹20L)</option>
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <Truck className="size-3.5 text-muted-foreground shrink-0" />
            <select
              value={filters.fleet}
              onChange={(e) => onChange({ ...filters, fleet: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All Fleets</option>
              <option value="quickpress_fleet">QuickPress Fleet</option>
              <option value="partner_own_fleet">Own Store Riders</option>
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <ShieldCheck className="size-3.5 text-muted-foreground shrink-0" />
            <select
              value={filters.kycStatus}
              onChange={(e) => onChange({ ...filters, kycStatus: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All KYC</option>
              <option value="verified">KYC Verified</option>
              <option value="pending">KYC Pending</option>
              <option value="resubmitted">Re-Submitted</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <Filter className="size-3.5 text-muted-foreground shrink-0" />
            <select
              value={filters.status}
              onChange={(e) => onChange({ ...filters, status: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All Status</option>
              <option value="live_online">Live Online</option>
              <option value="active">Active</option>
              <option value="pending_review">Pending Review</option>
              <option value="resubmitted">Re-Submitted</option>
              <option value="suspended">Suspended</option>
              <option value="blocked">Blocked</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {hasActiveFilter ? (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1 h-8 rounded-xl border border-input bg-card px-2.5 text-xs font-bold text-foreground hover:bg-accent cursor-pointer shrink-0"
            >
              <RotateCcw className="size-3.5" />
              <span>Reset</span>
            </button>
          ) : null}
        </div>
      </ScopedFilterBar>
    </div>
  );
}

