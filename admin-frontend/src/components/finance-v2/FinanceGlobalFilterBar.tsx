import { Calendar, Layers, MapPin, Navigation, Store, Truck, Wallet } from "lucide-react";

import type { FinanceV2Filters } from "@/api/finance-v2";
import { ScopedFilterBar } from "@/components/layout/PagePrimitives";

export const DEFAULT_FINANCE_FILTERS: FinanceV2Filters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  city: "all",
  area: "all",
  pincode: "all",
  partnerTrack: "all",
  paymentMode: "all",
  partnerId: "all",
  riderId: "all",
};

export const TIMEFRAME_OPTIONS: Array<{
  id: FinanceV2Filters["timeframe"];
  label: string;
}> = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "7D" },
  { id: "30d", label: "30D" },
  { id: "this_month", label: "Month" },
  { id: "all", label: "All" },
];

export interface FinanceGlobalFilterBarProps {
  filters: FinanceV2Filters;
  onChange: (next: FinanceV2Filters) => void;
  availableCities?: string[];
  availableAreas?: string[];
  availablePincodes?: string[];
  availablePartners?: Array<{ id: string; name: string }>;
  availableRiders?: Array<{ id: string; name: string }>;
}

const SELECT_CLS =
  "h-8 rounded-lg border border-[#d5d7da] bg-white pl-7 pr-6 text-xs font-medium text-[#171717] focus:border-[#286cf0] focus:outline-none whitespace-nowrap shrink-0 cursor-pointer";

export function FinanceGlobalFilterBar({
  filters,
  onChange,
  availableCities = [],
  availableAreas = [],
  availablePincodes = [],
  availablePartners = [],
  availableRiders = [],
}: FinanceGlobalFilterBarProps) {
  const isModified =
    filters.timeframe !== DEFAULT_FINANCE_FILTERS.timeframe ||
    Boolean(filters.dateFrom) ||
    Boolean(filters.dateTo) ||
    filters.city !== "all" ||
    (filters.area ?? "all") !== "all" ||
    (filters.pincode ?? "all") !== "all" ||
    filters.partnerTrack !== "all" ||
    filters.paymentMode !== "all" ||
    (filters.partnerId ?? "all") !== "all" ||
    (filters.riderId ?? "all") !== "all";

  const citiesList = Array.from(
    new Set(
      [
        ...availableCities,
        filters.city && filters.city !== "all" ? filters.city : "",
      ].filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  const areasList = Array.from(
    new Set(
      [
        ...availableAreas,
        filters.area && filters.area !== "all" ? filters.area : "",
      ].filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  const pincodesList = Array.from(
    new Set(
      [
        ...availablePincodes,
        filters.pincode && filters.pincode !== "all" ? filters.pincode : "",
      ].filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  return (
    <ScopedFilterBar
      singleLine
      showReset={isModified}
      onReset={() => onChange({ ...DEFAULT_FINANCE_FILTERS })}
    >
      {/* Period Preset Pills */}
      <div className="inline-flex items-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5 shrink-0">
        {TIMEFRAME_OPTIONS.map((item) => {
          const active =
            filters.timeframe === item.id && !filters.dateFrom && !filters.dateTo;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                onChange({
                  ...filters,
                  timeframe: item.id,
                  dateFrom: "",
                  dateTo: "",
                })
              }
              className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? "bg-white text-[#286cf0] shadow-xs border border-[#e5e5e5]"
                  : "text-[#717680] hover:text-[#171717]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Custom Date Range */}
      <div className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white px-2 h-8 shrink-0">
        <Calendar className="size-3.5 text-[#717680] shrink-0" />
        <input
          type="date"
          aria-label="Date From"
          value={filters.dateFrom || ""}
          onChange={(e) =>
            onChange({
              ...filters,
              dateFrom: e.target.value,
              timeframe: "all",
            })
          }
          className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none w-[114px]"
        />
        <span className="text-[11px] text-[#717680]">–</span>
        <input
          type="date"
          aria-label="Date To"
          value={filters.dateTo || ""}
          onChange={(e) =>
            onChange({
              ...filters,
              dateTo: e.target.value,
              timeframe: "all",
            })
          }
          className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none w-[114px]"
        />
      </div>

      {/* City Select */}
      <div className="relative shrink-0">
        <MapPin className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
        <select
          aria-label="City"
          value={filters.city}
          onChange={(e) =>
            onChange({
              ...filters,
              city: e.target.value,
              area: "all",
              pincode: "all",
            })
          }
          className={SELECT_CLS}
        >
          <option value="all">All Cities</option>
          {citiesList.map((city) => (
            <option key={city} value={city}>
              {city}
            </option>
          ))}
        </select>
      </div>

      {/* Area / Locality Select */}
      <div className="relative shrink-0">
        <Navigation className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
        <select
          aria-label="Area"
          value={filters.area || "all"}
          onChange={(e) =>
            onChange({
              ...filters,
              area: e.target.value,
            })
          }
          className={SELECT_CLS}
        >
          <option value="all">All Areas</option>
          {areasList.map((area) => (
            <option key={area} value={area}>
              {area}
            </option>
          ))}
        </select>
      </div>

      {/* Pincode Select */}
      <div className="relative shrink-0">
        <MapPin className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
        <select
          aria-label="Pincode"
          value={filters.pincode || "all"}
          onChange={(e) =>
            onChange({
              ...filters,
              pincode: e.target.value,
            })
          }
          className={SELECT_CLS}
        >
          <option value="all">All PINs</option>
          {pincodesList.map((pin) => (
            <option key={pin} value={pin}>
              PIN {pin}
            </option>
          ))}
        </select>
      </div>

      {/* Partner Track Select */}
      <div className="relative shrink-0">
        <Layers className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
        <select
          aria-label="Partner Track"
          value={filters.partnerTrack}
          onChange={(e) =>
            onChange({
              ...filters,
              partnerTrack: e.target.value as FinanceV2Filters["partnerTrack"],
            })
          }
          className={SELECT_CLS}
        >
          <option value="all">All Tracks</option>
          <option value="independent">Independent</option>
          <option value="regional_chain">Regional Chain</option>
          <option value="franchise_collab">Franchise</option>
          <option value="own_fleet">Own-Rider</option>
        </select>
      </div>

      {/* Payment Mode Select */}
      <div className="relative shrink-0">
        <Wallet className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
        <select
          aria-label="Payment Mode"
          value={filters.paymentMode}
          onChange={(e) =>
            onChange({
              ...filters,
              paymentMode: e.target.value as FinanceV2Filters["paymentMode"],
            })
          }
          className={SELECT_CLS}
        >
          <option value="all">All Modes</option>
          <option value="online">Online / UPI</option>
          <option value="cod">Cash (COD)</option>
          <option value="wallet">Wallet</option>
        </select>
      </div>

      {/* Optional Partner Store Filter */}
      {availablePartners.length > 0 || (filters.partnerId && filters.partnerId !== "all") ? (
        <div className="relative shrink-0">
          <Store className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
          <select
            aria-label="Partner Store"
            value={filters.partnerId || "all"}
            onChange={(e) =>
              onChange({
                ...filters,
                partnerId: e.target.value,
              })
            }
            className={`${SELECT_CLS} max-w-[160px]`}
          >
            <option value="all">All Partners</option>
            {availablePartners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {/* Optional Captain Filter */}
      {availableRiders.length > 0 || (filters.riderId && filters.riderId !== "all") ? (
        <div className="relative shrink-0">
          <Truck className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
          <select
            aria-label="Delivery Captain"
            value={filters.riderId || "all"}
            onChange={(e) =>
              onChange({
                ...filters,
                riderId: e.target.value,
              })
            }
            className={`${SELECT_CLS} max-w-[155px]`}
          >
            <option value="all">All Captains</option>
            {availableRiders.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </ScopedFilterBar>
  );
}
