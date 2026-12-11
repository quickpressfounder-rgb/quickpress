import React, { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  Loader2,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { redeemLoyaltyPoints } from "@/api/customer/loyalty-api";

interface RedeemPointsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPoints: number;
  pointsPerRupee?: number;
  minRedeemPoints?: number;
  onRedeemSuccess: (
    redeemedPoints: number,
    creditedRupees: number,
    remainingPoints: number,
    walletBalance: number,
  ) => void;
}

export function RedeemPointsModal({
  isOpen,
  onClose,
  currentPoints,
  pointsPerRupee = 10,
  minRedeemPoints = 10,
  onRedeemSuccess,
}: RedeemPointsModalProps) {
  const navigate = useNavigate();
  const rate = Math.max(1, pointsPerRupee);
  const minPts = Math.max(1, minRedeemPoints);

  const [pointsInput, setPointsInput] = useState<number>(
    currentPoints >= 100 ? 100 : currentPoints >= minPts ? currentPoints : minPts,
  );
  const [loading, setLoading] = useState(false);
  const [successResult, setSuccessResult] = useState<{
    redeemedPoints: number;
    creditedRupees: number;
    walletBalance: number;
  } | null>(null);

  useEffect(() => {
    if (isOpen && !successResult) {
      setPointsInput(currentPoints >= 100 ? 100 : currentPoints > 0 ? currentPoints : 0);
    }
  }, [isOpen, currentPoints, successResult]);

  if (!isOpen) return null;

  const points = Math.max(0, Math.floor(Number(pointsInput) || 0));
  const paise = Math.round((points * 100) / rate);
  const rupees = (paise / 100).toFixed(2);
  const isInvalid = points < minPts || points > currentPoints || paise <= 0;

  const handleRedeem = async () => {
    if (isInvalid || loading) return;
    setLoading(true);
    try {
      const res = await redeemLoyaltyPoints(points);
      if (res.ok) {
        setSuccessResult({
          redeemedPoints: res.redeemedPoints,
          creditedRupees: res.creditedRupees,
          walletBalance: res.walletBalance,
        });
        onRedeemSuccess(
          res.redeemedPoints,
          res.creditedRupees,
          res.remainingPoints,
          res.walletBalance,
        );
        toast.success(`₹${res.creditedRupees.toFixed(2)} added to your QuickPress Wallet`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to convert loyalty points. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setSuccessResult(null);
    onClose();
  };

  const quickSlabs = [10, 50, 100];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4 animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="relative w-full max-w-md rounded-2xl bg-white p-5 shadow-xl border border-slate-200 space-y-4 animate-in slide-in-from-bottom duration-200">
        <button
          type="button"
          aria-label="Close modal"
          onClick={handleClose}
          className="absolute top-4 right-4 flex size-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <X className="size-4" />
        </button>

        {successResult ? (
          <div className="text-center space-y-4 py-2">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-emerald-50 text-[#0c831f] border border-emerald-200">
              <CheckCircle2 className="size-6 stroke-[2]" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900 tracking-tight">
                Converted to Wallet Cash
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                {successResult.redeemedPoints} loyalty points converted into real spendable balance.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
              <span className="text-[11px] font-semibold text-[#0c831f]">
                Credited to QuickPress Wallet
              </span>
              <p className="text-2xl font-extrabold text-[#0c831f] tabular-nums mt-0.5">
                +₹{successResult.creditedRupees.toFixed(2)}
              </p>
              <p className="text-xs text-emerald-900 font-medium tabular-nums mt-1">
                Updated Wallet Balance: ₹{successResult.walletBalance.toFixed(2)}
              </p>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  navigate({ to: "/wallet" });
                }}
                className="w-full h-11 rounded-xl bg-[#0c831f] hover:bg-[#096b18] text-white font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Wallet className="size-4" />
                <span>Open QuickPress Wallet</span>
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="w-full h-9 rounded-xl text-slate-500 hover:text-slate-900 font-semibold text-xs transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="flex items-center gap-3 pr-8">
              <div className="flex size-10 items-center justify-center rounded-full bg-slate-100 text-slate-900 shrink-0">
                <Coins className="size-4.5 stroke-[2]" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                  Convert Loyalty Points to Cash
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Transfer points directly into your QuickPress Wallet balance.
                </p>
              </div>
            </div>

            {/* Balance & Rate Summary */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-[11px] font-medium text-slate-500">Available Points</span>
                <p className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                  {currentPoints.toLocaleString("en-IN")} pts
                </p>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                <span className="text-[11px] font-medium text-emerald-800">Conversion Rate</span>
                <p className="text-base font-bold text-[#0c831f] tabular-nums mt-0.5">
                  {rate} pts = ₹1.00
                </p>
              </div>
            </div>

            {/* Quick Select Presets */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600">Quick Select</label>
              <div className="grid grid-cols-4 gap-2">
                {quickSlabs.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={currentPoints < amt}
                    onClick={() => setPointsInput(amt)}
                    className={`py-2 px-1 rounded-xl text-xs font-semibold border tabular-nums transition-colors cursor-pointer ${
                      points === amt
                        ? "bg-emerald-50 text-[#0c831f] border-[#0c831f]"
                        : currentPoints < amt
                        ? "bg-slate-50 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed"
                        : "bg-white text-slate-800 border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    {amt} pts
                  </button>
                ))}
                <button
                  type="button"
                  disabled={currentPoints < minPts}
                  onClick={() => setPointsInput(currentPoints)}
                  className={`py-2 px-1 rounded-xl text-xs font-semibold border tabular-nums transition-colors cursor-pointer ${
                    points === currentPoints && currentPoints >= minPts
                      ? "bg-emerald-50 text-[#0c831f] border-[#0c831f]"
                      : currentPoints < minPts
                      ? "bg-slate-50 text-slate-400 border-slate-200 opacity-60 cursor-not-allowed"
                      : "bg-white text-slate-800 border-slate-200 hover:border-slate-300"
                  }`}
                >
                  All ({currentPoints})
                </button>
              </div>
            </div>

            {/* Input & Output Preview */}
            <div className="space-y-2.5">
              <div>
                <label className="text-xs font-semibold text-slate-600">
                  Points to Convert (Min {minPts} pts)
                </label>
                <div className="relative mt-1">
                  <input
                    type="number"
                    min={minPts}
                    max={currentPoints}
                    value={pointsInput || ""}
                    onChange={(e) => setPointsInput(Number(e.target.value) || 0)}
                    className="w-full h-10 px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-900 tabular-nums focus:outline-hidden focus:border-[#0c831f]"
                    placeholder={`Enter points (min ${minPts})`}
                  />
                  <span className="absolute right-3 top-2.5 text-xs font-medium text-slate-400">
                    pts
                  </span>
                </div>
                {points > currentPoints && (
                  <p className="text-xs text-red-600 font-medium mt-1 flex items-center gap-1">
                    <AlertCircle className="size-3.5" />
                    You have {currentPoints} points available.
                  </p>
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                <div>
                  <span className="text-xs font-medium text-emerald-900">
                    Real Wallet Cash Credit
                  </span>
                  <p className="text-xl font-extrabold text-[#0c831f] tabular-nums mt-0.5">
                    ₹{rupees}
                  </p>
                </div>
                <div className="flex size-9 items-center justify-center rounded-full bg-white text-[#0c831f] border border-emerald-200">
                  <Wallet className="size-4 stroke-[2]" />
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-1.5 pt-1">
              <button
                type="button"
                disabled={isInvalid || loading}
                onClick={handleRedeem}
                className="w-full h-11 rounded-xl bg-[#0c831f] hover:bg-[#096b18] disabled:opacity-50 text-white font-bold text-sm tabular-nums transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <span>Transfer ₹{rupees} to Wallet</span>
                )}
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="w-full h-9 rounded-xl text-slate-500 hover:text-slate-900 font-semibold text-xs transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
