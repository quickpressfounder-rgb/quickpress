import { useState, useMemo } from "react";
import {
  PackageCheck,
  AlertTriangle,
  Minus,
  Plus,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { PartnerOrder } from "@/shared/types/partner";
import { verifyPartnerBagIntake } from "@/api/partner/partner-orders-api";
import { useLanguage } from "../../lib/i18n";
import { SwipeSlider } from "../ui/SwipeSlider";
import { BottomSelect } from "../common/MobileSelectSheet";

interface PartnerBagIntakeCardProps {
  order: PartnerOrder;
  onIntakeVerified?: (updatedOrder: PartnerOrder) => void;
}

export function PartnerBagIntakeCard({ order, onIntakeVerified }: PartnerBagIntakeCardProps) {
  const { t } = useLanguage();
  const doorstep = order.garmentVerification?.doorstepPickup;
  const partnerIntake = order.garmentVerification?.partnerIntake;

  const doorstepTag = order.bagTag || doorstep?.bagTag || "";
  const expectedPieces = useMemo(() => {
    if (doorstep?.piecesPickedUp) return doorstep.piecesPickedUp;
    if (order.items && order.items.length > 0) {
      return order.items.reduce((sum, it) => sum + (Number(it.qty) || 1), 0);
    }
    return order.itemCount || 1;
  }, [doorstep, order.items, order.itemCount]);

  // Form State
  const [tagInput, setTagInput] = useState(doorstepTag);
  const [piecesCount, setPiecesCount] = useState<number>(expectedPieces);
  const [showDiscrepancy, setShowDiscrepancy] = useState(false);
  const [discrepancyType, setDiscrepancyType] = useState<string>("piece_mismatch");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isVerified = Boolean(partnerIntake?.verified);
  const tagsMatch = Boolean(
    tagInput.trim() && doorstepTag && tagInput.trim().toUpperCase() === doorstepTag.trim().toUpperCase()
  );

  const handleVerify = async () => {
    const finalTag = tagInput.trim().toUpperCase() || doorstepTag;
    const piecesMismatch = piecesCount !== expectedPieces;
    const hasDiscrepancy = showDiscrepancy || piecesMismatch;

    setIsSubmitting(true);
    try {
      const updated = await verifyPartnerBagIntake(order.id, {
        bagTag: finalTag,
        piecesReceived: piecesCount,
        hasDiscrepancy,
        ...(hasDiscrepancy && discrepancyType ? { discrepancyType } : {}),
        notes: notes.trim(),
        intakeStatus: hasDiscrepancy ? "discrepancy" : "verified",
      });

      toast.success(
        hasDiscrepancy
          ? t("Custody accepted with discrepancy note logged", "Custody accepted with discrepancy note logged")
          : t("Garment custody accepted & bag seal verified!", "Garment custody accepted & bag seal verified!")
      );
      if (onIntakeVerified) {
        onIntakeVerified(updated);
      }
    } catch (err: any) {
      toast.error(err?.message || t("Failed to verify garment intake", "Failed to verify garment intake"));
    } finally {
      setIsSubmitting(false);
    }
  };

  // 1. ALREADY VERIFIED STATE (CLEAN EXPERT SUMMARY)
  if (isVerified) {
    const hasDisc = Boolean(partnerIntake?.hasDiscrepancy);
    return (
      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700">
              <PackageCheck className="size-4" />
            </span>
            <div>
              <h2 className="text-xs font-bold text-slate-950">
                {t("Garment Custody & Bag Seal", "Garment Custody & Bag Seal")}
              </h2>
              <p className={`text-xs font-medium ${hasDisc ? "text-amber-700" : "text-emerald-700"}`}>
                {hasDisc ? t("Custody Confirmed (Flagged)", "Custody Confirmed (Flagged)") : t("Store Custody Confirmed", "Store Custody Confirmed")}
              </p>
            </div>
          </div>
        </div>

        {/* Verification Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
          <div className="p-2.5 rounded-xl bg-zinc-50 border border-zinc-100">
            <span className="text-[10px] font-bold text-zinc-400 block uppercase tracking-wider">
              {t("Bag Seal Tag", "Bag Seal Tag")}
            </span>
            <span className="font-mono font-black text-zinc-900 text-xs">
              {partnerIntake?.bagTagReceived || order.bagTag || "QP-BAG-OK"}
            </span>
          </div>

          <div className="p-2.5 rounded-xl bg-zinc-50 border border-zinc-100">
            <span className="text-[10px] font-bold text-zinc-400 block uppercase tracking-wider">
              {t("Pieces In-Store", "Pieces In-Store")}
            </span>
            <span className="font-black text-zinc-900 text-xs">
              {partnerIntake?.piecesReceived ?? expectedPieces} {t("Garments", "Garments")}
            </span>
          </div>

          <div className="p-2.5 rounded-xl bg-zinc-50 border border-zinc-100 col-span-2 sm:col-span-1">
            <span className="text-[10px] font-bold text-zinc-400 block uppercase tracking-wider">
              {t("Intake Time", "Intake Time")}
            </span>
            <span className="font-bold text-zinc-700 text-xs truncate block">
              {partnerIntake?.verifiedAt
                ? new Date(partnerIntake.verifiedAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })
                : t("Verified", "Verified")}
            </span>
          </div>
        </div>

        {hasDisc && (
          <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 space-y-1">
            <div className="font-bold flex items-center gap-1.5 text-[11px]">
              <AlertCircle className="size-3.5 text-amber-700" />
              {t("Store Intake Note:", "Store Intake Note:")}
            </div>
            <p className="text-[11px] text-amber-800 leading-relaxed">
              {partnerIntake?.notes || `${t("Discrepancy noted during handover", "Discrepancy noted during handover")} (${partnerIntake?.discrepancyType || t("piece mismatch", "piece mismatch")}).`}
            </p>
          </div>
        )}
      </div>
    );
  }

  // 2. INTAKE PENDING STATE (CLEAN EXPERT VERIFICATION CARD)
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3.5">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-full bg-blue-50 border border-blue-200 text-blue-600">
            <PackageCheck className="size-4" />
          </span>
          <div>
            <h2 className="text-xs font-bold text-slate-950">
              {t("Confirm Handover", "Confirm Handover")}
            </h2>
            <p className="text-xs text-slate-500">
              {tagsMatch ? t("Seal Matched", "Seal Matched") : t("Verify Bag Seal from Captain", "Verify Bag Seal from Captain")}
            </p>
          </div>
        </div>
        <span className="font-mono text-xs font-bold text-slate-700">
          {expectedPieces} {t("pcs", "pcs")}
        </span>
      </div>

      {/* Doorstep Manifest Header */}
      <div className="p-3 bg-[#F8FAFC] rounded-xl border border-slate-200/80 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-slate-500 font-medium">{t("Doorstep Bag Seal", "Doorstep Bag Seal")}</span>
          <span className="font-mono font-bold text-slate-950">
            {doorstepTag || t("Untagged", "Untagged")}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500 font-medium">{t("Captain Count", "Captain Count")}</span>
          <span className="font-mono font-bold text-slate-950">
            {expectedPieces} {expectedPieces === 1 ? t("Piece", "Piece") : t("Pieces", "Pieces")}
          </span>
        </div>
        {doorstep?.hasDiscrepancy && (
          <div className="pt-1.5 border-t border-slate-200 text-xs text-amber-800 flex items-center gap-1.5 font-medium">
            <AlertTriangle className="size-3.5 text-amber-600 shrink-0" />
            <span>{doorstep.notes || t("Count mismatch noted at pickup", "Count mismatch noted at pickup")}</span>
          </div>
        )}
      </div>

      {/* Interactive Verification Form */}
      <div className="space-y-3 text-xs">
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-bold text-slate-950">
              {t("Bag Code", "Bag Code")}
            </label>
            {tagsMatch ? (
              <span className="text-xs font-semibold text-emerald-700">
                {t("Matched", "Matched")}
              </span>
            ) : null}
          </div>
          <input
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value.toUpperCase())}
            placeholder={t("e.g. QP-BAG-1065", "e.g. QP-BAG-1065")}
            className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-600 px-3 font-mono text-xs font-bold text-slate-950 placeholder:text-slate-400 outline-none"
          />
        </div>

        {/* Piece Count Adjuster */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-bold text-slate-950">
              {t("Garments Received", "Garments Received")}
            </label>
            {piecesCount !== expectedPieces && (
              <span className="text-xs font-semibold text-amber-700">
                {piecesCount > expectedPieces ? `+${piecesCount - expectedPieces}` : piecesCount - expectedPieces} {t("diff", "diff")}
              </span>
            )}
          </div>
          <div className="flex items-center justify-between p-1.5 rounded-xl bg-slate-50 border border-slate-200">
            <button
              type="button"
              onClick={() => setPiecesCount((prev) => Math.max(1, prev - 1))}
              aria-label={t("Decrease garment count", "Decrease garment count")}
              className="flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-900 active:scale-95 transition-all cursor-pointer font-bold"
            >
              <Minus className="size-3.5" />
            </button>

            <div className="font-mono font-bold text-sm text-slate-950">
              {piecesCount} {piecesCount === 1 ? t("Piece", "Piece") : t("Pieces", "Pieces")}
            </div>

            <button
              type="button"
              onClick={() => setPiecesCount((prev) => prev + 1)}
              aria-label={t("Increase garment count", "Increase garment count")}
              className="flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-900 active:scale-95 transition-all cursor-pointer font-bold"
            >
              <Plus className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Clean 2-Button Inspection Toggle */}
        <div className="space-y-2">
          <span className="text-xs font-bold text-slate-950 block">{t("Inspection", "Inspection")}</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setShowDiscrepancy(false)}
              className={`py-2.5 rounded-xl border text-xs cursor-pointer transition ${
                !showDiscrepancy && piecesCount === expectedPieces
                  ? "border-emerald-500 bg-emerald-50 text-emerald-800 font-bold"
                  : "border-slate-200 bg-slate-50 text-slate-700 font-semibold"
              }`}
            >
              {t("All Clear", "All Clear")}
            </button>
            <button
              type="button"
              onClick={() => setShowDiscrepancy(true)}
              className={`py-2.5 rounded-xl border text-xs cursor-pointer transition ${
                showDiscrepancy || piecesCount !== expectedPieces
                  ? "border-amber-500 bg-amber-50 text-amber-800 font-bold"
                  : "border-slate-200 bg-slate-50 text-slate-700 font-semibold"
              }`}
            >
              {t("Report Issue", "Report Issue")}
            </button>
          </div>

          {(showDiscrepancy || piecesCount !== expectedPieces) && (
            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-2 text-xs">
              <BottomSelect
                value={discrepancyType}
                onChange={setDiscrepancyType}
                options={[
                  { value: "piece_mismatch", label: t("Garment Count Does Not Match", "Garment Count Does Not Match") },
                  { value: "broken_seal", label: t("Bag Seal Was Broken / Tampered", "Bag Seal Was Broken / Tampered") },
                  { value: "damaged_bag", label: t("Packaging / Bag Was Damaged", "Packaging / Bag Was Damaged") },
                  { value: "other", label: t("Other Handover Issue", "Other Handover Issue") },
                ]}
                title={t("Report Issue", "Report Issue")}
                searchable={false}
                className="w-full min-h-[36px] rounded-lg border border-amber-300 bg-white px-2.5 py-2 text-xs text-slate-900 font-semibold flex items-center justify-between gap-2 text-left cursor-pointer"
              />

              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("Note stain or mismatch...", "Note stain or mismatch...")}
                className="w-full h-9 rounded-lg border border-amber-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* Blue Swipe to Confirm Handover */}
        <div className="pt-1">
          <SwipeSlider
            variant="blue"
            label={isSubmitting ? t("Confirming...", "Confirming...") : t("Swipe to Confirm Handover", "Swipe to Confirm Handover")}
            doneLabel={t("Confirmed", "Confirmed")}
            disabled={isSubmitting}
            onComplete={handleVerify}
          />
        </div>
      </div>
    </div>
  );
}
