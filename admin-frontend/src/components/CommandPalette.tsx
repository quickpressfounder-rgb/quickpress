import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Command } from "cmdk";
import {
  Activity,
  ArrowRight,
  Building2,
  ClipboardList,
  IndianRupee,
  LifeBuoy,
  MapPin,
  Search,
  Truck,
  Users,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/shared/ui/dialog";
import { adminNavItems, adminRoutes } from "../navigation/admin-routes";
import { CITIES_KPI_LIST } from "../lib/cities-kpis";
import { CRM_KPI_LIST } from "../lib/crm-kpis";
import { CUSTOMERS_KPI_LIST } from "../lib/customers-kpis";
import { DELIVERY_KITS_KPI_LIST } from "../lib/delivery-kits-kpis";
import { LEADS_KPI_LIST } from "../lib/leads-kpis";
import { ORDERS_KPI_LIST } from "../lib/orders-kpis";
import { PARTNERS_KPI_LIST } from "../lib/partners-kpis";
import { RIDERS_KPI_LIST } from "../lib/riders-kpis";
import { SERVICES_KPI_LIST } from "../lib/services-kpis";
import { SUPPORT_DESKS, SUPPORT_KPI_LIST } from "../lib/support-desks";
import { searchGlobal, type GlobalSearchResult } from "../api/dashboard";
import type { Account } from "@/shared/types";

export function CommandPalette({
  open,
  onOpenChange,
  canAccessModule,
  account,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canAccessModule: (moduleId: string, account?: Account | null | undefined) => boolean;
  account?: Account | null | undefined;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [liveResults, setLiveResults] = useState<GlobalSearchResult["results"] | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setLiveResults(null);
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setLiveResults(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchGlobal(trimmed);
        if (!cancelled) setLiveResults(res.results);
      } catch {
        if (!cancelled) setLiveResults(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, open]);

  const jumpTo = (to: string, search?: Record<string, any>) => {
    onOpenChange(false);
    void navigate({ to, ...(search ? { search } : {}) } as any);
  };

  const visibleNav = adminNavItems.filter((item) => canAccessModule(item.id, account));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-0 overflow-hidden max-w-2xl rounded-2xl border border-border bg-background shadow-2xl">
        <DialogTitle className="sr-only">QuickPress Command Launcher</DialogTitle>
        <Command className="flex flex-col bg-background text-foreground" shouldFilter>
          <div className="flex items-center gap-2.5 border-b border-border px-4 py-3 bg-card">
            <Search className="size-4 text-primary shrink-0" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Jump to department, page, #QP order, partner, captain, or customer..."
              className="flex-1 bg-transparent text-sm font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            {loading ? (
              <span className="size-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            ) : (
              <kbd className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                ESC
              </kbd>
            )}
          </div>

          <Command.List className="max-h-[420px] overflow-y-auto p-2 space-y-2">
            <Command.Empty className="py-10 text-center text-xs font-semibold text-muted-foreground">
              {loading ? "Searching platform records..." : "No matching module or record found."}
            </Command.Empty>

            {/* Live Order Search Results */}
            {liveResults && liveResults.orders.length > 0 && canAccessModule("orders", account) && (
              <Command.Group
                heading="Matching Orders"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {liveResults.orders.slice(0, 6).map((ord) => (
                  <Command.Item
                    key={`ord-${ord.id}`}
                    value={`order ${ord.code} ${ord.customer} ${ord.phone}`}
                    onSelect={() => jumpTo(`/orders/${encodeURIComponent(ord.code || ord.id)}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ClipboardList className="size-3.5 text-primary shrink-0" />
                      <span className="font-mono font-bold">#{ord.code}</span>
                      <span className="text-muted-foreground truncate">{ord.customer}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] font-bold uppercase">
                        {ord.status}
                      </span>
                      <span className="font-black tabular-nums">₹{ord.amount}</span>
                    </div>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Live Partners, Riders & Customers */}
            {liveResults && (liveResults.partners.length > 0 || liveResults.riders.length > 0 || liveResults.customers.length > 0) && (
              <Command.Group
                heading="Network Entities"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {liveResults.partners.slice(0, 4).map((p) => (
                  <Command.Item
                    key={`prt-${p.id}`}
                    value={`partner ${p.name} ${p.city} ${p.phone}`}
                    onSelect={() =>
                      jumpTo(
                        canAccessModule("crm", account)
                          ? `/crm/partner/${encodeURIComponent(p.id)}`
                          : adminRoutes.partners,
                        canAccessModule("crm", account) ? undefined : { id: p.id }
                      )
                    }
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <Building2 className="size-3.5 text-primary" />
                      <span>{p.name}</span>
                      <span className="text-muted-foreground text-[11px]">{p.city}</span>
                    </div>
                    <span className="text-[10px] font-bold uppercase text-muted-foreground">Store 360°</span>
                  </Command.Item>
                ))}
                {liveResults.riders.slice(0, 4).map((r) => (
                  <Command.Item
                    key={`rdr-${r.id}`}
                    value={`rider captain ${r.name} ${r.phone}`}
                    onSelect={() =>
                      jumpTo(
                        canAccessModule("crm", account)
                          ? `/crm/rider/${encodeURIComponent(r.id)}`
                          : adminRoutes.riders,
                        canAccessModule("crm", account) ? undefined : { id: r.id }
                      )
                    }
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <Truck className="size-3.5 text-primary" />
                      <span>{r.name}</span>
                      <span className="text-muted-foreground text-[11px]">{r.phone}</span>
                    </div>
                    <span className="text-[10px] font-bold text-primary">
                      {r.isOnline ? "Online" : "Offline"}
                    </span>
                  </Command.Item>
                ))}
                {liveResults.customers.slice(0, 4).map((c) => (
                  <Command.Item
                    key={`cus-${c.id}`}
                    value={`customer ${c.name} ${c.phone} ${c.email}`}
                    onSelect={() =>
                      jumpTo(
                        canAccessModule("crm", account)
                          ? `/crm/customer/${encodeURIComponent(c.id)}`
                          : adminRoutes.customers,
                        canAccessModule("crm", account) ? undefined : { id: c.id }
                      )
                    }
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <Users className="size-3.5 text-primary" />
                      <span>{c.name}</span>
                      <span className="text-muted-foreground text-[11px]">{c.phone}</span>
                    </div>
                    <span className="text-[10px] font-bold uppercase text-muted-foreground">Customer 360°</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Orders KPI Breakdown Pages */}
            {canAccessModule("orders", account) && (
              <Command.Group
                heading="Orders & Dispatch KPIs"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {ORDERS_KPI_LIST.map((ok) => (
                  <Command.Item
                    key={`ord-kpi-${ok.key}`}
                    value={`orders kpi ${ok.label} ${ok.shortLabel}`}
                    onSelect={() => jumpTo(`/orders/kpi/${ok.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <ClipboardList className="size-3.5 text-primary" />
                      <span>Orders: {ok.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Partners KPI Breakdown Pages */}
            {canAccessModule("partners", account) && (
              <Command.Group
                heading="Partners & Store 360° KPIs"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {PARTNERS_KPI_LIST.map((pk) => (
                  <Command.Item
                    key={`prt-kpi-${pk.key}`}
                    value={`partners kpi store gst collab ${pk.label} ${pk.shortLabel}`}
                    onSelect={() => jumpTo(`/partners/kpi/${pk.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <Building2 className="size-3.5 text-primary" />
                      <span>Partners: {pk.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Riders & Own-Fleet KPI Breakdown Pages */}
            {canAccessModule("riders", account) && (
              <Command.Group
                heading="Riders & Fleet KPIs"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {RIDERS_KPI_LIST.map((rk) => (
                  <Command.Item
                    key={`rdr-kpi-${rk.key}`}
                    value={`riders kpi fleet captain own cod payout kyc ${rk.label} ${rk.shortLabel}`}
                    onSelect={() => jumpTo(`/riders/kpi/${rk.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <Truck className="size-3.5 text-primary" />
                      <span>Riders: {rk.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Delivery Kits & EMI KPI Breakdown Pages */}
            {canAccessModule("delivery-kits", account) && (
              <Command.Group
                heading="Delivery Kits & EMI KPIs"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {DELIVERY_KITS_KPI_LIST.map((dk) => (
                  <Command.Item
                    key={`kit-kpi-${dk.key}`}
                    value={`delivery kits emi weekly installment receivable rate ${dk.label} ${dk.shortLabel}`}
                    onSelect={() => jumpTo(`/delivery-kits/kpi/${dk.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <ClipboardList className="size-3.5 text-primary" />
                      <span>Delivery Kits: {dk.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Services KPI Breakdown Pages */}
            {canAccessModule("services", account) && (
              <Command.Group
                heading="Services & Catalog KPIs"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {SERVICES_KPI_LIST.map((sk) => (
                  <Command.Item
                    key={`svc-kpi-${sk.key}`}
                    value={`services kpi catalog pin rider partner ${sk.label} ${sk.shortLabel}`}
                    onSelect={() => jumpTo(`/services/kpi/${sk.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <Activity className="size-3.5 text-primary" />
                      <span>Services: {sk.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Customers KPI Breakdown Pages */}
            {canAccessModule("customers", account) && (
              <Command.Group
                heading="Customer Control KPIs"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {CUSTOMERS_KPI_LIST.map((ck) => (
                  <Command.Item
                    key={`cust-kpi-${ck.key}`}
                    value={`customers kpi vip repeat gmv suspended blocked ${ck.label} ${ck.shortLabel}`}
                    onSelect={() => jumpTo(`/customers/kpi/${ck.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <Users className="size-3.5 text-primary" />
                      <span>Customers: {ck.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Cities KPI Breakdown Pages */}
            {canAccessModule("cities", account) && (
              <Command.Group
                heading="Cities & Territory KPIs"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {CITIES_KPI_LIST.map((ck) => (
                  <Command.Item
                    key={`city-kpi-${ck.key}`}
                    value={`cities kpi state pincode ${ck.label} ${ck.shortLabel}`}
                    onSelect={() => jumpTo(`/cities/kpi/${ck.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <MapPin className="size-3.5 text-primary" />
                      <span>Cities: {ck.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* CRM KPI Breakdown Pages */}
            {canAccessModule("crm", account) && (
              <Command.Group
                heading="CRM & Territory KPI Breakdowns"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {CRM_KPI_LIST.map((ck) => (
                  <Command.Item
                    key={`crm-${ck.key}`}
                    value={`crm kpi ${ck.label} ${ck.shortLabel}`}
                    onSelect={() => jumpTo(`/crm/kpi/${ck.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <Activity className="size-3.5 text-primary" />
                      <span>CRM: {ck.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Support System Desks & KPIs */}
            {canAccessModule("support", account) && (
              <Command.Group
                heading="Support Desks & Queues"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {SUPPORT_DESKS.map((desk) => (
                  <Command.Item
                    key={`sup-desk-${desk.key}`}
                    value={`support desk ${desk.label} chat tickets legal fraud customer partner fleet`}
                    onSelect={() => jumpTo(desk.to)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <LifeBuoy className="size-3.5 text-primary" />
                      <span>Support: {desk.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
                {SUPPORT_KPI_LIST.map((sk) => (
                  <Command.Item
                    key={`sup-kpi-${sk.key}`}
                    value={`support kpi customer today pending solved escalated ${sk.label}`}
                    onSelect={() => jumpTo(`/support/customer/kpi/${sk.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <LifeBuoy className="size-3.5 text-primary" />
                      <span>Customer Support KPI: {sk.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Inbound Leads KPI Breakdown Pages */}
            {canAccessModule("leads", account) && (
              <Command.Group
                heading="Inbound Leads KPI Breakdowns"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {LEADS_KPI_LIST.map((lk) => (
                  <Command.Item
                    key={`lead-kpi-${lk.key}`}
                    value={`leads inquiry today pending success converted ${lk.label} ${lk.shortLabel}`}
                    onSelect={() => jumpTo(`/leads/kpi/${lk.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <Activity className="size-3.5 text-primary" />
                      <span>Leads: {lk.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Quick Finance V2 KPIs */}
            {canAccessModule("finance-engine", account) && (
              <Command.Group
                heading="Finance KPI Breakdown Pages"
                className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
              >
                {[
                  { key: "revenue", label: "Finance: Total Revenue Breakdown" },
                  { key: "profit", label: "Finance: Net Profit & Contribution Breakdown" },
                  { key: "partner_payout", label: "Finance: Partner Payouts Breakdown" },
                  { key: "rider_payout", label: "Finance: Rider Payouts Breakdown" },
                  { key: "tax", label: "Finance: GST, TCS & TDS Summary" },
                ].map((fk) => (
                  <Command.Item
                    key={fk.key}
                    value={fk.label}
                    onSelect={() => jumpTo(`/finance-engine/${fk.key}`)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <IndianRupee className="size-3.5 text-primary" />
                      <span>{fk.label}</span>
                    </div>
                    <ArrowRight className="size-3 text-muted-foreground" />
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* All Accessible Console Modules */}
            <Command.Group
              heading="Console Modules & Departments"
              className="px-2 py-1 text-[10px] font-black uppercase tracking-wider text-muted-foreground"
            >
              {visibleNav.map((item) => {
                const Icon = item.icon;
                return (
                  <Command.Item
                    key={item.id}
                    value={`${item.label} ${item.id}`}
                    onSelect={() => jumpTo(item.to)}
                    className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-semibold text-foreground cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground mt-1"
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="size-3.5 text-primary" />
                      <span>{item.label}</span>
                    </div>
                    <span className="text-[10px] font-mono text-muted-foreground">{item.to}</span>
                  </Command.Item>
                );
              })}
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
