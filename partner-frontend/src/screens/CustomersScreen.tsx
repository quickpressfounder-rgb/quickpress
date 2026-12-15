import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Phone, Search, Users, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import { fetchPartnerCustomers, type PartnerCustomer } from "../api/partner/partner-customers-api";
import { PullToRefresh } from "../components/dashboard/PullToRefresh";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { useLanguage } from "../lib/i18n";
import { partnerRoutes } from "../navigation/partner-routes";

export function CustomersScreen() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [customers, setCustomers] = useState<PartnerCustomer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await fetchPartnerCustomers();
      setCustomers(data);
    } catch {
      toast.error(t("Failed to load customer list", "Failed to load customer list"));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.lastOrderCode.toLowerCase().includes(q),
    );
  }, [customers, query]);

  const totalSpent = useMemo(
    () => customers.reduce((sum, c) => sum + c.totalSpent, 0),
    [customers],
  );
  const repeatCount = useMemo(
    () => customers.filter((c) => c.totalOrders > 1).length,
    [customers],
  );

  return (
    <PartnerLayout
      activeTab="profile"
      title={t("Customers", "Customers")}
      subtitle={`${customers.length} ${t("total customers", "total customers")}`}
      searchQuery={query}
      onSearchChange={setQuery}
    >
      <div className="min-h-full bg-[#F6F7F9] pb-24 md:pb-12 text-zinc-950">
        {/* Sticky Clean Header */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md app-header-safe">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (window.history.length > 1) {
                    window.history.back();
                  } else {
                    void navigate({ to: partnerRoutes.profile });
                  }
                }}
                aria-label="Go back"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-900 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowLeft className="size-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-[15px] sm:text-base font-extrabold tracking-tight text-zinc-950 truncate">
                  {t("Customers", "Customers")}
                </h1>
                <p className="text-[11px] font-semibold text-zinc-500 tabular-nums truncate">
                  {customers.length} {t("customers served", "customers served")}
                </p>
              </div>
            </div>
          </div>
        </header>

        <div className="mx-auto w-full max-w-5xl px-4 py-4 sm:px-6 sm:py-6">
          <PullToRefresh onRefresh={load}>
            <div className="space-y-4">
              {/* Clean 3-Metric Summary Strip (No Decorative Badges) */}
              <div className="grid grid-cols-3 divide-x divide-zinc-100 rounded-[20px] border border-zinc-200/90 bg-white py-3.5 text-center">
                <div className="px-2">
                  <p className="text-[15px] sm:text-lg font-extrabold text-zinc-950 tabular-nums">
                    {customers.length}
                  </p>
                  <p className="mt-0.5 text-[10.5px] font-semibold text-zinc-500">
                    {t("Customers", "Customers")}
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[15px] sm:text-lg font-extrabold text-[#0055FF] tabular-nums">
                    {repeatCount}
                  </p>
                  <p className="mt-0.5 text-[10.5px] font-semibold text-zinc-500">
                    {t("Repeat", "Repeat")}
                  </p>
                </div>
                <div className="px-2">
                  <p className="text-[15px] sm:text-lg font-extrabold text-zinc-950 tabular-nums">
                    ₹{Math.round(totalSpent).toLocaleString("en-IN")}
                  </p>
                  <p className="mt-0.5 text-[10.5px] font-semibold text-zinc-500">
                    {t("Total Spend", "Total Spend")}
                  </p>
                </div>
              </div>

              {/* Clean Search Card */}
              <div className="rounded-[20px] border border-zinc-200/90 bg-white p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t(
                      "Search customer name, phone or order #...",
                      "Search customer name, phone or order #...",
                    )}
                    className="h-9.5 w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] pl-9 pr-8 text-xs font-medium text-zinc-950 placeholder:text-zinc-400 focus:border-[#0055FF] focus:bg-white focus:outline-none"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label="Clear search"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Content */}
              {isLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-20 animate-pulse rounded-[20px] border border-zinc-200/80 bg-white"
                    />
                  ))}
                </div>
              ) : filtered.length === 0 ? (
                <div className="rounded-[20px] border border-zinc-200/90 bg-white p-10 text-center space-y-2">
                  <Users className="mx-auto size-9 text-zinc-300" />
                  <h3 className="text-sm font-extrabold text-zinc-950">
                    {t("No customers found", "No customers found")}
                  </h3>
                  <p className="text-xs font-medium text-zinc-500">
                    {t(
                      "Customers will appear here when they place an order with your store.",
                      "Customers will appear here when they place an order with your store.",
                    )}
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden overflow-hidden rounded-[20px] border border-zinc-200/90 bg-white md:block">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-100 bg-[#F6F7F9]/70 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                        <tr>
                          <th className="px-5 py-3.5">{t("Customer", "Customer")}</th>
                          <th className="px-5 py-3.5">{t("Phone", "Phone")}</th>
                          <th className="px-5 py-3.5 text-center">{t("Orders", "Orders")}</th>
                          <th className="px-5 py-3.5 text-right">{t("Total Spend", "Total Spend")}</th>
                          <th className="px-5 py-3.5">{t("Last Order", "Last Order")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {filtered.map((customer) => {
                          const hasPhone = /\d{7,}/.test(customer.phone || "");
                          const targetOrderId = customer.lastOrderId || customer.lastOrderCode;
                          return (
                            <tr key={customer.id} className="transition-colors hover:bg-zinc-50/70">
                              <td className="px-5 py-3.5">
                                <div className="flex items-center gap-3">
                                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#DBE4FF] bg-[#F4F7FF] text-xs font-extrabold text-[#0055FF]">
                                    {(customer.name || "C").slice(0, 1).toUpperCase()}
                                  </div>
                                  <span className="font-bold text-zinc-950">{customer.name}</span>
                                </div>
                              </td>
                              <td className="px-5 py-3.5 font-mono font-semibold text-zinc-600">
                                {hasPhone ? (
                                  <a
                                    href={`tel:${customer.phone}`}
                                    className="inline-flex items-center gap-1.5 hover:text-[#0055FF] transition-colors"
                                  >
                                    <span>{customer.phone}</span>
                                  </a>
                                ) : (
                                  <span>—</span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-center font-bold text-[#0055FF] tabular-nums">
                                {customer.totalOrders}
                              </td>
                              <td className="px-5 py-3.5 text-right font-extrabold text-zinc-950 tabular-nums">
                                ₹{customer.totalSpent.toLocaleString("en-IN")}
                              </td>
                              <td className="px-5 py-3.5">
                                {targetOrderId ? (
                                  <Link
                                    to={partnerRoutes.orderDetails}
                                    params={{ orderId: targetOrderId }}
                                    className="font-bold text-[#0055FF] hover:underline tabular-nums"
                                  >
                                    {customer.lastOrderCode || targetOrderId}
                                  </Link>
                                ) : (
                                  <p className="font-bold text-zinc-950 tabular-nums">—</p>
                                )}
                                <p className="text-[10.5px] font-medium text-zinc-400 tabular-nums">
                                  {customer.lastOrderDate ? customer.lastOrderDate.slice(0, 10) : "Recent"}
                                </p>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="overflow-hidden rounded-[20px] border border-zinc-200/90 bg-white divide-y divide-zinc-100 md:hidden">
                    {filtered.map((customer) => {
                      const hasPhone = /\d{7,}/.test(customer.phone || "");
                      const targetOrderId = customer.lastOrderId || customer.lastOrderCode;
                      return (
                        <div key={customer.id} className="p-4 space-y-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#DBE4FF] bg-[#F4F7FF] text-sm font-extrabold text-[#0055FF]">
                                {(customer.name || "C").slice(0, 1).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-[13.5px] font-extrabold text-zinc-950">
                                  {customer.name}
                                </p>
                                <p className="font-mono text-[11.5px] font-semibold text-zinc-500">
                                  {hasPhone ? customer.phone : t("Phone unavailable", "Phone unavailable")}
                                </p>
                              </div>
                            </div>
                            {hasPhone && (
                              <a
                                href={`tel:${customer.phone}`}
                                aria-label={`Call ${customer.name}`}
                                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-800 hover:bg-[#F4F7FF] hover:text-[#0055FF] transition-colors"
                              >
                                <Phone className="size-4" />
                              </a>
                            )}
                          </div>

                          <div className="flex items-center justify-between text-[11.5px] tabular-nums">
                            <div className="flex items-center gap-1 font-semibold text-zinc-500">
                              <span>
                                {customer.totalOrders}{" "}
                                {customer.totalOrders === 1 ? t("order", "order") : t("orders", "orders")}
                              </span>
                              {targetOrderId ? (
                                <>
                                  <span>·</span>
                                  <Link
                                    to={partnerRoutes.orderDetails}
                                    params={{ orderId: targetOrderId }}
                                    className="font-bold text-[#0055FF] hover:underline"
                                  >
                                    {customer.lastOrderCode || targetOrderId}
                                  </Link>
                                </>
                              ) : null}
                            </div>
                            <span className="font-extrabold text-zinc-950">
                              ₹{customer.totalSpent.toLocaleString("en-IN")}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </PullToRefresh>
        </div>
      </div>
      <Toaster />
    </PartnerLayout>
  );
}
