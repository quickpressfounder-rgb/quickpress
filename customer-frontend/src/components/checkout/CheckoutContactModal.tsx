import React, { useState, useEffect } from "react";
import { Phone, User, X } from "lucide-react";

interface CheckoutContactModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialName: string;
  initialPhone: string;
  onSave: (name: string, phone: string) => void;
}

export function CheckoutContactModal({
  isOpen,
  onClose,
  initialName,
  initialPhone,
  onSave,
}: CheckoutContactModalProps) {
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);

  useEffect(() => {
    if (isOpen) {
      setName(initialName);
      setPhone(initialPhone);
    }
  }, [isOpen, initialName, initialPhone]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(name.trim(), phone.trim());
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4 cursor-pointer animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm bg-white rounded-2xl p-5 space-y-4 shadow-xl animate-in zoom-in-95 duration-200 cursor-default border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-full bg-slate-100 text-slate-900">
              <User className="size-3.5 stroke-[2]" />
            </div>
            <h2 className="text-sm font-bold text-slate-900">Delivery Contact Details</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 pt-1">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Full Name
            </label>
            <div className="relative">
              <User className="absolute left-3 top-2.5 size-4 text-slate-400" />
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Receiver's name"
                className="w-full pl-9 pr-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 text-slate-900 focus:border-[#0c831f] focus:ring-1 focus:ring-[#0c831f] focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              10-Digit Mobile Number
            </label>
            <div className="relative">
              <div className="absolute left-3 top-2.5 flex items-center gap-1 text-slate-400">
                <Phone className="size-3.5 text-slate-400" />
                <span className="text-[11px] font-semibold text-slate-600">+91</span>
              </div>
              <input
                type="tel"
                required
                maxLength={10}
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                placeholder="10-digit number"
                className="w-full pl-16 pr-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 text-slate-900 focus:border-[#0c831f] focus:ring-1 focus:ring-[#0c831f] focus:outline-hidden tabular-nums"
              />
            </div>
          </div>

          <button
            type="submit"
            className="w-full h-11 rounded-xl bg-[#0c831f] hover:bg-[#096b18] text-white font-bold text-sm active:scale-98 transition-all cursor-pointer mt-2"
          >
            Save Contact Details
          </button>
        </form>
      </div>
    </div>
  );
}
