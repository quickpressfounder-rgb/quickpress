import { useEffect, useState } from "react";
import { Bike, CheckCircle2, Phone, Plus, Power, ShieldCheck, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import {
  createPartnerOwnRider,
  fetchPartnerOwnRiders,
  updatePartnerOwnRider,
  type PartnerOwnRider,
} from "../../api/partner/partner-operations-api";

interface StoreOwnRidersModalProps {
  isOpen: boolean;
  onClose: () => void;
  onChanged?: () => void;
}

export function StoreOwnRidersModal({ isOpen, onClose, onChanged }: StoreOwnRidersModalProps) {
  const [riders, setRiders] = useState<PartnerOwnRider[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [vehicle, setVehicle] = useState("Store Bike");
  const [plate, setPlate] = useState("");

  const loadRiders = async () => {
    setLoading(true);
    try {
      const list = await fetchPartnerOwnRiders();
      setRiders(list);
    } catch (err: any) {
      toast.error(err?.message || "Could not load store delivery staff.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadRiders();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = phone.replace(/\D/g, "");
    if (!name.trim() || digits.length < 10) {
      toast.error("Enter staff rider name and a valid 10-digit phone number.");
      return;
    }
    setSaving(true);
    try {
      await createPartnerOwnRider({
        name: name.trim(),
        phone: digits.slice(-10),
        vehicle: vehicle.trim() || "Store Bike",
        plate: plate.trim() || "Own Fleet",
      });
      toast.success("Store Rider added! Staff can log in on QuickPress Captain App via OTP.");
      setName("");
      setPhone("");
      setPlate("");
      await loadRiders();
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || "Could not add store rider.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (r: PartnerOwnRider) => {
    try {
      const nextActive = !r.isActive;
      await updatePartnerOwnRider(r.id, { isActive: nextActive });
      toast.success(
        nextActive
          ? `${r.name} activated for Store Deliveries.`
          : `${r.name} paused — Captain App access revoked immediately.`
      );
      await loadRiders();
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update rider status.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div onClick={onClose} className="absolute inset-0 bg-zinc-950/60 backdrop-blur-xs" />
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg rounded-3xl bg-white border border-zinc-200 p-5 shadow-2xl space-y-4 max-h-[88vh] flex flex-col text-zinc-950"
      >
        <div className="flex items-start justify-between gap-2 shrink-0">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-700 mb-1">
              <ShieldCheck className="size-3.5" />
              <span>Own-Fleet Delivery Team</span>
            </div>
            <h3 className="text-base font-extrabold text-zinc-950">Store Delivery Staff Login</h3>
            <p className="text-[11.5px] text-zinc-500 mt-0.5">
              Staff added here sign in on the QuickPress Captain app via Mobile OTP, see only your shop's orders, and have ₹0 QuickPress wallet fees.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-700 hover:bg-zinc-200 cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Add Own Rider Form */}
        <form onSubmit={handleAdd} className="rounded-2xl border border-zinc-200 bg-[#F9FAFC] p-3.5 space-y-2.5 shrink-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-900">
            <UserPlus className="size-3.5 text-[#05AC5F]" />
            <span>Authorize New Store Rider</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Staff Full Name (e.g. Suresh)"
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-900 focus:border-[#05AC5F] focus:outline-none"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit Mobile (e.g. 9876543210)"
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-900 focus:border-[#05AC5F] focus:outline-none"
            />
            <input
              type="text"
              value={vehicle}
              onChange={(e) => setVehicle(e.target.value)}
              placeholder="Vehicle (e.g. Store Scooter)"
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-900 focus:border-[#05AC5F] focus:outline-none"
            />
            <input
              type="text"
              value={plate}
              onChange={(e) => setPlate(e.target.value)}
              placeholder="Number Plate (optional)"
              className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-900 focus:border-[#05AC5F] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] disabled:opacity-60 py-2.5 text-xs font-bold text-white cursor-pointer transition-colors"
          >
            <Plus className="size-3.5" />
            <span>{saving ? "Adding Staff Rider..." : "Add Store Rider & Enable App Login"}</span>
          </button>
        </form>

        {/* Registered Store Staff List + Daily Cash Held */}
        <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
          {loading ? (
            <p className="py-6 text-center text-xs text-zinc-500">Loading store delivery staff...</p>
          ) : riders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-200 py-8 px-4 text-center space-y-1">
              <Bike className="size-6 text-zinc-400 mx-auto" />
              <p className="text-xs font-bold text-zinc-800">No store riders registered yet</p>
              <p className="text-[11px] text-zinc-500">
                Add your delivery boy above so they can log in using QuickPress Captain App with OTP.
              </p>
            </div>
          ) : (
            riders.map((r) => (
              <div
                key={r.id}
                className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${
                  r.isActive ? "border-zinc-200 bg-white" : "border-zinc-200 bg-zinc-50 opacity-75"
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-zinc-950 truncate">{r.name}</span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        r.isActive
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-rose-50 text-rose-700 border border-rose-200"
                      }`}
                    >
                      {r.isActive ? (
                        <>
                          <CheckCircle2 className="size-2.5" />
                          <span>Active</span>
                        </>
                      ) : (
                        <span>Paused</span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-zinc-500 flex-wrap">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Phone className="size-3" />
                      {r.phone}
                    </span>
                    <span>· {r.vehicle}</span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-semibold pt-0.5">
                    <span className="text-zinc-700 tabular-nums">
                      Delivered today: {r.deliveriesToday}
                    </span>
                    <span className="text-amber-700 tabular-nums">
                      Cash with staff: ₹{Number(r.cashCollectedToday || 0).toFixed(0)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleToggleActive(r)}
                  className={`shrink-0 inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[11px] font-bold cursor-pointer transition-colors ${
                    r.isActive
                      ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                      : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                  }`}
                >
                  <Power className="size-3" />
                  <span>{r.isActive ? "Pause" : "Activate"}</span>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

