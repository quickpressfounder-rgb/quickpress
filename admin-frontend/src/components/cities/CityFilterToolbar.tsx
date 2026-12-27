import { useState } from "react";
import {
  ArrowRight,
  Building2,
  Filter,
  Globe,
  Layers,
  Loader2,
  MapPin,
  RotateCcw,
  Search,
  X,
} from "lucide-react";

import { ScopedFilterBar } from "../layout/PagePrimitives";
import { DateRangeControl } from "../ui/DateRangeControl";
import {
  lookupPincodeHierarchy,
  type CitiesFilters,
  type CitiesTimeframe,
  type PincodeLookupResponse,
} from "../../api/cities";
import { formatInr } from "../../lib/cities-kpis";

const TIMEFRAME_PILLS: Array<{ value: CitiesTimeframe; label: string }> = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "this_month", label: "Month" },
  { value: "all", label: "All" },
];

export function CityFilterToolbar({
  filters,
  states,
  onChange,
  onReset,
  showPincodeLocator = true,
  onOpenCity360,
}: {
  filters: CitiesFilters;
  states: string[];
  onChange: (next: CitiesFilters) => void;
  onReset: () => void;
  showPincodeLocator?: boolean;
  onOpenCity360?: ((cityId: string) => void) | undefined;
}) {
  const [pinInput, setPinInput] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<PincodeLookupResponse | null>(null);

  const hasCustomDates = Boolean(filters.dateFrom || filters.dateTo);
  const hasActiveFilter =
    filters.timeframe !== "all" ||
    hasCustomDates ||
    filters.state !== "all" ||
    filters.tier !== "all" ||
    filters.status !== "all" ||
    Boolean(filters.q.trim());

  const runPinLookup = async (rawPin?: string) => {
    const clean = (rawPin ?? pinInput).replace(/\D/g, "").slice(0, 6);
    if (clean.length !== 6) return;
    setLookupLoading(true);
    try {
      const res = await lookupPincodeHierarchy(clean);
      setLookupResult(res);
    } catch {
      setLookupResult({
        found: false,
        pincode: clean,
        message: `Could not verify pincode ${clean}. Please retry.`,
      });
    } finally {
      setLookupLoading(false);
    }
  };

  return (
    <div className="space-y-3">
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

        <div className="relative flex-1 min-w-[190px] max-w-xs shrink-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <input
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
            placeholder="Filter state, city, PIN, sector..."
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
            <Globe className="size-3.5 text-muted-foreground shrink-0" />
            <select
              value={filters.state}
              onChange={(e) => onChange({ ...filters, state: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All States</option>
              {states.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 h-8 rounded-xl border border-input bg-background px-2">
            <Layers className="size-3.5 text-muted-foreground shrink-0" />
            <select
              value={filters.tier}
              onChange={(e) => onChange({ ...filters, tier: e.target.value })}
              className="bg-transparent text-xs font-bold text-foreground focus:outline-none cursor-pointer"
            >
              <option value="all">All Tiers</option>
              <option value="Tier-1">Tier-1</option>
              <option value="Tier-2">Tier-2</option>
              <option value="Tier-3">Tier-3</option>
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
              <option value="Live">Live</option>
              <option value="Pilot">Pilot</option>
              <option value="Paused">Paused</option>
              <option value="Coming Soon">Coming Soon</option>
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

      {showPincodeLocator ? (
        <div className="rounded-2xl border border-border bg-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex size-8 items-center justify-center rounded-xl border border-border bg-background text-primary shrink-0">
              <MapPin className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-black text-foreground">
                Instant Pincode Hierarchy Locator
              </p>
              <p className="text-[11px] font-medium text-muted-foreground truncate">
                Enter any 6-digit PIN to trace mapped Sectors, Parent City Hub, State, Stores &amp; Fleet.
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runPinLookup();
            }}
            className="flex items-center gap-2 shrink-0"
          >
            <input
              value={pinInput}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                setPinInput(digits);
                if (digits.length === 6) {
                  void runPinLookup(digits);
                } else if (lookupResult) {
                  setLookupResult(null);
                }
              }}
              placeholder="e.g. 207123"
              inputMode="numeric"
              maxLength={6}
              className="h-8 w-32 rounded-xl border border-input bg-background px-3 text-xs font-bold tracking-wider text-foreground tabular-nums placeholder:text-muted-foreground focus:outline-none"
            />
            <button
              type="submit"
              disabled={pinInput.length !== 6 || lookupLoading}
              className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {lookupLoading ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
              <span>Trace PIN</span>
            </button>
          </form>

          {lookupResult ? (
            <div className="w-full pt-2.5 border-t border-border/70 flex flex-wrap items-center justify-between gap-2">
              {lookupResult.found ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-foreground">
                    <span className="rounded-lg border border-primary/35 bg-background px-2.5 py-1 font-black tabular-nums text-primary">
                      PIN {lookupResult.pincode}
                    </span>
                    <ArrowRight className="size-3.5 text-muted-foreground" />
                    <span className="rounded-lg border border-border bg-background px-2.5 py-1">
                      {lookupResult.areaName || "Primary Sector"}
                    </span>
                    <ArrowRight className="size-3.5 text-muted-foreground" />
                    <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1">
                      <Building2 className="size-3.5 text-primary" />
                      {lookupResult.city}
                    </span>
                    <ArrowRight className="size-3.5 text-muted-foreground" />
                    <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1">
                      <Globe className="size-3.5 text-muted-foreground" />
                      {lookupResult.state}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-muted-foreground">
                    <span>{lookupResult.partnersCount ?? 0} Stores</span>
                    <span>{lookupResult.ridersCount ?? 0} Captains</span>
                    <span>{lookupResult.orders ?? 0} Orders</span>
                    <span className="text-foreground tabular-nums">
                      {formatInr(Number(lookupResult.gmv ?? 0))} GMV
                    </span>
                    {onOpenCity360 && lookupResult.cityId ? (
                      <button
                        type="button"
                        onClick={() => onOpenCity360(lookupResult.cityId!)}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
                      >
                        <span>Open {lookupResult.city} 360°</span>
                        <ArrowRight className="size-3" />
                      </button>
                    ) : null}
                  </div>
                </>
              ) : (
                <p className="text-xs font-bold text-destructive">
                  {lookupResult.message || `Pincode ${lookupResult.pincode} is not currently mapped.`}
                </p>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

