import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Megaphone,
  MessageSquare,
  Palette,
  Scale,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { EmailAgreementsAndNoticesTab } from "../components/emails/EmailAgreementsAndNoticesTab";
import { PageHeaderBar, PanelCard } from "../components/layout/PagePrimitives";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Switch } from "@/shared/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { Textarea } from "@/shared/ui/textarea";
import {
  bootstrapWhatsAppTemplates,
  fetchOmniSettings,
  fetchOmniStats,
  fetchWhatsAppTemplates,
  sendTestPush,
  updateOmniSettings,
} from "../api/notifications";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { CampaignsTab, TemplateStudioTab } from "./-email-studio-campaigns";

export const Route = createFileRoute("/notifications/settings")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Messaging Templates, Agreements & Gateways",
      "Email templates, Partner & Rider legal agreements, WhatsApp API & SMS configuration."
    ),
  component: CommunicationsSettingsPage,
});

function CommunicationsSettingsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<
    "agreements" | "templates" | "gateways" | "campaigns"
  >("agreements");

  // Empty test push fields — zero hardcoded text
  const [testPhone, setTestPhone] = useState("");
  const [testToken, setTestToken] = useState("");
  const [testTitle, setTestTitle] = useState("");
  const [testBody, setTestBody] = useState("");

  const omniStatsQuery = useQuery({
    queryKey: ["admin", "omni-stats"],
    queryFn: fetchOmniStats,
  });
  const omniSettingsQuery = useQuery({
    queryKey: ["admin", "omni-settings"],
    queryFn: fetchOmniSettings,
  });
  const waTemplatesQuery = useQuery({
    queryKey: ["admin", "whatsapp-templates"],
    queryFn: fetchWhatsAppTemplates,
  });

  const updateOmniMutation = useMutation({
    mutationFn: updateOmniSettings,
    onSuccess: () => {
      toast.success("Gateway rule updated.");
      queryClient.invalidateQueries({ queryKey: ["admin", "omni-settings"] });
    },
    onError: () => toast.error("Failed to update gateway rule."),
  });

  const bootstrapWaMutation = useMutation({
    mutationFn: bootstrapWhatsAppTemplates,
    onSuccess: (res) => {
      if (!res.ok) {
        toast.error(res.error || "Meta WABA credentials missing on server.");
        return;
      }
      const okCount = res.results.filter((r) => r.ok).length;
      toast.success(`Synced ${okCount}/${res.results.length} Meta WABA templates.`);
      queryClient.invalidateQueries({ queryKey: ["admin", "whatsapp-templates"] });
    },
    onError: (err: any) => toast.error(err?.message || "Template sync failed."),
  });

  const testPushMutation = useMutation({
    mutationFn: sendTestPush,
    onSuccess: (res) => toast.success(res.message || "Test push dispatched."),
    onError: (err: any) => toast.error(err?.message || "Test push failed."),
  });

  return (
    <AdminShell
      title="Templates, Agreements & Gateways"
      subtitle="Legal agreements, HTML email layouts, WhatsApp WABA templates and SMS gateway controls"
    >
      <div className="space-y-5 pb-10">
        <PageHeaderBar
          eyebrow="MESSAGING SETTINGS"
          title="Templates, Legal Agreements & Gateways"
          actions={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                navigate({ to: "/notifications/$role", params: { role: "customer" } })
              }
              className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
            >
              <ArrowLeft className="size-3.5 mr-1.5" />
              Back to Messaging Desk
            </Button>
          }
        />

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as any)}
          className="space-y-4"
        >
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-lg border border-[#e5e5e5] bg-white p-1">
            <TabsTrigger value="agreements" className="text-xs font-medium px-3 py-1.5">
              <Scale className="size-3.5 mr-1.5" />
              Partner &amp; Rider Agreements
            </TabsTrigger>
            <TabsTrigger value="templates" className="text-xs font-medium px-3 py-1.5">
              <Palette className="size-3.5 mr-1.5" />
              Email HTML Templates
            </TabsTrigger>
            <TabsTrigger value="gateways" className="text-xs font-medium px-3 py-1.5">
              <MessageSquare className="size-3.5 mr-1.5" />
              WhatsApp, SMS &amp; FCM Gateways
            </TabsTrigger>
            <TabsTrigger value="campaigns" className="text-xs font-medium px-3 py-1.5">
              <Megaphone className="size-3.5 mr-1.5" />
              Batch Campaigns
            </TabsTrigger>
          </TabsList>

          <TabsContent value="agreements">
            <EmailAgreementsAndNoticesTab
              onSendNoticeEmail={(prefill) => {
                void navigate({
                  to: "/notifications/$role",
                  params: { role: prefill.role },
                  search: { channel: "email" },
                });
              }}
            />
          </TabsContent>

          <TabsContent value="templates">
            <TemplateStudioTab />
          </TabsContent>

          <TabsContent value="gateways" className="space-y-5">
            <PanelCard
              title="Auto-Trigger Switches"
              actions={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={bootstrapWaMutation.isPending}
                  onClick={() => bootstrapWaMutation.mutate()}
                  className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
                >
                  Sync Meta WABA Templates ({waTemplatesQuery.data?.recommended?.length ?? 0})
                </Button>
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {[
                  {
                    key: "whatsappEnabled",
                    label: "WhatsApp Cloud API",
                    desc: `${omniStatsQuery.data?.whatsapp.total ?? 0} total dispatched`,
                    val: omniSettingsQuery.data?.omniChannel.whatsappEnabled ?? true,
                  },
                  {
                    key: "smsEnabled",
                    label: "Indian Rapid SMS",
                    desc: `${omniStatsQuery.data?.sms.total ?? 0} total dispatched`,
                    val: omniSettingsQuery.data?.omniChannel.smsEnabled ?? true,
                  },
                  {
                    key: "clothesInspectedWhatsapp",
                    label: "Garment Inspection Alerts",
                    desc: "Auto WhatsApp after hub inspection",
                    val: omniSettingsQuery.data?.omniChannel.clothesInspectedWhatsapp ?? true,
                  },
                  {
                    key: "deliveryOtpSms",
                    label: "Delivery OTP SMS",
                    desc: "High-priority OTP dispatch",
                    val: omniSettingsQuery.data?.omniChannel.deliveryOtpSms ?? true,
                  },
                ].map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3"
                  >
                    <div>
                      <p className="font-semibold text-[#171717]">{item.label}</p>
                      <p className="text-[11px] text-[#717680]">{item.desc}</p>
                    </div>
                    <Switch
                      checked={item.val}
                      onCheckedChange={(checked) =>
                        updateOmniMutation.mutate({ [item.key]: checked } as any)
                      }
                    />
                  </div>
                ))}
              </div>
            </PanelCard>

            <PanelCard
              title="Direct FCM Device Diagnostic Push"
              icon={<Smartphone className="size-4 text-[#286cf0]" />}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <Label className="text-xs font-medium">User Phone (10 digits)</Label>
                  <Input
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    placeholder="Enter user mobile number..."
                    className="mt-1 h-8 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium">Or Direct FCM Token</Label>
                  <Input
                    value={testToken}
                    onChange={(e) => setTestToken(e.target.value)}
                    placeholder="Paste FCM token..."
                    className="mt-1 h-8 border-[#d5d7da] bg-white font-mono text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium">Test Push Title *</Label>
                  <Input
                    value={testTitle}
                    onChange={(e) => setTestTitle(e.target.value)}
                    placeholder="Type test title..."
                    className="mt-1 h-8 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium">Test Push Message *</Label>
                  <Textarea
                    rows={2}
                    value={testBody}
                    onChange={(e) => setTestBody(e.target.value)}
                    placeholder="Type test notification body..."
                    className="mt-1 border-[#d5d7da] bg-white text-xs"
                  />
                </div>
              </div>
              <div className="mt-3 flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    testPushMutation.isPending || !testTitle.trim() || !testBody.trim()
                  }
                  onClick={() =>
                    testPushMutation.mutate({
                      ...(testPhone.trim() ? { phone: testPhone.trim() } : {}),
                      ...(testToken.trim() ? { fcmToken: testToken.trim() } : {}),
                      title: testTitle.trim(),
                      body: testBody.trim(),
                    })
                  }
                  className="h-8 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs"
                >
                  Send Diagnostic Push
                </Button>
              </div>
            </PanelCard>
          </TabsContent>

          <TabsContent value="campaigns">
            <CampaignsTab />
          </TabsContent>
        </Tabs>
      </div>
    </AdminShell>
  );
}

