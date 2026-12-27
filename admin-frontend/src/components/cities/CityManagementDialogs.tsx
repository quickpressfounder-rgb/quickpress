import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Globe, Loader2, MapPin, Plus, X } from "lucide-react";
import { toast } from "sonner";

import {
  addBatchCityPincodes,
  addCityPincode,
  assignPartnerPincodes,
  assignRiderPincodes,
  saveArea,
  saveCity,
  saveState,
  updateCity,
  updateCityPincode,
  type CityCommandEntry,
  type CityLeaderboardCaptain,
  type CityLeaderboardPartner,
  type PincodeHierarchyRow,
} from "../../api/cities";
import { INDIAN_STATES_PRESETS } from "../../lib/cities-kpis";

function ModalFrame({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-background shadow-xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 border-b border-border bg-card px-5 py-3.5">
          <div>
            <h3 className="text-sm font-black text-foreground">{title}</h3>
            {subtitle ? (
              <p className="text-[11px] font-medium text-muted-foreground mt-0.5">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-background p-1 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="p-5 max-h-[82vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function AddStateDialog({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [stateName, setStateName] = useState("");
  const [code, setCode] = useState("");
  const [region, setRegion] = useState("North");
  const [capital, setCapital] = useState("");
  const [tier, setTier] = useState("Tier-2");
  const [initialCity, setInitialCity] = useState("");
  const [initialPincodes, setInitialPincodes] = useState("");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const applyPreset = (stName: string) => {
    setStateName(stName);
    const match = INDIAN_STATES_PRESETS.find(
      (p) => p.state.toLowerCase() === stName.trim().toLowerCase()
    );
    if (match) {
      setCode(match.code);
      setRegion(match.region);
      setCapital(match.capital);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stateName.trim()) {
      toast.error("State name is required.");
      return;
    }
    setSaving(true);
    try {
      await saveState({
        state: stateName.trim(),
        ...(code.trim() ? { code: code.trim().toUpperCase() } : {}),
        ...(region ? { region } : {}),
        ...(capital.trim() ? { capital: capital.trim() } : {}),
        tier,
        status: "Live",
        ...(initialCity.trim() ? { initialCity: initialCity.trim() } : {}),
      });
      if (initialCity.trim() && initialPincodes.trim()) {
        // Optional first PINs are attached via separate city creation flow if user launched initialCity
        const pins = initialPincodes
          .split(/[\s,]+/)
          .map((p) => p.trim())
          .filter((p) => /^\d{6}$/.test(p));
        if (pins.length > 0) {
          toast.info(`State ${stateName} saved with city ${initialCity}. Add/edit PINs inside ${initialCity}.`);
        }
      } else {
        toast.success(`State ${stateName.trim()} registered cleanly.`);
      }
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save state.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalFrame
      title="Register Indian State Territory"
      subtitle="Creates a clean parent State without generating fake Central placeholder cities"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">
            State Name *
          </label>
          <input
            value={stateName}
            onChange={(e) => applyPreset(e.target.value)}
            list="indian-states-datalist"
            placeholder="e.g. Haryana, Uttar Pradesh, Rajasthan"
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground"
            required
          />
          <datalist id="indian-states-datalist">
            {INDIAN_STATES_PRESETS.map((p) => (
              <option key={p.code} value={p.state} />
            ))}
          </datalist>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">Code</label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))}
              placeholder="UP"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">Region</label>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 text-xs font-bold text-foreground"
            >
              <option value="North">North</option>
              <option value="West">West</option>
              <option value="South">South</option>
              <option value="East">East</option>
              <option value="Central">Central</option>
              <option value="North-East">North-East</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">Tier</label>
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 text-xs font-bold text-foreground"
            >
              <option value="Tier-1">Tier-1</option>
              <option value="Tier-2">Tier-2</option>
              <option value="Tier-3">Tier-3</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">
              State Capital (Optional)
            </label>
            <input
              value={capital}
              onChange={(e) => setCapital(e.target.value)}
              placeholder="e.g. Lucknow"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">
              First City (Optional)
            </label>
            <input
              value={initialCity}
              onChange={(e) => setInitialCity(e.target.value)}
              placeholder="e.g. Gurgaon (leave empty for State only)"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground"
            />
          </div>
        </div>

        {initialCity.trim() ? (
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">
              Note on Initial PINs
            </label>
            <input
              value={initialPincodes}
              onChange={(e) => setInitialPincodes(e.target.value)}
              placeholder="Tip: Leave empty or use Launch New City right after"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-semibold text-foreground"
            />
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
            <span>Register State</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

export function AddCityDialog({
  open,
  states,
  defaultState,
  onClose,
  onSaved,
  onQuickAddState,
}: {
  open: boolean;
  states: string[];
  defaultState?: string | undefined;
  onClose: () => void;
  onSaved: () => void;
  onQuickAddState: () => void;
}) {
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState(defaultState || states[0] || "Uttar Pradesh");
  const [district, setDistrict] = useState("");
  const [tier, setTier] = useState("Tier-2");
  const [status, setStatus] = useState("Live");
  const [radiusKm, setRadiusKm] = useState(15);
  const [baseDeliveryFee, setBaseDeliveryFee] = useState(20);
  const [minOrderValue, setMinOrderValue] = useState(199);
  const [freeDeliveryAbove, setFreeDeliveryAbove] = useState(299);
  const [pinsRaw, setPinsRaw] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setStateName(defaultState || states[0] || "Uttar Pradesh");
    }
  }, [open, defaultState, states]);

  const parsedPins = useMemo(
    () =>
      Array.from(
        new Set(
          pinsRaw
            .split(/[\s,;]+/)
            .map((p) => p.trim())
            .filter((p) => /^\d{6}$/.test(p))
        )
      ),
    [pinsRaw]
  );

  if (!open) return null;

  const stateChoices = Array.from(
    new Set([...states, ...INDIAN_STATES_PRESETS.map((s) => s.state)])
  ).sort();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!city.trim() || !stateName.trim()) {
      toast.error("City name and parent State are required.");
      return;
    }
    setSaving(true);
    try {
      await saveCity({
        city: city.trim(),
        name: city.trim(),
        state: stateName.trim(),
        ...(district.trim() ? { district: district.trim() } : {}),
        tier,
        status,
        deliveryRadiusKm: radiusKm,
        baseDeliveryFee,
        minOrderValue,
        freeDeliveryAbove,
        pincodes: parsedPins,
      });
      toast.success(`Launched ${city.trim()} inside ${stateName.trim()}.`);
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create city.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalFrame
      title="Launch Operating City Hub"
      subtitle="Attach a new City Hub inside a parent State with starting 6-digit Pincodes"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold uppercase text-muted-foreground">
                Parent State *
              </label>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onQuickAddState();
                }}
                className="text-[10px] font-bold text-primary hover:underline cursor-pointer"
              >
                + Register State
              </button>
            </div>
            <select
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold text-foreground"
            >
              {stateChoices.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">
              City Hub Name *
            </label>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Kasganj, Aligarh, Noida"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">District</label>
            <input
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              placeholder="Same as city"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">Tier</label>
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 text-xs font-bold text-foreground"
            >
              <option value="Tier-1">Tier-1</option>
              <option value="Tier-2">Tier-2</option>
              <option value="Tier-3">Tier-3</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 text-xs font-bold text-foreground"
            >
              <option value="Live">Live</option>
              <option value="Pilot">Pilot</option>
              <option value="Paused">Paused</option>
              <option value="Coming Soon">Coming Soon</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Radius km</label>
            <input
              type="number"
              min="1"
              value={radiusKm}
              onChange={(e) => setRadiusKm(Number(e.target.value))}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Base Fee ₹</label>
            <input
              type="number"
              min="0"
              value={baseDeliveryFee}
              onChange={(e) => setBaseDeliveryFee(Number(e.target.value))}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Min MOV ₹</label>
            <input
              type="number"
              min="0"
              value={minOrderValue}
              onChange={(e) => setMinOrderValue(Number(e.target.value))}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Free Above ₹</label>
            <input
              type="number"
              min="0"
              value={freeDeliveryAbove}
              onChange={(e) => setFreeDeliveryAbove(Number(e.target.value))}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
        </div>

        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">
            Starting Serviceable Pincodes (comma / space separated)
          </label>
          <input
            value={pinsRaw}
            onChange={(e) => setPinsRaw(e.target.value)}
            placeholder="e.g. 207123, 207124"
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground tabular-nums"
          />
          {parsedPins.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {parsedPins.map((pin) => (
                <span
                  key={pin}
                  className="rounded-lg border border-primary/35 bg-card px-2 py-0.5 text-[11px] font-black text-primary tabular-nums"
                >
                  {pin}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold hover:bg-accent cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            <span>Launch City Hub</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

export function EditCitySettingsDialog({
  city,
  states,
  onClose,
  onSaved,
}: {
  city: CityCommandEntry | null;
  states: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    city: "",
    state: "",
    district: "",
    tier: "Tier-2",
    status: "Live",
    deliveryRadiusKm: 15,
    baseDeliveryFee: 20,
    perKmFee: 5,
    freeDeliveryAbove: 199,
    minOrderValue: 99,
    surgeMultiplier: 1.0,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (city) {
      setForm({
        city: city.city,
        state: city.state,
        district: city.district || city.city,
        tier: city.tier || "Tier-2",
        status: city.status || "Live",
        deliveryRadiusKm: city.deliveryRadiusKm ?? 15,
        baseDeliveryFee: city.baseDeliveryFee ?? 20,
        perKmFee: city.perKmFee ?? 5,
        freeDeliveryAbove: city.freeDeliveryAbove ?? 199,
        minOrderValue: city.minOrderValue ?? 99,
        surgeMultiplier: city.surgeMultiplier ?? 1.0,
      });
    }
  }, [city]);

  if (!city) return null;

  const stateChoices = Array.from(
    new Set([...states, city.state, ...INDIAN_STATES_PRESETS.map((s) => s.state)])
  ).sort();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateCity(city.id, {
        ...form,
        name: form.city,
      });
      toast.success(`Updated ${form.city} territory settings.`);
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update city settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalFrame
      title={`Edit City Settings — ${city.city}`}
      subtitle={`State: ${city.state} • Radius, Base Delivery Pricing & MOV Floors`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">City Name</label>
            <input
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold"
              required
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">State</label>
            <select
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold"
            >
              {stateChoices.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">District</label>
            <input
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">Tier</label>
            <select
              value={form.tier}
              onChange={(e) => setForm({ ...form, tier: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 text-xs font-bold"
            >
              <option value="Tier-1">Tier-1</option>
              <option value="Tier-2">Tier-2</option>
              <option value="Tier-3">Tier-3</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">Status</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 text-xs font-bold"
            >
              <option value="Live">Live</option>
              <option value="Pilot">Pilot</option>
              <option value="Paused">Paused</option>
              <option value="Coming Soon">Coming Soon</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Radius (km)</label>
            <input
              type="number"
              min="1"
              value={form.deliveryRadiusKm}
              onChange={(e) => setForm({ ...form, deliveryRadiusKm: Number(e.target.value) })}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Base Fee (₹)</label>
            <input
              type="number"
              min="0"
              value={form.baseDeliveryFee}
              onChange={(e) => setForm({ ...form, baseDeliveryFee: Number(e.target.value) })}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Per-Km Fee (₹)</label>
            <input
              type="number"
              min="0"
              value={form.perKmFee}
              onChange={(e) => setForm({ ...form, perKmFee: Number(e.target.value) })}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Min MOV (₹)</label>
            <input
              type="number"
              min="0"
              value={form.minOrderValue}
              onChange={(e) => setForm({ ...form, minOrderValue: Number(e.target.value) })}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Free Delivery ₹</label>
            <input
              type="number"
              min="0"
              value={form.freeDeliveryAbove}
              onChange={(e) => setForm({ ...form, freeDeliveryAbove: Number(e.target.value) })}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Surge Mult.</label>
            <input
              type="number"
              step="0.1"
              min="1"
              value={form.surgeMultiplier}
              onChange={(e) => setForm({ ...form, surgeMultiplier: Number(e.target.value) })}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold hover:bg-accent cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
            <span>Save Changes</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

export function AddPincodeDialog({
  city,
  allPincodes,
  onClose,
  onSaved,
}: {
  city: CityCommandEntry | null;
  allPincodes: PincodeHierarchyRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [pinsRaw, setPinsRaw] = useState("");
  const [areaName, setAreaName] = useState("");
  const [district, setDistrict] = useState("");
  const [baseFee, setBaseFee] = useState(20);
  const [surgeMultiplier, setSurgeMultiplier] = useState(1.0);
  const [status, setStatus] = useState("Active");
  const [reassignFromCity, setReassignFromCity] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (city) {
      setDistrict(city.district || city.city);
      setBaseFee(city.baseDeliveryFee ?? 20);
      setSurgeMultiplier(city.surgeMultiplier ?? 1.0);
      setPinsRaw("");
      setAreaName("");
      setReassignFromCity(false);
    }
  }, [city]);

  const parsedPins = useMemo(
    () =>
      Array.from(
        new Set(
          pinsRaw
            .split(/[\s,;]+/)
            .map((p) => p.trim())
            .filter((p) => /^\d{6}$/.test(p))
        )
      ),
    [pinsRaw]
  );

  const conflicts = useMemo(() => {
    if (!city || parsedPins.length === 0) return [];
    return allPincodes.filter(
      (row) => parsedPins.includes(row.pincode) && row.cityId !== city.id
    );
  }, [allPincodes, city, parsedPins]);

  if (!city) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedPins.length === 0) {
      toast.error("Enter at least one valid 6-digit Indian Pincode.");
      return;
    }
    if (conflicts.length > 0 && !reassignFromCity) {
      toast.error("Duplicate pincode mapped elsewhere. Confirm reassignment checkbox first.");
      return;
    }
    setSaving(true);
    try {
      if (parsedPins.length === 1) {
        await addCityPincode(city.id, {
          pincode: parsedPins[0]!,
          ...(areaName.trim() ? { areaName: areaName.trim() } : {}),
          ...(district.trim() ? { district: district.trim() } : {}),
          baseFee,
          surgeMultiplier,
          status,
          reassignFromCity,
        });
      } else {
        await addBatchCityPincodes(city.id, {
          pincodes: parsedPins,
          ...(areaName.trim() ? { areaName: areaName.trim() } : {}),
          baseFee,
          surgeMultiplier,
          status,
          reassignFromCity,
        });
      }
      toast.success(`Mapped ${parsedPins.length} PIN(s) under ${city.city}, ${city.state}.`);
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to add pincode(s).");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalFrame
      title={`Map Pincode(s) to ${city.city}`}
      subtitle="Supports single 6-digit PIN or comma-separated batch upload with duplicate check"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="rounded-xl border border-primary/30 bg-card px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-foreground">
          <Globe className="size-3.5 text-primary shrink-0" />
          <span>Parent Hierarchy:</span>
          <span className="text-primary">
            {city.state} → {city.city}
          </span>
        </div>

        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">
            6-Digit Pincode(s) *
          </label>
          <input
            value={pinsRaw}
            onChange={(e) => setPinsRaw(e.target.value)}
            placeholder="e.g. 207123 or 207123, 207124, 207125"
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold tabular-nums text-foreground"
            required
          />
          {parsedPins.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {parsedPins.map((pin) => (
                <span
                  key={pin}
                  className="rounded-lg border border-primary/35 bg-card px-2 py-0.5 text-[11px] font-black text-primary tabular-nums"
                >
                  {pin}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {conflicts.length > 0 ? (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 space-y-2">
            <div className="flex items-start gap-2 text-xs font-bold text-destructive">
              <AlertTriangle className="size-4 shrink-0 mt-0.5" />
              <div>
                <p>Pincode Conflict Guard</p>
                <p className="text-[11px] font-semibold mt-0.5">
                  {conflicts.map((c) => `${c.pincode} → ${c.city} (${c.state})`).join(", ")}
                </p>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={reassignFromCity}
                onChange={(e) => setReassignFromCity(e.target.checked)}
                className="rounded border-input"
              />
              <span>Confirm reassignment from previous City Hub to {city.city}</span>
            </label>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">
              Sectors / Localities
            </label>
            <input
              value={areaName}
              onChange={(e) => setAreaName(e.target.value)}
              placeholder="e.g. Soron Gate, Bilram Gate"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold uppercase text-muted-foreground">District</label>
            <input
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Base Fee (₹)</label>
            <input
              type="number"
              min="0"
              value={baseFee}
              onChange={(e) => setBaseFee(Number(e.target.value))}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Surge Mult.</label>
            <input
              type="number"
              step="0.1"
              min="1"
              value={surgeMultiplier}
              onChange={(e) => setSurgeMultiplier(Number(e.target.value))}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2 text-xs font-bold"
            >
              <option value="Active">Active</option>
              <option value="Paused">Paused</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold hover:bg-accent cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || parsedPins.length === 0}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <MapPin className="size-3.5" />}
            <span>Map Pincode{parsedPins.length > 1 ? `s (${parsedPins.length})` : ""}</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

export function EditPincodeDialog({
  row,
  onClose,
  onSaved,
}: {
  row: PincodeHierarchyRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [areaName, setAreaName] = useState("");
  const [baseFee, setBaseFee] = useState(20);
  const [surgeMultiplier, setSurgeMultiplier] = useState(1.0);
  const [status, setStatus] = useState("Active");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (row) {
      setAreaName(row.areaName || "");
      setBaseFee(row.baseFee ?? 20);
      setSurgeMultiplier(row.surgeMultiplier ?? 1.0);
      setStatus(row.status || "Active");
    }
  }, [row]);

  if (!row) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateCityPincode(row.cityId, row.pincode, {
        areaName: areaName.trim(),
        baseFee,
        surgeMultiplier,
        status,
      });
      toast.success(`Updated PIN ${row.pincode}.`);
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update pincode.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalFrame
      title={`Edit Pincode ${row.pincode}`}
      subtitle={`${row.city}, ${row.state}`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">
            Sectors / Localities
          </label>
          <input
            value={areaName}
            onChange={(e) => setAreaName(e.target.value)}
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold"
          />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Base Fee (₹)</label>
            <input
              type="number"
              min="0"
              value={baseFee}
              onChange={(e) => setBaseFee(Number(e.target.value))}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Surge</label>
            <input
              type="number"
              step="0.1"
              min="1"
              value={surgeMultiplier}
              onChange={(e) => setSurgeMultiplier(Number(e.target.value))}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2.5 text-xs font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="mt-1 h-8 w-full rounded-xl border border-input bg-card px-2 text-xs font-bold"
            >
              <option value="Active">Active</option>
              <option value="Paused">Paused</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold hover:bg-accent cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
            <span>Update PIN</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

export function AddSectorDialog({
  row,
  onClose,
  onSaved,
}: {
  row: PincodeHierarchyRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [sectorName, setSectorName] = useState("");
  const [saving, setSaving] = useState(false);

  if (!row) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sectorName.trim()) return;
    setSaving(true);
    try {
      await saveArea({
        area: sectorName.trim(),
        city: row.city,
        state: row.state,
        pincode: row.pincode,
        zone: `${row.city} PIN ${row.pincode}`,
      });
      const existing = (row.areaName || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const merged = Array.from(new Set([...existing, sectorName.trim()])).join(", ");
      await updateCityPincode(row.cityId, row.pincode, { areaName: merged });
      toast.success(`Added sector "${sectorName.trim()}" under PIN ${row.pincode}.`);
      setSectorName("");
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to add sector.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalFrame
      title={`Add Sector / Colony — PIN ${row.pincode}`}
      subtitle={`${row.state} → ${row.city} • Existing: ${row.areaName || "None"}`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">
            New Locality / Sector Name *
          </label>
          <input
            value={sectorName}
            onChange={(e) => setSectorName(e.target.value)}
            placeholder="e.g. Nadrai Gate, Railway Road, Housing Colony"
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold"
            required
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold hover:bg-accent cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            <span>Save Sector</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}

export function AssignTerritoryPincodesDialog({
  target,
  availablePincodes,
  onClose,
  onSaved,
}: {
  target:
    | { kind: "partner"; entity: CityLeaderboardPartner }
    | { kind: "rider"; entity: CityLeaderboardCaptain }
    | null;
  availablePincodes: PincodeHierarchyRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selectedPins, setSelectedPins] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    if (target.kind === "partner") {
      setSelectedPins(
        target.entity.servicePincodes?.length
          ? target.entity.servicePincodes
          : target.entity.pincode
          ? [target.entity.pincode]
          : []
      );
    } else {
      setSelectedPins(
        target.entity.pincodes?.length
          ? target.entity.pincodes
          : target.entity.pincode
          ? [target.entity.pincode]
          : []
      );
    }
  }, [target]);

  if (!target) return null;

  const togglePin = (pin: string) => {
    setSelectedPins((prev) =>
      prev.includes(pin) ? prev.filter((p) => p !== pin) : [...prev, pin]
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const primary = selectedPins[0] || target.entity.pincode;
      if (target.kind === "partner") {
        await assignPartnerPincodes(target.entity.id, {
          servicePincodes: selectedPins,
          ...(primary ? { pincode: primary } : {}),
          city: target.entity.city,
          state: target.entity.state,
        });
      } else {
        await assignRiderPincodes(target.entity.id, {
          operatingPincodes: selectedPins,
          ...(primary ? { pincode: primary } : {}),
          city: target.entity.city,
          state: target.entity.state,
        });
      }
      toast.success(`Updated territory PINs for ${target.entity.name}.`);
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update pincode assignment.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalFrame
      title={`Assign Territory PINs — ${target.entity.name}`}
      subtitle={`${target.entity.city}, ${target.entity.state} (${target.kind === "partner" ? "Store Hub" : "Delivery Captain"})`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
          {availablePincodes.map((p) => {
            const active = selectedPins.includes(p.pincode);
            return (
              <button
                key={`${p.cityId}-${p.pincode}`}
                type="button"
                onClick={() => togglePin(p.pincode)}
                className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                  active
                    ? "border-primary bg-accent/45 text-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                <p className="text-xs font-black tabular-nums">{p.pincode}</p>
                <p className="text-[10px] font-semibold truncate">{p.areaName || p.city}</p>
              </button>
            );
          })}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold hover:bg-accent cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
            <span>Save Territory ({selectedPins.length})</span>
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

