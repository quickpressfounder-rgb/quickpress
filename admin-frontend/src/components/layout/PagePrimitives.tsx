import type { ReactNode } from "react";
import { RotateCcw } from "lucide-react";
import { cn } from "@/shared/lib/utils";

/**
 * Shared 5-layer Enterprise Layout Primitives aligned to theme.css oklch tokens.
 * Reused across Admin departments for cohesive density, daylight surfaces, and hierarchy.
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
          <p className="text-[10px] font-black uppercase tracking-wider text-primary">
            {eyebrow}
          </p>
        ) : null}
        <h2 className="text-lg font-black tracking-tight text-foreground truncate">
          {title}
        </h2>
        {description ? (
          <p className="text-xs font-medium text-muted-foreground mt-0.5">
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
        "rounded-2xl border border-border bg-card px-3.5 py-2.5 shadow-2xs",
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
          className="inline-flex items-center gap-1 h-8 rounded-xl border border-border bg-background px-2.5 text-xs font-bold text-foreground hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer shrink-0"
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
  onClick,
}: {
  label: string;
  value: ReactNode;
  subtext?: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
  tone?: "default" | "primary" | "danger" | "warning";
  active?: boolean;
  onClick?: () => void;
}) {
  const toneClass =
    tone === "primary"
      ? "text-primary"
      : tone === "danger"
      ? "text-destructive"
      : tone === "warning"
      ? "text-amber-700"
      : "text-foreground";

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group text-left rounded-2xl border bg-card p-4 shadow-2xs transition-all flex flex-col justify-between gap-2.5 w-full",
        onClick ? "cursor-pointer hover:border-primary/45 focus:outline-none focus:ring-2 focus:ring-ring/30" : "cursor-default",
        active ? "border-primary bg-accent/35" : "border-border"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground truncate">
          {label}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {badge}
          {icon ? (
            <span className="flex size-7 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground group-hover:text-primary group-hover:border-primary/35 transition-colors">
              {icon}
            </span>
          ) : null}
        </div>
      </div>

      <p className={cn("text-2xl font-black tracking-tight tabular-nums", toneClass)}>
        {value}
      </p>

      {subtext ? (
        <div className="pt-2 border-t border-border/70 text-[11px] font-medium text-muted-foreground flex items-center justify-between gap-2">
          {subtext}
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
    <div className={cn("rounded-2xl border border-border bg-background overflow-hidden shadow-2xs", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-5 py-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {icon ? (
            <span className="flex size-7 items-center justify-center rounded-lg border border-border bg-background text-primary shrink-0">
              {icon}
            </span>
          ) : null}
          <div className="min-w-0">
            <h3 className="text-sm font-black text-foreground truncate">{title}</h3>
            {description ? (
              <p className="text-[11px] font-medium text-muted-foreground truncate">{description}</p>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex items-center gap-2 shrink-0">{actions}</div> : null}
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

