import { createFileRoute } from "@tanstack/react-router";

import { requirePartnerAuth } from "../lib/auth-guard";
import { PartnerKycScreen, type KycTabKey } from "../screens/PartnerKycScreen";

export const Route = createFileRoute("/kyc")({
  beforeLoad: requirePartnerAuth,
  validateSearch: (search: Record<string, unknown>): { tab?: KycTabKey } => {
    const raw = typeof search["tab"] === "string" ? search["tab"] : undefined;
    if (raw === "documents" || raw === "update" || raw === "history") {
      return { tab: raw };
    }
    return {};
  },
  head: () => ({
    meta: [
      { title: "KYC & Documents · QuickPress Partner" },
      { name: "description", content: "View verified store documents, bank details, GST info and upload KYC updates." },
      { property: "og:title", content: "KYC & Documents · QuickPress Partner" },
      { property: "og:description", content: "View verified store documents, bank details, GST info and upload KYC updates." },
    ],
  }),
  component: PartnerKycScreen,
});

