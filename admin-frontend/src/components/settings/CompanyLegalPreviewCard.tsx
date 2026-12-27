import { useState } from "react";
import { FileText, Landmark, Printer, ShieldCheck } from "lucide-react";

import type { CompanyLegalSettings } from "@/api/settings";

export function CompanyLegalPreviewCard({
  company,
}: {
  company: CompanyLegalSettings;
}) {
  const [mode, setMode] = useState<"invoice" | "b2b" | "letterhead">("invoice");

  const legalName = company.legalName || "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED";
  const brandName = company.brandName || "QuickPress";

  return (
    <div className="rounded-lg border border-[#e5e5e5] bg-white overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#e5e5e5] bg-[#fafafa]">
        <div className="flex items-center gap-2">
          <FileText className="size-4 text-[#286cf0]" />
          <span className="text-xs font-semibold text-[#171717]">
            Live Document Preview (Synced Output)
          </span>
        </div>
        <div className="flex items-center gap-1">
          {(
            [
              { id: "invoice", label: "Tax Invoice" },
              { id: "b2b", label: "B2B Remittance" },
              { id: "letterhead", label: "Letterhead" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setMode(item.id)}
              className={`h-7 rounded-md px-2.5 text-[11px] font-semibold cursor-pointer transition-colors ${mode === item.id
                ? "bg-[#171717] text-white"
                : "bg-white border border-[#d5d7da] text-[#535862] hover:text-[#171717]"
                }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 h-7 rounded-md border border-[#d5d7da] bg-white px-2.5 text-[11px] font-medium text-[#171717] hover:bg-[#f5f5f5] cursor-pointer ml-1"
          >
            <Printer className="size-3" />
            <span>Print</span>
          </button>
        </div>
      </div>

      <div className="p-5 bg-white text-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-[#e5e5e5]">
          <div className="space-y-1 max-w-md">
            <p className="text-sm font-bold text-[#171717]">{legalName}</p>
            <p className="text-[11px] text-[#535862]">
              Trade Name: {brandName} ({company.entityType || "Private Limited Company"})
            </p>
            <p className="text-[11px] text-[#717680] leading-relaxed">
              {company.registeredAddress || "Registered office address"}
            </p>
          </div>
          <div className="text-right font-mono text-[11px] text-[#171717] space-y-0.5 tabular-nums">
            <p>GSTIN: {company.gstin || "—"}</p>
            <p>CIN: {company.cin || "—"}</p>
            <p>PAN: {company.pan || "—"}</p>
            <p>
              SAC: {company.sacCode || "9997"} · State: {company.stateCode || "09"} ({company.state || "UP"})
            </p>
          </div>
        </div>

        {mode === "invoice" ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
              <div>
                <p className="text-[10px] uppercase text-[#717680]">Invoice Series</p>
                <p className="font-mono font-semibold text-[#171717]">{company.invoicePrefix || "QP/26-27/"}0104</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-[#717680]">Support Helpline</p>
                <p className="font-semibold text-[#171717]">{company.supportPhone || "—"}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-[#717680]">Billing Desk</p>
                <p className="font-semibold text-[#171717] truncate">{company.billingEmail || company.supportEmail}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-[#717680]">Jurisdiction</p>
                <p className="font-semibold text-[#171717]">{company.jurisdictionCity || "Kasganj, UP"}</p>
              </div>
            </div>
            <p className="text-[11px] text-[#535862]">
              {company.invoiceFooterNote ||
                "Computer-generated GST tax invoice issued under Section 31 of CGST Act, 2017."}
            </p>
          </div>
        ) : null}

        {mode === "b2b" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 space-y-1">
              <p className="text-[11px] font-semibold text-[#171717] flex items-center gap-1.5">
                <Landmark className="size-3.5 text-[#286cf0]" />
                Corporate NEFT / RTGS Remittance Box
              </p>
              <p className="text-[11px] text-[#535862]">
                Beneficiary: <strong>{company.bankAccountName || legalName}</strong>
              </p>
              <p className="text-[11px] text-[#535862]">
                Bank: {company.bankName || "Configure Bank in Signatory & Bank Tab"} ({company.bankBranch || "Corporate Branch"})
              </p>
              <p className="text-[11px] font-mono text-[#171717]">
                A/C: {company.bankAccountNumber || "—"} · IFSC: {company.bankIfsc || "—"}
              </p>
              <p className="text-[11px] font-mono text-[#048a4c]">
                UPI: {company.corporateUpiId || `corporate@${brandName.toLowerCase().replace(/\s+/g, "")}`}
              </p>
            </div>
            <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 space-y-1">
              <p className="text-[11px] font-semibold text-[#171717] flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-[#05ac5f]" />
                B2B Payment & Jurisdiction Terms
              </p>
              <p className="text-[11px] text-[#535862]">Payment Terms: {company.invoiceTerms || "Net 7 Days"}</p>
              <p className="text-[11px] text-[#535862]">Jurisdiction: {company.jurisdictionCity || "Kasganj, Uttar Pradesh"}</p>
              <p className="text-[11px] text-[#535862]">Legal Email: {company.legalEmail || company.supportEmail}</p>
            </div>
          </div>
        ) : null}

        {mode === "letterhead" ? (
          <div className="space-y-2 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
            <p className="text-[11px] text-[#535862]">
              <strong>Grievance Officer:</strong> {company.grievanceOfficerName || "—"} ({company.grievanceOfficerEmail || company.supportEmail} · {company.grievanceOfficerPhone || "—"})
            </p>
            <p className="text-[11px] text-[#535862]">
              <strong>Nodal Officer (E-Commerce Rules):</strong> {company.nodalOfficerName || "—"} ({company.nodalOfficerEmail || company.corporateEmail || "—"})
            </p>
            <p className="text-[11px] text-[#535862]">
              <strong>DPO Contact (DPDP Act):</strong> {company.dpoEmail || company.legalEmail || "—"}
            </p>
          </div>
        ) : null}

        <div className="pt-3 border-t border-[#e5e5e5] flex flex-wrap items-center justify-between gap-4">
          <div className="text-[11px] text-[#717680]">
            <span>{company.websiteUrl || "https://withquickpress.com"}</span>
            {company.legalUpdatedAt ? (
              <span> · Last synced {String(company.legalUpdatedAt).slice(0, 10)}</span>
            ) : null}
          </div>
          <div className="flex items-center gap-4">
            {company.companySealUrl ? (
              <img
                src={company.companySealUrl}
                alt="Company Seal"
                className="h-10 w-auto object-contain border border-[#e5e5e5] rounded p-0.5 bg-white"
              />
            ) : null}
            <div className="text-right">
              {company.digitalSignatureUrl ? (
                <img
                  src={company.digitalSignatureUrl}
                  alt="Authorized Signature"
                  className="h-8 w-auto object-contain ml-auto mb-0.5"
                />
              ) : null}
              <p className="text-[11px] font-semibold text-[#171717]">
                For {legalName}
              </p>
              <p className="text-[10px] text-[#717680]">
                {company.authorizedSignatoryName?.trim() &&
                company.authorizedSignatoryName.trim().toLowerCase() !== "director" &&
                company.authorizedSignatoryName.trim().toLowerCase() !== "authorized signatory"
                  ? `${company.authorizedSignatoryName.trim()} (${company.authorizedSignatoryDesignation || "Director"})`
                  : company.authorizedSignatoryDesignation || "Director"}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

