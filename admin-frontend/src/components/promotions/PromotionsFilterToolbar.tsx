import { Search } from "lucide-react";

import { Input } from "@/shared/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { ScopedFilterBar } from "../layout/PagePrimitives";

export interface PromotionsFilterState {
  q: string;
  status: "all" | "active" | "inactive";
  segment: string;
}

export const DEFAULT_PROMOTIONS_FILTERS: PromotionsFilterState = {
  q: "",
  status: "all",
  segment: "all",
};

export function PromotionsFilterToolbar({
  filters,
  segmentLabel,
  segmentOptions,
  onChange,
  onReset,
}: {
  filters: PromotionsFilterState;
  segmentLabel: string;
  segmentOptions: string[];
  onChange: (next: PromotionsFilterState) => void;
  onReset: () => void;
}) {
  const showReset =
    Boolean(filters.q.trim()) ||
    filters.status !== "all" ||
    filters.segment !== "all";

  return (
    <ScopedFilterBar
      singleLine
      showReset={showReset}
      onReset={onReset}
      resetLabel="Reset"
    >
      <div className="relative min-w-[220px] flex-1 max-w-[360px]">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
        <Input
          value={filters.q}
          onChange={(e) => onChange({ ...filters, q: e.target.value })}
          placeholder="Search title, category, slug, location, URL..."
          className="h-8 pl-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
        />
      </div>

      <Select
        value={filters.status}
        onValueChange={(val) =>
          onChange({ ...filters, status: val as PromotionsFilterState["status"] })
        }
      >
        <SelectTrigger className="h-8 w-[145px] border-[#d5d7da] bg-white text-xs text-[#171717] shrink-0">
          <SelectValue placeholder="All Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Status</SelectItem>
          <SelectItem value="active">Live / Active</SelectItem>
          <SelectItem value="inactive">Paused / Draft</SelectItem>
        </SelectContent>
      </Select>

      {segmentOptions.length > 0 ? (
        <Select
          value={filters.segment}
          onValueChange={(val) => onChange({ ...filters, segment: val })}
        >
          <SelectTrigger className="h-8 w-[180px] border-[#d5d7da] bg-white text-xs text-[#171717] shrink-0">
            <SelectValue placeholder={segmentLabel} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{segmentLabel}</SelectItem>
            {segmentOptions.map((opt) => (
              <SelectItem key={opt} value={opt}>
                {opt}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </ScopedFilterBar>
  );
}

