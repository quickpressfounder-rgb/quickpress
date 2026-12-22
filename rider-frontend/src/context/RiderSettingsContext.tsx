import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  fetchRiderProfile,
  updateRiderProfile,
  fetchWorkSettings,
  updateWorkSettings,
} from "@/api/rider/rider-profile-api";
import { apiGetJson, apiPatchJson } from "@/api/core/transport";

export type RiderAccountProfile = {
  fullName: string;
  riderId: string;
  phone: string;
  email: string;
  city: string;
  address: string;
  emergencyContact: string;
  joinedOn: string;
  rating: number;
  totalTrips: number;
  photoUrl: string | null;
  kycStatus: "verified" | "pending" | "rejected";
};

export type RiderVehicleInfo = {
  vehicleType: string;
  vehicleNumber: string;
  model: string;
  insuranceExpiry: string;
  pucExpiry: string;
};

export type WorkSettings = {
  online: boolean;
  autoAccept: boolean;
  autoAcceptRadiusKm: number;
  preferredArea: string;
  preferredShift: string;
  language: string;
};

export type NotificationSettings = {
  deliveryAlerts: boolean;
  customerMessages: boolean;
  partnerMessages: boolean;
  promotions: boolean;
  earnings: boolean;
  wallet: boolean;
  sound: boolean;
  vibration: boolean;
};

export type ThemeMode = "light" | "dark" | "system";

export type SecuritySettings = {
  twoFactor: boolean;
  biometricUnlock: boolean;
  shareLiveLocation: boolean;
  shareAnalytics: boolean;
  personalisedOffers: boolean;
};

const DEFAULT_WORK_SETTINGS: WorkSettings = {
  online: false,
  autoAccept: false,
  autoAcceptRadiusKm: 3,
  preferredArea: "",
  preferredShift: "full-day",
  language: "en",
};

const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  deliveryAlerts: true,
  customerMessages: true,
  partnerMessages: true,
  promotions: false,
  earnings: true,
  wallet: true,
  sound: true,
  vibration: true,
};

const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  twoFactor: false,
  biometricUnlock: false,
  shareLiveLocation: true,
  shareAnalytics: true,
  personalisedOffers: true,
};

type RiderSettingsState = {
  profile: RiderAccountProfile;
  vehicle: RiderVehicleInfo;
  work: WorkSettings;
  notifications: NotificationSettings;
  security: SecuritySettings;
  theme: ThemeMode;
};

type RiderSettingsValue = RiderSettingsState & {
  updateProfile: (patch: Partial<RiderAccountProfile>) => void;
  updateVehicle: (patch: Partial<RiderVehicleInfo>) => void;
  updateWork: <K extends keyof WorkSettings>(key: K, value: WorkSettings[K]) => void;
  updateNotification: (key: keyof NotificationSettings, value: boolean) => void;
  updateSecurity: (key: keyof SecuritySettings, value: boolean) => void;
  setTheme: (mode: ThemeMode) => void;
  resetNotifications: () => void;
};

const STORAGE_KEY = "qp-rider-settings-v1";

const RiderSettingsContext = createContext<RiderSettingsValue | null>(null);

/**
 * Account and vehicle details start empty and are hydrated from the real
 * `GET /api/rider/profile` endpoint. The previous demo identity ("Aarav
 * Sharma", a fake rider id, phone, vehicle and insurance dates) has been
 * removed: showing another person's fabricated details in a production account
 * screen is unacceptable. Fields the backend does not expose (postal address,
 * emergency contact, vehicle model, insurance/PUC expiry, photo) stay blank so
 * the UI reports them honestly as not available.
 */
const EMPTY_PROFILE: RiderAccountProfile = {
  fullName: "",
  riderId: "",
  phone: "",
  email: "",
  city: "",
  address: "",
  emergencyContact: "",
  joinedOn: "",
  rating: 0,
  totalTrips: 0,
  photoUrl: null,
  kycStatus: "pending",
};

const EMPTY_VEHICLE: RiderVehicleInfo = {
  vehicleType: "",
  vehicleNumber: "",
  model: "",
  insuranceExpiry: "",
  pucExpiry: "",
};

const INITIAL_STATE: RiderSettingsState = {
  profile: EMPTY_PROFILE,
  vehicle: EMPTY_VEHICLE,
  work: DEFAULT_WORK_SETTINGS,
  notifications: DEFAULT_NOTIFICATION_SETTINGS,
  security: DEFAULT_SECURITY_SETTINGS,
  theme: "system",
};

function applyTheme(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = mode === "dark" || (mode === "system" && prefersDark);
  document.documentElement.classList.toggle("dark", dark);
}

/** Client-side settings store for the Rider app (UI-only, persisted locally). */
export function RiderSettingsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<RiderSettingsState>(INITIAL_STATE);

  // Hydrate after mount so SSR markup and first client render stay identical.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<RiderSettingsState>;
        setState((prev) => ({
          profile: { ...prev.profile, ...saved.profile },
          vehicle: { ...prev.vehicle, ...saved.vehicle },
          work: { ...prev.work, ...saved.work },
          notifications: { ...prev.notifications, ...saved.notifications },
          security: { ...prev.security, ...saved.security },
          theme: saved.theme ?? prev.theme,
        }));
      }
    } catch {
      /* ignore corrupt storage */
    }
  }, []);

  // Hydrate the identity block from the backend profile record.
  useEffect(() => {
    let active = true;
    void fetchRiderProfile()
      .then((profile) => {
        if (!active) return;
        const kycStatus: RiderAccountProfile["kycStatus"] =
          profile.kycStatus === "verified" || profile.kycStatus === "rejected"
            ? profile.kycStatus
            : "pending";
        setState((prev) => ({
          ...prev,
          profile: {
            ...prev.profile,
            fullName: profile.fullName,
            riderId: profile.riderId,
            phone: profile.phone,
            email: profile.email,
            city: profile.city,
            joinedOn: profile.joinedOn,
            rating: profile.rating,
            totalTrips: profile.totalTrips,
            kycStatus,
          },
          vehicle: {
            ...prev.vehicle,
            vehicleType: profile.vehicleType,
            vehicleNumber: profile.vehicleNumber,
          },
        }));
      })
      .catch(() => {
        /* leave the honest empty state in place */
      });

    void Promise.allSettled([
      fetchWorkSettings(),
      apiGetJson<Record<string, any>>("/api/rider/settings"),
    ]).then(([workRes, settingsRes]) => {
      if (!active) return;
      setState((prev) => {
        const nextWork =
          workRes.status === "fulfilled" && workRes.value
            ? { ...prev.work, ...workRes.value }
            : prev.work;
        const srv = settingsRes.status === "fulfilled" && settingsRes.value ? settingsRes.value : null;
        return {
          ...prev,
          work: nextWork,
          notifications: srv?.["notifications"]
            ? { ...prev.notifications, ...srv["notifications"] }
            : prev.notifications,
          security: srv?.["security"]
            ? { ...prev.security, ...srv["security"] }
            : prev.security,
        };
      });
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage unavailable */
    }
    applyTheme(state.theme);
  }, [state]);

  useEffect(() => {
    if (state.theme !== "system" || typeof window === "undefined") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [state.theme]);

  const updateProfile = useCallback((patch: Partial<RiderAccountProfile>) => {
    setState((prev) => ({ ...prev, profile: { ...prev.profile, ...patch } }));
    void updateRiderProfile(patch).catch(() => undefined);
  }, []);

  const updateVehicle = useCallback((patch: Partial<RiderVehicleInfo>) => {
    setState((prev) => ({ ...prev, vehicle: { ...prev.vehicle, ...patch } }));
    void updateRiderProfile(patch).catch(() => undefined);
  }, []);

  const updateWork = useCallback(
    <K extends keyof WorkSettings>(key: K, value: WorkSettings[K]) => {
      setState((prev) => ({ ...prev, work: { ...prev.work, [key]: value } }));
      void updateWorkSettings({ [key]: value }).catch(() => undefined);
    },
    [],
  );

  const updateNotification = useCallback((key: keyof NotificationSettings, value: boolean) => {
    setState((prev) => {
      const next = { ...prev.notifications, [key]: value };
      void apiPatchJson("/api/rider/settings", { notifications: next }).catch(() => undefined);
      return { ...prev, notifications: next };
    });
  }, []);

  const updateSecurity = useCallback((key: keyof SecuritySettings, value: boolean) => {
    setState((prev) => {
      const next = { ...prev.security, [key]: value };
      void apiPatchJson("/api/rider/settings", { security: next }).catch(() => undefined);
      return { ...prev, security: next };
    });
  }, []);

  const setTheme = useCallback((mode: ThemeMode) => {
    setState((prev) => ({ ...prev, theme: mode }));
  }, []);

  const resetNotifications = useCallback(() => {
    setState((prev) => {
      void apiPatchJson("/api/rider/settings", { notifications: DEFAULT_NOTIFICATION_SETTINGS }).catch(() => undefined);
      return { ...prev, notifications: DEFAULT_NOTIFICATION_SETTINGS };
    });
  }, []);

  const value = useMemo<RiderSettingsValue>(
    () => ({
      ...state,
      updateProfile,
      updateVehicle,
      updateWork,
      updateNotification,
      updateSecurity,
      setTheme,
      resetNotifications,
    }),
    [
      state,
      updateProfile,
      updateVehicle,
      updateWork,
      updateNotification,
      updateSecurity,
      setTheme,
      resetNotifications,
    ],
  );

  return <RiderSettingsContext.Provider value={value}>{children}</RiderSettingsContext.Provider>;
}

export function useRiderSettings() {
  const ctx = useContext(RiderSettingsContext);
  if (!ctx) {
    throw new Error("useRiderSettings must be used inside <RiderSettingsProvider>");
  }
  return ctx;
}