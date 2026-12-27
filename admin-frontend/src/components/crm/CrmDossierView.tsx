import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Award,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  FileText,
  History,
  Landmark,
  LifeBuoy,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Star,
  Tag,
  Trash2,
  Truck,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Textarea } from "@/shared/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import {
  addCrmNote,
  deleteCrmNote,
  executeDpdpErasure,
  fetchCrmDeepProfile,
  fetchCrmNotes,
  fetchCrmTimeline,
  revokeCrmSessions,
  updateCrmProfile,
  updateCrmTags,
  type CrmEntityType,
} from "../../api/crm";
import { adminRoutes } from "../../navigation/admin-routes";
import { formatCaptainId, formatPartnerId } from "../../lib/format-ids";
import {
  exportCrmProfilePdf,
  exportCsvData,
  exportRawJsonData,
} from "../../lib/crm-pdf-export";
import { CrmGlobalEditPanel } from "./CrmGlobalEditPanel";
import { CrmInterventionDialogs } from "./CrmInterventionDialogs";

export function CrmDossierView({
  entityType,
  entityId,
  onBack,
}: {
  entityType: CrmEntityType;
  entityId: string;
  onBack: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const profileQuery = useQuery({
    queryKey: ["crm-profile", entityType, entityId],
    queryFn: () => fetchCrmDeepProfile(entityType, entityId),
  });

  const notesQuery = useQuery({
    queryKey: ["crm-notes", entityType, entityId],
    queryFn: () => fetchCrmNotes(entityType, entityId),
  });

  const timelineQuery = useQuery({
    queryKey: ["crm-timeline", entityType, entityId],
    queryFn: () => fetchCrmTimeline(entityType, entityId),
  });

  const profile = profileQuery.data?.profile || {};
  const isCust = entityType === "customer";
  const isRider = entityType === "rider";
  const isPartner = entityType === "partner";

  const personal = profile["personalDetails"] || profile["personal"] || {};
  const bank = profile["bankDetails"] || profile["bank"] || profile["payouts"] || {};
  const vehicle = profile["vehicleDetails"] || profile["vehicle"] || {};
  const header = profile["header"] || {};
  const overview = profile["overview"] || {};
  const sessions = profile["sessionsSummary"] || {};
  const dpdp = profile["dpdp"] || {};

  const documents = Array.isArray(profile["documentsList"])
    ? profile["documentsList"]
    : Array.isArray(profile["kyc"]?.documents)
    ? profile["kyc"].documents
    : [];

  const orders = Array.isArray(profile["ordersList"])
    ? profile["ordersList"]
    : Array.isArray(profile["tripsList"])
    ? profile["tripsList"]
    : Array.isArray(profile["orders"])
    ? profile["orders"]
    : [];

  const addresses = Array.isArray(profile["addresses"]) ? profile["addresses"] : [];
  const tickets = Array.isArray(profile["supportTickets"]) ? profile["supportTickets"] : [];
  const reviews = Array.isArray(profile["reviewsList"]) ? profile["reviewsList"] : [];

  const pName =
    header.businessName ||
    profile["fullName"] ||
    profile["name"] ||
    personal.fullName ||
    profile["display_name"] ||
    entityId;
  const pPhone = header.phone || profile["phone"] || personal.phone || "—";
  const pEmail = header.email || profile["email"] || personal.email || "—";
  const pCity = header.city || profile["city"] || personal.city || "—";
  const pState = profile["state"] || personal.state || "Uttar Pradesh";
  const rawId = profile["canonicalId"] || profile["rawId"] || profile["id"] || entityId;
  const pId = isRider
    ? formatCaptainId(profile["code"] || rawId)
    : isPartner
    ? formatPartnerId(profile["code"] || rawId)
    : rawId;
  const liveStatus = String(header.status || profile["status"] || profile["liveState"] || "Active");
  const liveWalletBalance = Number(profile["wallet"] || 0);
  const liveLoyaltyPoints = Number(profile["loyaltyPoints"] || 0);

  const [tagsList, setTagsList] = useState<string[]>([]);
  const [newTagInput, setNewTagInput] = useState("");
  const [isAddingTag, setIsAddingTag] = useState(false);

  const [activeTab, setActiveTab] = useState("orders");
  const [activeModal, setActiveModal] = useState<null | "wallet" | "loyalty" | "comm" | "status" | "kyc">(null);

  const [noteText, setNoteText] = useState("");
  const [notePriority, setNotePriority] = useState<"normal" | "high" | "urgent">("normal");
  const [noteCategory, setNoteCategory] = useState("General");
  const [noteFollowUp, setNoteFollowUp] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const [newAddrLine, setNewAddrLine] = useState("");
  const [newAddrCity, setNewAddrCity] = useState("Kasganj");
  const [newAddrPin, setNewAddrPin] = useState("");

  useEffect(() => {
    const rawTags = header.tags || profile["tags"];
    setTagsList(Array.isArray(rawTags) && rawTags.length > 0 ? rawTags : []);
  }, [entityId, profileQuery.dataUpdatedAt]);

  const refreshAll = () => {
    void profileQuery.refetch();
    void notesQuery.refetch();
    void timelineQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ["crm-search"] });
    void queryClient.invalidateQueries({ queryKey: ["crm-geo-pulse"] });
  };

  const handleAddTag = async () => {
    const clean = newTagInput.trim();
    if (!clean) return;
    if (tagsList.includes(clean)) {
      setIsAddingTag(false);
      return;
    }
    const updated = [...tagsList, clean];
    setTagsList(updated);
    setNewTagInput("");
    setIsAddingTag(false);
    try {
      await updateCrmTags(entityType, rawId, updated);
      toast.success(`Tag '${clean}' synced.`);
    } catch {
      toast.error("Failed to sync tag.");
    }
  };

  const handleRemoveTag = async (tag: string) => {
    const updated = tagsList.filter((t) => t !== tag);
    setTagsList(updated);
    try {
      await updateCrmTags(entityType, rawId, updated);
    } catch {}
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    setSavingNote(true);
    try {
      await addCrmNote(entityType, rawId, {
        note: noteText.trim(),
        priority: notePriority,
        category: noteCategory,
        ...(noteFollowUp ? { followUpDate: noteFollowUp } : {}),
      });
      setNoteText("");
      setNoteFollowUp("");
      toast.success("Note saved & synced.");
      refreshAll();
    } catch {
      toast.error("Failed to save note.");
    } finally {
      setSavingNote(false);
    }
  };

  const handleRevokeSessions = async () => {
    try {
      await revokeCrmSessions(entityType, rawId);
      toast.success("All active sessions revoked & FCM tokens cleared.");
      refreshAll();
    } catch {
      toast.error("Failed to revoke sessions.");
    }
  };

  const handleDpdpErase = async () => {
    if (
      !window.confirm(
        `Execute DPDP Section 12 Statutory Erasure for ${pName}? Personal identifiers, addresses & sessions will be anonymized while retaining GST financial invoice references.`
      )
    ) {
      return;
    }
    try {
      await executeDpdpErasure(entityType, rawId, "DPDP Section 12 Admin Erasure");
      toast.success("DPDP Statutory Erasure completed and logged.");
      refreshAll();
    } catch (e: any) {
      toast.error(e?.message || "Erasure failed.");
    }
  };

  const handleAddAddress = async () => {
    if (!newAddrLine.trim()) return;
    try {
      await updateCrmProfile("customer", rawId, {
        newAddress: {
          type: "Saved",
          fullAddress: newAddrLine.trim(),
          city: newAddrCity.trim() || pCity,
          pincode: newAddrPin.trim(),
          isDefault: addresses.length === 0,
        },
        auditReason: "Customer address added via CRM 360",
      });
      setNewAddrLine("");
      setNewAddrPin("");
      toast.success("Address added & synced to Customer App!");
      refreshAll();
    } catch {
      toast.error("Could not add address.");
    }
  };

  if (profileQuery.isLoading && !profileQuery.data) {
    return (
      <div className="min-h-[420px] flex flex-col items-center justify-center gap-3">
        <RefreshCw className="size-8 animate-spin text-primary" />
        <p className="text-xs font-bold text-muted-foreground">
          Loading 360° Dossier for #{entityId}...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-12">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-2xs">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={onBack} className="h-9 text-xs font-bold">
            <ArrowLeft className="size-3.5 mr-1.5" /> Back to CRM
          </Button>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              CRM 360° Dossier · {entityType} · #{pId}
            </p>
            <h1 className="text-lg font-black text-foreground">{pName}</h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(isPartner || isRider) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void navigate({
                  to: "/finance-engine" as any,
                  search: { tab: "settlements" } as any,
                })
              }
              className="h-8 text-xs font-bold"
            >
              <Landmark className="size-3.5 mr-1" /> Settle in Finance
            </Button>
          )}
          <Button
            size="sm"
            onClick={() =>
              exportCrmProfilePdf(entityType, {
                ...profile,
                pName,
                pId,
                pPhone,
                pEmail,
                pCity,
                pState,
                rawId,
                bank,
                vehicle,
                personal,
                documents,
                orders,
                addresses,
                timelineData: timelineQuery.data || [],
                liveStatus,
                liveWalletBalance,
                tagsList,
              })
            }
            className="h-8 text-xs font-bold"
          >
            <Download className="size-3.5 mr-1" /> PDF Dossier
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => exportRawJsonData(`${pName}_${entityType}`, profile)}
            className="h-8 text-xs font-bold"
          >
            <FileJson className="size-3.5 mr-1" /> JSON
          </Button>
          {orders.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => exportCsvData(`${pName}_orders`, orders)}
              className="h-8 text-xs font-bold"
            >
              <FileSpreadsheet className="size-3.5 mr-1" /> CSV
            </Button>
          )}
        </div>
      </div>

      {/* Overview Header Card */}
      <div className="rounded-2xl border border-border bg-background p-5 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-3.5">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground text-lg font-black">
              {String(pName).slice(0, 2).toUpperCase()}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-black text-foreground">{pName}</h2>
                <span className="rounded-lg border border-border bg-card px-2 py-0.5 text-[10px] font-bold uppercase text-foreground">
                  {entityType}
                </span>
                <span className="rounded-full border border-primary/30 bg-accent px-2.5 py-0.5 text-[10px] font-bold text-accent-foreground">
                  {liveStatus}
                </span>
              </div>
              <p className="text-xs text-muted-foreground font-mono mt-0.5">
                UID: {pId} · {pCity}, {pState}
                {isPartner && header.usesOwnRiders ? " · Own Fleet" : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(pPhone);
                toast.success("Phone copied");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 font-bold hover:bg-accent cursor-pointer"
            >
              <Phone className="size-3.5 text-primary" /> {pPhone} <Copy className="size-3 text-muted-foreground" />
            </button>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(pEmail);
                toast.success("Email copied");
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 font-bold hover:bg-accent cursor-pointer"
            >
              <Mail className="size-3.5 text-primary" /> {pEmail} <Copy className="size-3 text-muted-foreground" />
            </button>
          </div>
        </div>

        {/* 4 Metric Tiles */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-[10px] font-bold uppercase text-muted-foreground">
              {isCust ? "Orders Placed" : isRider ? "Trips Completed" : "Orders Fulfilled"}
            </p>
            <p className="mt-1 text-xl font-black tabular-nums text-foreground">
              {Number(
                overview.totalOrders ||
                  overview.completedOrders ||
                  profile["trips"] ||
                  orders.length ||
                  0
              )}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-[10px] font-bold uppercase text-muted-foreground">
              {isCust ? "Lifetime Spend" : isRider ? "Earnings" : "Merchant GMV"}
            </p>
            <p className="mt-1 text-xl font-black tabular-nums text-foreground">
              ₹
              {Math.round(
                Number(
                  overview.totalSpent ||
                    overview.revenue ||
                    profile["totalEarnings"] ||
                    profile["spend"] ||
                    0
                )
              ).toLocaleString("en-IN")}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-[10px] font-bold uppercase text-muted-foreground">
              {isRider ? "COD Cash Float" : "Wallet Balance"}
            </p>
            <p className="mt-1 text-xl font-black tabular-nums text-foreground">
              ₹
              {Math.round(
                isRider ? Number(profile["codCash"] || 0) : liveWalletBalance
              ).toLocaleString("en-IN")}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-[10px] font-bold uppercase text-muted-foreground">
              {isCust ? "Loyalty Points" : "Rating / KYC"}
            </p>
            <p className="mt-1 text-xl font-black tabular-nums text-foreground">
              {isCust
                ? `${liveLoyaltyPoints} pts`
                : `${Number(overview.rating || profile["rating"] || 5.0).toFixed(1)}★ · ${
                    header.kycStatus || profile["kycStatus"] || "Pending"
                  }`}
            </p>
          </div>
        </div>
      </div>

      {/* Operational Interventions & Tags Bar */}
      <div className="rounded-2xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-muted-foreground mr-1">
            <Tag className="size-3 text-primary" /> Tags:
          </span>
          {tagsList.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-0.5 text-xs font-semibold"
            >
              {t}
              <button type="button" onClick={() => void handleRemoveTag(t)} className="hover:text-destructive cursor-pointer">
                <X className="size-3" />
              </button>
            </span>
          ))}
          {isAddingTag ? (
            <div className="flex items-center gap-1">
              <Input
                value={newTagInput}
                onChange={(e) => setNewTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleAddTag();
                  if (e.key === "Escape") setIsAddingTag(false);
                }}
                placeholder="Tag..."
                className="h-7 w-24 text-xs"
              />
              <Button size="sm" onClick={() => void handleAddTag()} className="h-7 px-2 text-xs">
                Add
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsAddingTag(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-0.5 text-xs font-bold hover:bg-accent cursor-pointer"
            >
              <Plus className="size-3" /> Add Tag
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setActiveTab("edit")} className="h-8 text-xs font-bold">
            <Edit3 className="size-3.5 mr-1 text-primary" /> Edit Globally
          </Button>
          <Button size="sm" onClick={() => setActiveModal("wallet")} className="h-8 text-xs font-bold">
            <Wallet className="size-3.5 mr-1" /> Wallet
          </Button>
          {isCust && (
            <Button size="sm" variant="outline" onClick={() => setActiveModal("loyalty")} className="h-8 text-xs font-bold">
              <Award className="size-3.5 mr-1 text-primary" /> Loyalty
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setActiveModal("comm")} className="h-8 text-xs font-bold">
            <MessageSquare className="size-3.5 mr-1 text-primary" /> Outreach
          </Button>
          {(isPartner || isRider) && (
            <Button size="sm" variant="outline" onClick={() => setActiveModal("kyc")} className="h-8 text-xs font-bold">
              <ShieldCheck className="size-3.5 mr-1 text-primary" /> Review KYC
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setActiveModal("status")} className="h-8 text-xs font-bold">
            <Shield className="size-3.5 mr-1 text-primary" /> Status ({liveStatus})
          </Button>
        </div>
      </div>

      {/* Deep Dossier Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="bg-card border border-border p-1 rounded-2xl h-auto flex flex-wrap gap-1">
          <TabsTrigger value="orders" className="rounded-xl px-3 py-1.5 text-xs font-bold">
            <ShoppingBag className="size-3.5 mr-1 inline" /> Orders ({orders.length})
          </TabsTrigger>
          <TabsTrigger value="edit" className="rounded-xl px-3 py-1.5 text-xs font-bold">
            <Edit3 className="size-3.5 mr-1 inline" /> Edit Profile &amp; Rules
          </TabsTrigger>
          <TabsTrigger value="timeline" className="rounded-xl px-3 py-1.5 text-xs font-bold">
            <History className="size-3.5 mr-1 inline" /> Timeline ({(timelineQuery.data || []).length})
          </TabsTrigger>
          <TabsTrigger value="notes" className="rounded-xl px-3 py-1.5 text-xs font-bold">
            <FileText className="size-3.5 mr-1 inline" /> Notes ({(notesQuery.data || []).length})
          </TabsTrigger>
          <TabsTrigger value="banking" className="rounded-xl px-3 py-1.5 text-xs font-bold">
            <Landmark className="size-3.5 mr-1 inline" /> Banking &amp; Payouts
          </TabsTrigger>
          {(isRider || isPartner) && (
            <TabsTrigger value="kyc" className="rounded-xl px-3 py-1.5 text-xs font-bold">
              <ShieldCheck className="size-3.5 mr-1 inline" /> KYC Docs ({documents.length})
            </TabsTrigger>
          )}
          {isCust && (
            <TabsTrigger value="addresses" className="rounded-xl px-3 py-1.5 text-xs font-bold">
              <MapPin className="size-3.5 mr-1 inline" /> Addresses ({addresses.length})
            </TabsTrigger>
          )}
          <TabsTrigger value="support" className="rounded-xl px-3 py-1.5 text-xs font-bold">
            <LifeBuoy className="size-3.5 mr-1 inline" /> Tickets &amp; Reviews ({tickets.length + reviews.length})
          </TabsTrigger>
          <TabsTrigger value="security" className="rounded-xl px-3 py-1.5 text-xs font-bold">
            <Smartphone className="size-3.5 mr-1 inline" /> Sessions &amp; DPDP
          </TabsTrigger>
        </TabsList>

        <TabsContent value="orders">
          <div className="rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
            {orders.length === 0 ? (
              <div className="p-10 text-center text-xs text-muted-foreground">No orders found.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-card text-muted-foreground font-bold uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-4">Order</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Service</th>
                      <th className="py-2.5 px-3">Counterparty</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-4 text-right">Order 360°</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {orders.map((o: any, i: number) => {
                      const code = String(o.orderCode || o.code || o.orderId || o.id || "");
                      return (
                        <tr key={code || i} className="hover:bg-card">
                          <td className="py-2.5 px-4 font-mono font-bold">#{code}</td>
                          <td className="py-2.5 px-3 text-muted-foreground">
                            {String(o.createdAt || o.placedAt || o.date || "—").slice(0, 16).replace("T", " ")}
                          </td>
                          <td className="py-2.5 px-3 font-semibold">{o.services || o.serviceLabel || o.service || "Laundry"}</td>
                          <td className="py-2.5 px-3">{o.customerName || o.customer || o.partner || "—"}</td>
                          <td className="py-2.5 px-3 text-right font-black tabular-nums">
                            ₹{Number(o.totalAmount ?? o.amount ?? o.earning ?? 0).toLocaleString("en-IN")}
                          </td>
                          <td className="py-2.5 px-3 uppercase text-[10px] font-bold">{o.status || "Placed"}</td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                void navigate({
                                  to: adminRoutes.orders,
                                  search: { inspect: code } as any,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-accent cursor-pointer"
                            >
                              Inspect <ExternalLink className="size-3" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="edit">
          <CrmGlobalEditPanel
            entityType={entityType}
            entityId={rawId}
            profile={profile}
            onSaved={refreshAll}
          />
        </TabsContent>

        <TabsContent value="timeline">
          <div className="rounded-2xl border border-border bg-background p-5 space-y-3 shadow-2xs">
            {(timelineQuery.data || []).length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">No events logged yet.</div>
            ) : (
              (timelineQuery.data || []).map((item) => (
                <div key={item.id} className="rounded-xl border border-border bg-card p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <p className="text-xs font-black text-foreground">{item.title}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{item.description}</p>
                  </div>
                  <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                    {String(item.timestamp || "").slice(0, 19).replace("T", " ")}
                  </span>
                </div>
              ))
            )}
          </div>
        </TabsContent>

        <TabsContent value="notes">
          <div className="rounded-2xl border border-border bg-background p-5 space-y-4 shadow-2xs">
            <form onSubmit={handleAddNote} className="space-y-3 rounded-xl border border-border bg-card p-4">
              <Textarea
                rows={3}
                placeholder="Write internal staff note (never shown to customer/partner)..."
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-2 justify-between">
                <div className="flex flex-wrap gap-2 text-xs">
                  <select
                    value={notePriority}
                    onChange={(e) => setNotePriority(e.target.value as any)}
                    className="h-8 rounded-lg border border-input bg-background px-2 font-bold"
                  >
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                  <select
                    value={noteCategory}
                    onChange={(e) => setNoteCategory(e.target.value)}
                    className="h-8 rounded-lg border border-input bg-background px-2 font-bold"
                  >
                    <option value="General">General</option>
                    <option value="Complaint">Complaint</option>
                    <option value="Payment">Payment</option>
                    <option value="Delivery">Delivery</option>
                  </select>
                  <Input
                    type="date"
                    value={noteFollowUp}
                    onChange={(e) => setNoteFollowUp(e.target.value)}
                    className="h-8 w-36 text-xs"
                  />
                </div>
                <Button type="submit" size="sm" disabled={savingNote || !noteText.trim()}>
                  <Plus className="size-3.5 mr-1" /> Save Note
                </Button>
              </div>
            </form>

            <div className="space-y-2.5">
              {(notesQuery.data || []).length === 0 ? (
                <div className="py-6 text-center text-xs text-muted-foreground">No staff notes yet.</div>
              ) : (
                (notesQuery.data || []).map((n) => (
                  <div key={n.id} className="rounded-xl border border-border bg-card p-3.5 flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-[10px] font-bold uppercase text-muted-foreground">
                        <span>{n.priority}</span>
                        <span>· {n.category}</span>
                        {n.followUpDate && <span>· Due {n.followUpDate}</span>}
                      </div>
                      <p className="text-xs font-medium text-foreground">{n.note}</p>
                      <p className="text-[10px] text-muted-foreground">By {n.author} · {String(n.createdAt).slice(0, 16).replace("T", " ")}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteCrmNote(n.id).then(refreshAll)}
                      className="text-muted-foreground hover:text-destructive p-1 cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="banking">
          <div className="rounded-2xl border border-border bg-background p-5 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs shadow-2xs">
            {[
              { label: "Bank Name", val: bank.bankName || profile["bankName"] || "Not Linked" },
              { label: "Account Number", val: bank.accountNumber || profile["accountNumber"] || "—" },
              { label: "IFSC Code", val: bank.ifsc || profile["ifsc"] || "—" },
              { label: "UPI VPA", val: bank.upiId || profile["upiId"] || "—" },
            ].map((b) => (
              <div key={b.label} className="rounded-xl border border-border bg-card p-4">
                <p className="text-[10px] font-bold uppercase text-muted-foreground">{b.label}</p>
                <p className="mt-1 text-sm font-black font-mono text-foreground">{b.val}</p>
              </div>
            ))}
          </div>
        </TabsContent>

        {(isRider || isPartner) && (
          <TabsContent value="kyc">
            <div className="rounded-2xl border border-border bg-background p-5 grid grid-cols-1 md:grid-cols-3 gap-3 shadow-2xs">
              {documents.length === 0 ? (
                <div className="col-span-full py-8 text-center text-xs text-muted-foreground">
                  No uploaded KYC documents found.
                </div>
              ) : (
                documents.map((doc: any, i: number) => (
                  <div key={i} className="rounded-xl border border-border bg-card p-4 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-foreground">{doc.name || doc.type}</span>
                        <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-bold">
                          {doc.status || "Submitted"}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-muted-foreground mt-1">
                        {doc.documentNumber || doc.type}
                      </p>
                    </div>
                    {doc.documentUrl ? (
                      <a
                        href={doc.documentUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                      >
                        View Document <ExternalLink className="size-3" />
                      </a>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">No image URL</span>
                    )}
                  </div>
                ))
              )}
            </div>
          </TabsContent>
        )}

        {isCust && (
          <TabsContent value="addresses">
            <div className="rounded-2xl border border-border bg-background p-5 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
                <Input
                  value={newAddrLine}
                  onChange={(e) => setNewAddrLine(e.target.value)}
                  placeholder="Add customer street address..."
                  className="flex-1 min-w-[200px] h-8 text-xs"
                />
                <Input
                  value={newAddrCity}
                  onChange={(e) => setNewAddrCity(e.target.value)}
                  placeholder="City"
                  className="w-28 h-8 text-xs"
                />
                <Input
                  value={newAddrPin}
                  onChange={(e) => setNewAddrPin(e.target.value)}
                  placeholder="Pincode"
                  className="w-24 h-8 text-xs font-mono"
                />
                <Button size="sm" onClick={() => void handleAddAddress()} className="h-8 text-xs font-bold">
                  <Plus className="size-3.5 mr-1" /> Add Address
                </Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {addresses.length === 0 ? (
                  <p className="text-xs text-muted-foreground col-span-full py-4 text-center">No saved addresses.</p>
                ) : (
                  addresses.map((a: any, i: number) => (
                    <div key={a.id || i} className="rounded-xl border border-border bg-card p-3.5 text-xs space-y-1">
                      <div className="flex items-center justify-between font-bold">
                        <span>{a.type || "Address"}</span>
                        {a.isDefault ? (
                          <span className="rounded bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-foreground">DEFAULT</span>
                        ) : a.id ? (
                          <button
                            type="button"
                            onClick={() =>
                              void updateCrmProfile("customer", rawId, { setDefaultAddressId: a.id }).then(refreshAll)
                            }
                            className="text-[10px] font-bold text-primary hover:underline cursor-pointer"
                          >
                            Set Default
                          </button>
                        ) : null}
                      </div>
                      <p className="text-muted-foreground">{a.fullAddress || a.addressLine}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {a.city || pCity} {a.pincode ? `· ${a.pincode}` : ""}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </TabsContent>
        )}

        <TabsContent value="support">
          <div className="rounded-2xl border border-border bg-background p-5 grid grid-cols-1 md:grid-cols-2 gap-4 shadow-2xs">
            <div className="space-y-2">
              <h4 className="text-xs font-black uppercase text-foreground">Support Tickets ({tickets.length})</h4>
              {tickets.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4">No support tickets logged.</p>
              ) : (
                tickets.map((tk: any, i: number) => (
                  <div key={tk.id || tk._id || i} className="rounded-xl border border-border bg-card p-3 text-xs">
                    <div className="flex justify-between font-bold">
                      <span>{tk.subject || "Ticket"}</span>
                      <span className="uppercase text-[10px]">{tk.status || "Open"}</span>
                    </div>
                    <p className="text-muted-foreground mt-1">{tk.message || tk.description || "—"}</p>
                  </div>
                ))
              )}
            </div>
            <div className="space-y-2">
              <h4 className="text-xs font-black uppercase text-foreground">Mutual Reviews ({reviews.length})</h4>
              {reviews.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4">No reviews submitted yet.</p>
              ) : (
                reviews.map((rv: any, i: number) => (
                  <div key={rv.id || rv._id || i} className="rounded-xl border border-border bg-card p-3 text-xs">
                    <div className="flex justify-between font-bold">
                      <span className="flex items-center gap-1">
                        <Star className="size-3 text-amber-500" /> {rv.rating || 5}★
                      </span>
                      <span className="text-[10px] text-muted-foreground">{String(rv.createdAt || "").slice(0, 10)}</span>
                    </div>
                    <p className="text-muted-foreground mt-1">{rv.comment || rv.review || "—"}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="security">
          <div className="space-y-4">
            <div className="rounded-2xl border border-border bg-background p-5 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-black text-foreground">Live Auth Sessions &amp; Device Tokens</h4>
                  <p className="text-xs text-muted-foreground">
                    Real session state synced with `users.active_session_id` &amp; `refresh_tokens`.
                  </p>
                </div>
                <Button size="sm" variant="destructive" onClick={() => void handleRevokeSessions()}>
                  <Lock className="size-3.5 mr-1" /> Revoke All Sessions
                </Button>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl border border-border bg-card p-3">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Session State</p>
                  <p className="mt-1 font-black text-foreground">{sessions.sessionState || "Unknown"}</p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Active Refresh Tokens</p>
                  <p className="mt-1 font-black text-foreground">{Number(sessions.activeRefreshTokens || 0)}</p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Push Devices (FCM)</p>
                  <p className="mt-1 font-black text-foreground">{Number(sessions.fcmDeviceCount || 0)}</p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Last Login</p>
                  <p className="mt-1 font-mono font-bold text-foreground">
                    {sessions.lastLoginAt ? String(sessions.lastLoginAt).slice(0, 16).replace("T", " ") : "—"}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-background p-5 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-black text-foreground flex items-center gap-1.5">
                    <UserCheck className="size-4 text-primary" /> DPDP Act 2023 Compliance &amp; Rights
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Section 11 Dossier Export &amp; Section 12 Statutory PII Erasure (GST invoice IDs retained).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      exportRawJsonData(`DPDP_${entityType}_${pId}`, {
                        principal: { id: pId, name: pName, phone: pPhone, email: pEmail, city: pCity },
                        dpdp,
                      })
                    }
                  >
                    <Download className="size-3.5 mr-1" /> Export Sec 11 JSON
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={Boolean(dpdp.dpdpErased)}
                    onClick={() => void handleDpdpErase()}
                  >
                    <Trash2 className="size-3.5 mr-1" />
                    {dpdp.dpdpErased ? "Already Anonymized" : "Execute Sec 12 Erasure"}
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-border bg-card p-3">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Nominee Name</p>
                  <p className="mt-1 font-bold text-foreground">{dpdp.nomineeName || "Not Nominated"}</p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Relationship</p>
                  <p className="mt-1 font-bold text-foreground">{dpdp.nomineeRelation || "—"}</p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3">
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Erasure Status</p>
                  <p className="mt-1 font-bold text-foreground">
                    {dpdp.dpdpErased ? `Anonymized (${String(dpdp.dpdpErasedAt || "").slice(0, 10)})` : "Active Consent"}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      <CrmInterventionDialogs
        entityType={entityType}
        entityId={rawId}
        entityName={pName}
        liveWalletBalance={liveWalletBalance}
        liveLoyaltyPoints={liveLoyaltyPoints}
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        onUpdated={refreshAll}
      />
    </div>
  );
}

