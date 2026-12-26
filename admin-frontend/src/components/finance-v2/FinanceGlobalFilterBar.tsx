import { RotateCcw } from "lucide-react";
import type { FinanceV2Filters } from "@/api/finance-v2";

const TIMEFRAME_PILLS: Array<{ id: FinanceV2Filters["timeframe"]; label: string }> = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "7 Days" },
  { id: "30d", label: "30 Days" },
  { id: "this_month", label: "This Month" },
  { id: "all", label: "All Time" },
];

export const DEFAULT_FINANCE_FILTERS: FinanceV2Filters = {
  timeframe: "all",
  dateFrom: "",
  dateTo: "",
  city: "all",
  partnerTrack: "all",
  paymentMode: "all",
};

export function FinanceGlobalFilterBar({
  filters,
  onChange,
  availableCities,
}: {
  filters: FinanceV2Filters;
  onChange: (next: FinanceV2Filters) => void;
  availableCities: string[];
}) {
  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);

  return (
    <div className="rounded-2xl border border-[#DDE5ED] bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Day-Wise Timeframe Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 mr-1">
            Period:
          </span>
          {TIMEFRAME_PILLS.map((pill) => {
            const active = !hasCustomDates && filters.timeframe === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() =>
                  onChange({
                    ...filters,
                    timeframe: pill.id,
                    dateFrom: "",
                    dateTo: "",
                  })
                }
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? "bg-[#0C0C0C] text-white"
                    : "bg-[#F9FAFC] text-zinc-700 border border-[#DDE5ED] hover:bg-zinc-100"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {/* Custom Dates + Reset */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="From date"
            value={filters.dateFrom || ""}
            onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })}
            className="h-8 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] px-2.5 text-xs font-semibold text-zinc-900 focus:border-[#05AC5F] focus:bg-white focus:outline-none"
          />
          <span className="text-xs text-zinc-400">to</span>
          <input
            type="date"
            aria-label="To date"
            value={filters.dateTo || ""}
            onChange={(e) => onChange({ ...filters, dateTo: e.target.value })}
            className="h-8 rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] px-2.5 text-xs font-semibold text-zinc-900 focus:border-[#05AC5F] focus:bg-white focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onChange(DEFAULT_FINANCE_FILTERS)}
            className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-[#DDE5ED] bg-white px-2.5 text-xs font-bold text-zinc-700 hover:bg-[#F9FAFC] cursor-pointer"
          >
            <RotateCcw className="size-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* City, Partner Track & Payment Mode */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-zinc-100">
        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-500 mb-1">
            City
          </label>
          <select
            value={filters.city}
            onChange={(e) => onChange({ ...filters, city: e.target.value })}
            className="h-9 w-full rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] px-3 text-xs font-semibold text-zinc-900 focus:border-[#05AC5F] focus:bg-white focus:outline-none"
          >
            <option value="all">All Cities ({availableCities.length})</option>
            {availableCities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-500 mb-1">
            Partner Track
          </label>
          <select
            value={filters.partnerTrack}
            onChange={(e) =>
              onChange({ ...filters, partnerTrack: e.target.value as FinanceV2Filters["partnerTrack"] })
            }
            className="h-9 w-full rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] px-3 text-xs font-semibold text-zinc-900 focus:border-[#05AC5F] focus:bg-white focus:outline-none"
          >
            <option value="all">All Stores &amp; Fleets</option>
            <option value="independent">Independent Laundromats</option>
            <option value="regional_chain">Regional Chain Hubs</option>
            <option value="franchise_collab">National Franchise Collab</option>
            <option value="own_fleet">Own-Rider Fleet Only</option>
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-500 mb-1">
            Payment Mode
          </label>
          <select
            value={filters.paymentMode}
            onChange={(e) =>
              onChange({ ...filters, paymentMode: e.target.value as FinanceV2Filters["paymentMode"] })
            }
            className="h-9 w-full rounded-xl border border-[#DDE5ED] bg-[#F9FAFC] px-3 text-xs font-semibold text-zinc-900 focus:border-[#05AC5F] focus:bg-white focus:outline-none"
          >
            <option value="all">All Payment Modes</option>
            <option value="online">Online / UPI / Razorpay</option>
            <option value="cod">COD / Cash</option>
            <option value="wallet">Wallet</option>
          </select>
        </div>
      </div>
    </div>
  );
}

