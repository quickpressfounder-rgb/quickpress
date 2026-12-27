import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Inbox, MessageSquare, Phone, RefreshCw, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { PanelCard } from "../layout/PagePrimitives";
import {
  deleteAdminLead,
  fetchUnifiedAdminLeads,
  updateAdminLead,
  type UnifiedLeadRecord,
} from "../../api/leads";
import {
  sendCrmCommunication,
  type CrmCommandDataset,
  type CrmEntityType,
} from "../../api/crm";

export function CrmRetentionLeadsTab({
  pulse,
  onOpenDossier,
}: {
  pulse: CrmCommandDataset | undefined;
  onOpenDossier: (entityType: CrmEntityType, id: string) => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [leadCat, setLeadCat] = useState("all");
  const [leadSearch, setLeadSearch] = useState("");
  const [sendingWinbackId, setSendingWinbackId] = useState<string | null>(null);

  const leadsQuery = useQuery({
    queryKey: ["admin", "crm", "leads", leadCat, leadSearch],
    queryFn: () =>
      fetchUnifiedAdminLeads({
        category: leadCat,
        status: "all",
        search: leadSearch,
      }),
    staleTime: 30000,
  });

  const handleQuickWinback = async (cust: Record<string, any>) => {
    const cid = String(cust["id"]);
    setSendingWinbackId(cid);
    try {
      const res = await sendCrmCommunication({
        entityType: "customer",
        entityId: cid,
        channel: "whatsapp",
        title: "Miss You! Exclusive VIP20 Offer",
        message: `Hello ${cust["name"] || "Customer"}, we haven't seen a laundry pickup from you recently! Enjoy 20% off with code VIP20 on your next order.`,
        couponCode: "VIP20",
      });
      if (res.deliveryStatus === "failed") {
        toast.error(res.error || "Could not send WhatsApp win-back.");
      } else {
        toast.success(`Win-back WhatsApp + VIP20 sent to ${cust["name"]}!`);
      }
    } catch (e: any) {
      toast.error(e?.message || "Failed to send win-back offer.");
    } finally {
      setSendingWinbackId(null);
    }
  };

  const handleLeadStatusChange = async (lead: UnifiedLeadRecord, nextStatus: string) => {
    try {
      await updateAdminLead(lead.sourceCollection, lead.id, { status: nextStatus });
      toast.success(`Lead updated to ${nextStatus}`);
      void queryClient.invalidateQueries({ queryKey: ["admin", "crm", "leads"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "leads"] });
    } catch {
      toast.error("Failed to update lead status");
    }
  };

  const handleDeleteLead = async (lead: UnifiedLeadRecord) => {
    try {
      await deleteAdminLead(lead.sourceCollection, lead.id);
      toast.success("Lead deleted");
      void queryClient.invalidateQueries({ queryKey: ["admin", "crm", "leads"] });
    } catch {
      toast.error("Failed to delete lead");
    }
  };

  const churnList = pulse?.churnCustomers || [];
  const leads = leadsQuery.data?.leads || [];

  return (
    <div className="space-y-4">
      {/* 1. Automated Churn Win-Back Segment */}
      <PanelCard
        title="Dormant & Churn Win-Back Queue"
        description={`${churnList.length} customers inactive >= 14 days or zero-order signups`}
      >
        {churnList.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground">
            All customers in this scope ordered recently!
          </div>
        ) : (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-card text-muted-foreground font-bold uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-4">Customer</th>
                  <th className="py-2.5 px-3">Phone</th>
                  <th className="py-2.5 px-3">City</th>
                  <th className="py-2.5 px-3 text-right">Orders</th>
                  <th className="py-2.5 px-3 text-right">Spend</th>
                  <th className="py-2.5 px-3">Dormant</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {churnList.slice(0, 25).map((c) => {
                  const cid = String(c["id"]);
                  const days = c["daysSinceLastActive"];
                  return (
                    <tr key={cid} className="hover:bg-card">
                      <td
                        onClick={() => onOpenDossier("customer", cid)}
                        className="py-2.5 px-4 font-bold text-foreground cursor-pointer hover:underline"
                      >
                        {String(c["name"] || "Customer")}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-muted-foreground">{String(c["phone"] || "—")}</td>
                      <td className="py-2.5 px-3 text-foreground">{String(c["city"] || "Kasganj")}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{Number(c["orders"] || 0)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-bold">
                        ₹{Math.round(Number(c["spend"] || 0)).toLocaleString("en-IN")}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          <AlertTriangle className="size-3" />
                          {days != null ? `${days}d ago` : "0 Orders"}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right space-x-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={sendingWinbackId === cid}
                          onClick={() => void handleQuickWinback(c)}
                          className="h-7 text-[11px] font-bold"
                        >
                          <Send className="size-3 mr-1 text-primary" />
                          {sendingWinbackId === cid ? "Sending..." : "WhatsApp VIP20"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onOpenDossier("customer", cid)}
                          className="h-7 text-[11px] font-bold"
                        >
                          360° →
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>

      {/* 2. Inbound Leads Queue Synced With /leads */}
      <PanelCard
        title="Website & Partner Inbound Leads"
        description="Synchronized live with /leads — update status directly or follow up"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={leadCat}
              onChange={(e) => setLeadCat(e.target.value)}
              className="h-8 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
            >
              <option value="all">All Categories</option>
              <option value="partner_onboarding">Partner Onboarding</option>
              <option value="rider_onboarding">Captain Onboarding</option>
              <option value="b2b">B2B Enterprise</option>
              <option value="contact_support">Contact / Support</option>
              <option value="fraud_report">Fraud Reports</option>
              <option value="waitlist">Area Waitlist</option>
            </select>
            <input
              value={leadSearch}
              onChange={(e) => setLeadSearch(e.target.value)}
              placeholder="Search leads..."
              className="h-8 w-44 rounded-xl border border-input bg-background px-3 text-xs"
            />
            <Button size="sm" variant="outline" onClick={() => void leadsQuery.refetch()} className="h-8 text-xs font-bold">
              <RefreshCw className="size-3 mr-1" /> Sync
            </Button>
          </div>
        }
      >
        {leadsQuery.isLoading ? (
          <div className="py-8 text-center text-xs text-muted-foreground">Loading inbound leads...</div>
        ) : leads.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
            <Inbox className="size-6" />
            <span>No leads found in this filter.</span>
          </div>
        ) : (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-card text-muted-foreground font-bold uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-4">Applicant / Contact</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">City</th>
                  <th className="py-2.5 px-3">Subject / Inquiry</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {leads.slice(0, 30).map((lead) => (
                  <tr key={`${lead.sourceCollection}-${lead.id}`} className="hover:bg-card">
                    <td className="py-2.5 px-4">
                      <p className="font-bold text-foreground">{lead.fullName}</p>
                      <p className="text-[10px] font-mono text-muted-foreground flex items-center gap-1">
                        <Phone className="size-2.5" /> {lead.phone || lead.email}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-foreground">{lead.categoryLabel}</td>
                    <td className="py-2.5 px-3 text-muted-foreground">{lead.city || "—"}</td>
                    <td className="py-2.5 px-3 max-w-xs truncate text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="size-3 shrink-0" />
                        {lead.subject || lead.message || "—"}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={lead.status}
                        onChange={(e) => void handleLeadStatusChange(lead, e.target.value)}
                        className="h-7 rounded-lg border border-input bg-background px-2 text-[11px] font-bold"
                      >
                        <option value="new">New</option>
                        <option value="in_review">In Review</option>
                        <option value="contacted">Contacted</option>
                        <option value="converted">Converted</option>
                        <option value="resolved">Resolved</option>
                        <option value="closed">Closed</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void navigate({
                            to: "/leads/$sourceCollection/$leadId" as any,
                            params: {
                              sourceCollection: lead.sourceCollection,
                              leadId: lead.id,
                            } as any,
                          })
                        }
                        className="rounded-md border border-[#d5d7da] bg-white px-2 py-1 text-[11px] font-semibold text-[#286cf0] hover:bg-[#fafafa] cursor-pointer"
                      >
                        360° →
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLead(lead)}
                        className="p-1.5 text-muted-foreground hover:text-destructive cursor-pointer"
                        title="Delete lead"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>
    </div>
  );
}

