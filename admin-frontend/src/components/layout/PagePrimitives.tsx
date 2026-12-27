import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, RotateCcw } from "lucide-react";
import { cn } from "@/shared/lib/utils";

/**
 * Eyris-inspired InsetShell Primitives aligned to #fafafa canvas + #ffffff card surface.
 * Reused across Admin departments so every console shares cohesive density & visual polish.
 */

export function PageHeaderBar({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#286cf0]">
            {eyebrow}
          </p>
        ) : null}
        <h2 className="text-[20px] font-semibold leading-7 tracking-tight text-[#171717] truncate">
          {title}
        </h2>
        {description ? (
          <p className="text-[14px] font-normal leading-[21px] text-[#717680] mt-0.5">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function ScopedFilterBar({
  children,
  onReset,
  resetLabel = "Reset",
  showReset = false,
  singleLine = false,
}: {
  children: ReactNode;
  onReset?: () => void;
  resetLabel?: string;
  showReset?: boolean;
  singleLine?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-[#e5e5e5] bg-white px-3.5 py-2.5",
        singleLine
          ? "flex items-center justify-between gap-2 overflow-x-auto no-scrollbar"
          : "flex flex-wrap items-center justify-between gap-3"
      )}
    >
      <div
        className={cn(
          "flex items-center gap-2 min-w-0",
          singleLine ? "flex-nowrap flex-1" : "flex-wrap flex-1"
        )}
      >
        {children}
      </div>
      {showReset && onReset ? (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] transition-colors cursor-pointer shrink-0"
        >
          <RotateCcw className="size-3.5" />
          <span>{resetLabel}</span>
        </button>
      ) : null}
    </div>
  );
}

export function TappableKpiTile({
  label,
  value,
  subtext,
  icon,
  badge,
  tone = "default",
  active = false,
  deltaPct,
  comparisonLabel = "vs last period",
  showComparison = true,
  onClick,
}: {
  label: string;
  value: ReactNode;
  subtext?: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
  tone?: "default" | "primary" | "danger" | "warning";
  active?: boolean;
  deltaPct?: number | undefined;
  comparisonLabel?: string;
  showComparison?: boolean;
  onClick?: () => void;
}) {
  const toneClass =
    tone === "danger"
      ? "text-[#eb4137]"
      : tone === "warning"
      ? "text-amber-700"
      : "text-[#171717]";

  const hasFooter = showComparison && (deltaPct !== undefined || Boolean(subtext) || Boolean(badge));

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group text-left rounded-lg border p-1 transition-all flex flex-col justify-between w-full",
        active
          ? "border-[#286cf0] bg-[#286cf0]/5"
          : "border-[#e5e5e5] bg-[#f5f5f5] hover:border-[#d5d7da]",
        onClick ? "cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#286cf0]/25" : "cursor-default"
      )}
    >
      {/* Top White Inner Surface (Eyris Double-Layered Card) */}
      <div className="w-full rounded-lg border-b border-[#e5e5e5] bg-white p-4 space-y-4">
        <div className="flex items-start justify-between gap-2">
          {icon ? (
            <span className="flex size-10 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#171717] group-hover:border-[#286cf0]/45 group-hover:text-[#286cf0] transition-colors shrink-0">
              {icon}
            </span>
          ) : (
            <span />
          )}
          {badge && deltaPct === undefined ? <div className="shrink-0">{badge}</div> : null}
        </div>

        <div className="space-y-0.5">
          <p className="text-[14px] font-normal leading-[21px] text-[#717680] truncate">
            {label}
          </p>
          <p className={cn("text-[20px] font-semibold leading-7 tracking-tight tabular-nums", toneClass)}>
            {value}
          </p>
        </div>
      </div>

      {/* Bottom Comparison Strip (`vs last period` / subtext) */}
      {hasFooter ? (
        <div className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-[12px]">
          {deltaPct !== undefined ? (
            <>
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 font-semibold tabular-nums",
                  deltaPct >= 0 ? "text-[#00a85b]" : "text-[#eb4137]"
                )}
              >
                {deltaPct >= 0 ? (
                  <ArrowUpRight className="size-3.5" />
                ) : (
                  <ArrowDownRight className="size-3.5" />
                )}
                {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
              </span>
              <span className="text-[13px] font-normal text-[#717680] truncate">
                {subtext || comparisonLabel}
              </span>
            </>
          ) : (
            <div className="w-full flex items-center justify-between gap-2 text-[12px] font-medium text-[#717680]">
              {subtext}
            </div>
          )}
        </div>
      ) : null}
    </button>
  );
}

export function PanelCard({
  title,
  description,
  icon,
  actions,
  children,
  className,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("rounded-lg border border-[#e5e5e5] bg-white overflow-hidden", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 border-b border-[#e5e5e5]/70 bg-white">
        <div className="flex items-center gap-2.5 min-w-0">
          {icon ? (
            <span className="flex size-8 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#171717] shrink-0">
              {icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <h3 className="text-[18px] font-semibold leading-7 text-[#171717] truncate">
              {title}
            </h3>
            {description ? (
              <p className="text-[13px] font-normal text-[#717680] truncate">{description}</p>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex items-center gap-2 shrink-0">{actions}</div> : null}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}
