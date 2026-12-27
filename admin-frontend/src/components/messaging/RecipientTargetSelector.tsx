import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  CheckSquare,
  MapPin,
  Search,
  Square,
  Truck,
  User,
  Users,
} from "lucide-react";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import {
  searchNotificationRecipients,
  type MessagingRecipient,
} from "@/api/notifications";
import { searchEmailRecipients } from "@/api/emails";

export type TargetAudienceValue = "all" | "customer" | "partner" | "rider";

export interface TargetingState {
  mode: "bulk" | "individual";
  audience: TargetAudienceValue;
  city: string;
  pincode: string;
  area: string;
  customerType: string;
  partnerType: string;
  riderType: string;
  search: string;
  selectedIds: string[];
}

export const DEFAULT_TARGETING_STATE: TargetingState = {
  mode: "bulk",
  audience: "all",
  city: "all",
  pincode: "all",
  area: "",
  customerType: "all",
  partnerType: "all",
  riderType: "all",
  search: "",
  selectedIds: [],
};

const CUSTOMER_TYPE_OPTIONS = [
  { value: "all", label: "All Customers" },
  { value: "first_time", label: "First-Time Customers (1 Order)" },
  { value: "zero_orders", label: "Zero-Order Signups (0 Orders)" },
  { value: "new_and_first", label: "New & First-Time (0–1 Order)" },
  { value: "repeat_customers", label: "Repeat Customers (2+ Orders)" },
  { value: "vip", label: "VIP Members / High Spend" },
  { value: "dormant", label: "Dormant (30d+ Inactive)" },
];

const PARTNER_TYPE_OPTIONS = [
  { value: "all", label: "All Partner Stores" },
  { value: "active", label: "Active Stores" },
  { value: "pending_kyc", label: "Pending KYC Verification" },
  { value: "own_fleet", label: "Own Fleet Stores" },
  { value: "qp_fleet", label: "QuickPress Fleet Stores" },
  { value: "gst_registered", label: "GST Regular Stores" },
  { value: "unregistered", label: "Unregistered (<₹20L)" },
];

const RIDER_TYPE_OPTIONS = [
  { value: "all", label: "All Riders & Captains" },
  { value: "active", label: "Active Duty" },
  { value: "online", label: "Currently Online" },
  { value: "captain", label: "QuickPress Captains" },
  { value: "own_fleet", label: "Partner Own-Fleet Staff" },
  { value: "pending_kyc", label: "Pending KYC Verification" },
  { value: "cod_alert", label: "COD Cash Float > ₹0" },
];

export function RecipientTargetSelector({
  channelMode,
  value,
  onChange,
  onResolvedSummary,
}: {
  channelMode: "notification" | "email";
  value: TargetingState;
  onChange: (next: TargetingState) => void;
  onResolvedSummary?: (summary: {
    totalMatched: number;
    effectiveCount: number;
    roleCounts: Record<string, number>;
    recipients: MessagingRecipient[];
  }) => void;
}) {
  const fetcher =
    channelMode === "email" ? searchEmailRecipients : searchNotificationRecipients;

  const { data, isFetching } = useQuery({
    queryKey: [
      "messaging-target-preview",
      channelMode,
      value.audience,
      value.city,
      value.pincode,
      value.area,
      value.customerType,
      value.partnerType,
      value.riderType,
      value.search,
    ],
    queryFn: async () => {
      const res = await fetcher({
        audience: value.audience,
        city: value.city,
        pincode: value.pincode,
        area: value.area.trim() || "all",
        customerType: value.customerType,
        partnerType: value.partnerType,
        riderType: value.riderType,
        q: value.search,
        limit: 120,
      });
      if (onResolvedSummary) {
        const eff =
          value.mode === "individual"
            ? value.selectedIds.length
            : res.totalMatched;
        onResolvedSummary({
          totalMatched: res.totalMatched,
          effectiveCount: eff,
          roleCounts: res.roleCounts,
          recipients: res.items,
        });
      }
      return res;
    },
    staleTime: 8_000,
  });

  const items = data?.items ?? [];
  const totalMatched = data?.totalMatched ?? 0;
  const roleCounts = data?.roleCounts ?? {};
  const cities = data?.facets?.cities ?? [];
  const pincodes = data?.facets?.pincodes ?? [];

  const selectedSet = useMemo(() => new Set(value.selectedIds), [value.selectedIds]);

  const toggleOne = (id: string) => {
    const next = new Set(selectedSet);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange({
      ...value,
      mode: "individual",
      selectedIds: Array.from(next),
    });
  };

  const selectAllVisible = () => {
    const next = new Set(selectedSet);
    items.forEach((it) => next.add(it.id));
    onChange({
      ...value,
      mode: "individual",
      selectedIds: Array.from(next),
    });
  };

  const clearSelected = () => {
    onChange({
      ...value,
      selectedIds: [],
    });
  };

  return (
    <div className="space-y-3 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 text-xs">
      {/* Mode + Role Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-white p-0.5">
          <button
            type="button"
            onClick={() => onChange({ ...value, mode: "bulk", selectedIds: [] })}
            className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
              value.mode === "bulk"
                ? "bg-[#286cf0] text-white"
                : "text-[#717680] hover:text-[#171717]"
            }`}
          >
            Bulk / Area / Segment
          </button>
          <button
            type="button"
            onClick={() => onChange({ ...value, mode: "individual" })}
            className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
              value.mode === "individual"
                ? "bg-[#286cf0] text-white"
                : "text-[#717680] hover:text-[#171717]"
            }`}
          >
            Pick Individuals ({value.selectedIds.length})
          </button>
        </div>

        <span className="rounded-md border border-[#286cf0]/25 bg-white px-2.5 py-1 text-xs font-semibold text-[#286cf0] tabular-nums">
          {isFetching
            ? "Counting..."
            : value.mode === "individual"
            ? `${value.selectedIds.length} picked`
            : `${totalMatched} matched`}
        </span>
      </div>

      {/* Role Switcher (Customers, Partners, Riders, All Three) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {(
          [
            { key: "all", label: "All Three", icon: Users },
            { key: "customer", label: "Customers", icon: User },
            { key: "partner", label: "Partners", icon: Building2 },
            { key: "rider", label: "Riders / Fleet", icon: Truck },
          ] as const
        ).map((opt) => {
          const Icon = opt.icon;
          const active = value.audience === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => onChange({ ...value, audience: opt.key })}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? "border-[#286cf0] bg-[#286cf0]/10 text-[#286cf0]"
                  : "border-[#e5e5e5] bg-white text-[#171717] hover:bg-[#fafafa]"
              }`}
            >
              <Icon className="size-3.5 shrink-0" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      {/* City + Pincode + Area/Zone Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <Select
          value={value.city}
          onValueChange={(v) => onChange({ ...value, city: v })}
        >
          <SelectTrigger className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]">
            <MapPin className="size-3.5 mr-1 text-[#717680]" />
            <SelectValue placeholder="All Cities" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Cities</SelectItem>
            {cities.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={value.pincode}
          onValueChange={(v) => onChange({ ...value, pincode: v })}
        >
          <SelectTrigger className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]">
            <SelectValue placeholder="All Pincodes" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Pincodes</SelectItem>
            {pincodes.map((p) => (
              <SelectItem key={p} value={p}>
                PIN: {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Input
          value={value.area}
          onChange={(e) => onChange({ ...value, area: e.target.value })}
          placeholder="Area / zone filter (optional)"
          className="h-8 border-[#d5d7da] bg-white text-xs"
        />
      </div>

      {/* Role-Specific Behavioral Segments */}
      {value.audience === "customer" || value.audience === "all" ? (
        <div>
          <label className="font-medium text-[#717680] block mb-1">
            Customer Type (First-Time, Repeat, VIP, Dormant)
          </label>
          <Select
            value={value.customerType}
            onValueChange={(v) => onChange({ ...value, customerType: v })}
          >
            <SelectTrigger className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CUSTOMER_TYPE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {value.audience === "partner" ? (
        <div>
          <label className="font-medium text-[#717680] block mb-1">Partner Cohort</label>
          <Select
            value={value.partnerType}
            onValueChange={(v) => onChange({ ...value, partnerType: v })}
          >
            <SelectTrigger className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PARTNER_TYPE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {value.audience === "rider" ? (
        <div>
          <label className="font-medium text-[#717680] block mb-1">Fleet / Rider Cohort</label>
          <Select
            value={value.riderType}
            onValueChange={(v) => onChange({ ...value, riderType: v })}
          >
            <SelectTrigger className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RIDER_TYPE_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {/* Role Count Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#717680] pt-1">
        <span>
          Customers: <strong className="text-[#171717]">{roleCounts["customer"] ?? 0}</strong> ·
          Partners: <strong className="text-[#171717]">{roleCounts["partner"] ?? 0}</strong> ·
          Riders: <strong className="text-[#171717]">{roleCounts["rider"] ?? 0}</strong>
        </span>
      </div>

      {/* Live Search & Pick Individual / Multiple Recipients */}
      <div className="space-y-2 border-t border-[#e5e5e5] pt-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
            <Input
              value={value.search}
              onChange={(e) => onChange({ ...value, search: e.target.value })}
              placeholder="Search person/store/captain by name, phone, email, city..."
              className="h-8 pl-8 border-[#d5d7da] bg-white text-xs"
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={selectAllVisible}
            disabled={items.length === 0}
            className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
          >
            Pick All Shown ({items.length})
          </Button>
          {value.selectedIds.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={clearSelected}
              className="h-8 border-[#d5d7da] bg-white text-xs text-[#eb4137]"
            >
              Clear ({value.selectedIds.length})
            </Button>
          ) : null}
        </div>

        {/* Scrollable Picker List */}
        <div className="max-h-48 overflow-y-auto rounded-lg border border-[#e5e5e5] bg-white divide-y divide-[#e5e5e5]">
          {items.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#717680]">
              No matching recipients found. Adjust role, area, or search query.
            </div>
          ) : (
            items.slice(0, 60).map((rec) => {
              const checked = selectedSet.has(rec.id);
              const subBadge =
                rec.role === "customer"
                  ? rec.customerType === "first_time"
                    ? "First-Time"
                    : rec.customerType === "repeat_customers"
                    ? `Repeat (${rec.orderCount || 0})`
                    : "0 Orders"
                  : rec.role === "partner"
                  ? "Partner"
                  : "Captain";
              return (
                <button
                  key={`${rec.role}-${rec.id}`}
                  type="button"
                  onClick={() => toggleOne(rec.id)}
                  className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                    checked ? "bg-[#286cf0]/5" : "hover:bg-[#fafafa]"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {checked ? (
                      <CheckSquare className="size-4 text-[#286cf0] shrink-0" />
                    ) : (
                      <Square className="size-4 text-[#a4a7ae] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium text-[#171717] truncate">
                        {rec.name}
                      </div>
                      <div className="text-[11px] text-[#717680] truncate">
                        {channelMode === "email"
                          ? `${rec.email}${rec.phone ? ` · ${rec.phone}` : ""}`
                          : `${rec.phone || "No phone"}${rec.email ? ` · ${rec.email}` : ""}`}
                        {rec.city ? ` · ${rec.city}` : ""}
                        {rec.pincode ? ` (${rec.pincode})` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="rounded border border-[#e5e5e5] bg-[#fafafa] px-1.5 py-0.5 text-[10px] font-medium text-[#171717] capitalize">
                      {rec.role}
                    </span>
                    <span className="rounded border border-[#286cf0]/25 bg-[#286cf0]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#286cf0]">
                      {subBadge}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

