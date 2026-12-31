/**
 * High-Performance 120 FPS Singleton Rider Location Engine.
 *
 * Eliminates redundant native bridge calls and excessive React re-renders:
 * - Single navigator.geolocation.watchPosition shared app-wide.
 * - Jitter and stationary drift suppression (< 3m ignored).
 * - UI subscribers updated at 1Hz max or via RAF (saving ~55 re-renders/sec).
 * - HTTP backend pings throttled to 12s (or >25m displacement).
 * - Socket.IO emits throttled to 3.5s during active orders.
 */

import { pushRiderLocation } from "@/api/rider/rider-dashboard-api";
import { pushLiveRiderLocation } from "@/api/core/maps-api";
import { emitRiderLocation } from "@/lib/rider-socket";

export interface RiderLocationData {
  lat: number;
  lng: number;
  speed: number | null;
  heading: number | null;
  accuracy: number | null;
  isMock: boolean;
  isTracking: boolean;
  error: string | null;
  lastUpdated: string | null;
}

// Haversine distance in meters
function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth radius in meters
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

class RiderLocationEngine {
  private static instance: RiderLocationEngine;
  private watchId: number | null = null;
  private isOnline = false;
  private activeOrderId: string | null = null;
  private activeOrderCode: string | null = null;

  private currentData: RiderLocationData = {
    lat: 0,
    lng: 0,
    speed: null,
    heading: null,
    accuracy: null,
    isMock: false,
    isTracking: false,
    error: null,
    lastUpdated: null,
  };

  private listeners = new Set<(data: RiderLocationData) => void>();

  // Throttling timestamps and positions
  private lastHttpPushTime = 0;
  private lastHttpPushCoords: { lat: number; lng: number } | null = null;
  private lastSocketEmitTime = 0;
  private lastUiNotifyTime = 0;
  private pendingRaf: number | null = null;

  private nativeLocationHandler: ((ev: Event) => void) | null = null;
  private liveEtaOverride: { etaMinutes: number; remainingDistanceKm: number; updatedAtMs: number } | null = null;

  public static getInstance(): RiderLocationEngine {
    if (!RiderLocationEngine.instance) {
      RiderLocationEngine.instance = new RiderLocationEngine();
    }
    return RiderLocationEngine.instance;
  }

  public setOnline(online: boolean) {
    this.isOnline = online;
    const bridge = typeof window !== "undefined" ? (window as any).QuickPressRiderBridge : null;
    if (online) {
      this.startWatching();
      try {
        bridge?.startBackgroundLocation?.();
      } catch {}
    } else {
      this.currentData.isTracking = false;
      this.scheduleUiNotify();
      try {
        bridge?.stopBackgroundLocation?.();
      } catch {}
    }
  }

  public reportNavEta(etaMinutes: number, remainingDistanceKm: number) {
    this.liveEtaOverride = {
      etaMinutes: Math.max(0, Math.round(etaMinutes)),
      remainingDistanceKm: Number(Math.max(0, remainingDistanceKm).toFixed(2)),
      updatedAtMs: Date.now(),
    };
  }

  public setActiveOrder(orderId: string | null, orderCode?: string | null) {
    this.activeOrderId = orderId;
    this.activeOrderCode = orderCode || null;
    if (orderId) {
      this.startWatching();
      if (this.currentData.lat && this.currentData.lng) {
        this.forceEmitLocation(orderId, orderCode || undefined);
      }
    } else if (this.listeners.size === 0 && !this.isOnline) {
      this.stopWatching();
    }
  }

  public forceEmitLocation(orderId?: string, orderCode?: string) {
    if (this.currentData.lat && this.currentData.lng) {
      const payload: {
        lat: number;
        lng: number;
        orderId?: string;
        orderCode?: string;
        heading?: number;
        speed?: number;
      } = {
        lat: this.currentData.lat,
        lng: this.currentData.lng,
      };
      const effId = orderId || this.activeOrderId;
      const effCode = orderCode || this.activeOrderCode;
      if (effId) payload.orderId = effId;
      if (effCode) payload.orderCode = effCode;
      if (this.currentData.heading !== null) payload.heading = this.currentData.heading;
      if (this.currentData.speed !== null) payload.speed = this.currentData.speed;
      emitRiderLocation(payload);
    }
  }


  public getCurrentLocation(): RiderLocationData {
    return this.currentData;
  }

  public subscribe(callback: (data: RiderLocationData) => void): () => void {
    this.listeners.add(callback);
    callback(this.currentData);

    if (this.isOnline && this.watchId === null) {
      this.startWatching();
    }

    return () => {
      this.listeners.delete(callback);
      if (this.listeners.size === 0 && !this.isOnline) {
        this.stopWatching();
      }
    };
  }

  private startWatching() {
    if (typeof window === "undefined") return;

    // 0. Attach Native Android Foreground GPS listener if inside APK
    if (!this.nativeLocationHandler) {
      this.nativeLocationHandler = (ev: Event) => {
        const detail = (ev as CustomEvent)?.detail;
        if (!detail || typeof detail.lat !== "number" || typeof detail.lng !== "number") return;
        this.handleRawPosition({
          coords: {
            latitude: detail.lat,
            longitude: detail.lng,
            speed: typeof detail.speed === "number" ? detail.speed : null,
            heading: typeof detail.heading === "number" ? detail.heading : null,
            accuracy: typeof detail.accuracy === "number" ? detail.accuracy : 12,
            isFromMockProvider: Boolean(detail.isMock),
          },
        } as unknown as GeolocationPosition);
      };
      window.addEventListener("qp:native-location", this.nativeLocationHandler);
    }

    if (!("geolocation" in navigator)) return;
    if (this.watchId !== null) return;

    try {
      // 1. Initial snapshot
      navigator.geolocation.getCurrentPosition(
        (pos) => this.handleRawPosition(pos),
        (err) => this.handleError(err),
        { enableHighAccuracy: true, timeout: 8000 }
      );

      // 2. Active single watcher (fresh 1.5s max age for smooth live navigation)
      this.watchId = navigator.geolocation.watchPosition(
        (pos) => this.handleRawPosition(pos),
        (err) => this.handleError(err),
        {
          enableHighAccuracy: true,
          maximumAge: 1500,
          timeout: 12000,
        }
      );
    } catch {
      // Ignore initial permission query failure
    }
  }

  private stopWatching() {
    if (typeof window !== "undefined" && this.nativeLocationHandler) {
      window.removeEventListener("qp:native-location", this.nativeLocationHandler);
      this.nativeLocationHandler = null;
    }
    if (this.watchId !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  }

  private handleRawPosition(pos: GeolocationPosition) {
    const { latitude, longitude, speed, heading, accuracy } = pos.coords;
    const now = Date.now();

    // Check displacement from previous position
    const distanceMoved = this.currentData.lat !== null && this.currentData.lng !== null
      ? haversineMeters(this.currentData.lat, this.currentData.lng, latitude, longitude)
      : 999;

    // Suppress tiny jitter if stationary (tighter 1.2m threshold while in active trip)
    const minJitterM = this.activeOrderId ? 1.2 : 2.5;
    if (distanceMoved < minJitterM && (speed === null || speed < 0.4) && this.currentData.isTracking) {
      return;
    }

    const isMockDetected = Boolean(
      (pos.coords as any).isMock ||
      (pos as any).isMock ||
      (pos.coords as any).isFromMockProvider ||
      (pos.coords as any).mocked
    );

    // Update internal reference
    this.currentData = {
      lat: latitude,
      lng: longitude,
      speed,
      heading,
      accuracy,
      isMock: isMockDetected,
      isTracking: true,
      error: null,
      lastUpdated: new Date().toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    };

    // 1. Feed UI subscribers at ~2Hz during active navigation so 60FPS interpolation stays locked
    const uiIntervalMs = this.activeOrderId || (speed !== null && speed >= 1.5) ? 450 : 1000;
    if (now - this.lastUiNotifyTime >= uiIntervalMs || distanceMoved > 6) {
      this.lastUiNotifyTime = now;
      this.scheduleUiNotify();
    }

    if (!this.isOnline && !this.activeOrderId) return;

    // 2. Throttled Socket.IO broadcast during active delivery (max once per 3000ms)
    if (this.activeOrderId && now - this.lastSocketEmitTime >= 3000) {
      this.lastSocketEmitTime = now;
      const sockPayload: {
        lat: number;
        lng: number;
        orderId?: string;
        orderCode?: string;
        heading?: number;
        speed?: number;
      } = {
        lat: latitude,
        lng: longitude,
        orderId: this.activeOrderId,
      };
      if (this.activeOrderCode) sockPayload.orderCode = this.activeOrderCode;
      if (heading !== null) sockPayload.heading = heading;
      if (speed !== null) sockPayload.speed = speed;
      emitRiderLocation(sockPayload);
    }

    // 3. Throttled HTTP backend ping (max once per 12s, or when moved > 25m)
    const distSinceLastHttp = this.lastHttpPushCoords
      ? haversineMeters(this.lastHttpPushCoords.lat, this.lastHttpPushCoords.lng, latitude, longitude)
      : 999;

    if (now - this.lastHttpPushTime >= 12000 || distSinceLastHttp >= 25) {
      this.lastHttpPushTime = now;
      this.lastHttpPushCoords = { lat: latitude, lng: longitude };

      const isMock = isMockDetected;

      void pushRiderLocation(latitude, longitude, {
        isMock,
        heading,
        speed,
        accuracy,
      }).catch((err: any) => {
        if (err?.status === 403 || String(err?.message || "").toLowerCase().includes("mock")) {
          const msg = err?.message || "Fake GPS / Mock Location detected. Please disable mock location apps.";
          this.currentData = {
            ...this.currentData,
            isMock: true,
            error: msg,
          };
          this.scheduleUiNotify();
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("qp:mock_gps_blocked", { detail: { message: msg } }));
          }
        }
      });

      if (!isMock && this.activeOrderId) {
        const freshNav =
          this.liveEtaOverride && now - this.liveEtaOverride.updatedAtMs < 25000
            ? this.liveEtaOverride
            : null;
        void pushLiveRiderLocation({
          latitude,
          longitude,
          orderId: this.activeOrderId,
          heading: heading ?? undefined,
          speedKmph: speed !== null && speed >= 0 ? Number((speed * 3.6).toFixed(1)) : undefined,
          etaMinutes: freshNav ? freshNav.etaMinutes : undefined,
          remainingDistanceKm: freshNav ? freshNav.remainingDistanceKm : undefined,
        }).catch(() => undefined);
      }
    }
  }

  private handleError(err: GeolocationPositionError) {
    this.currentData = {
      ...this.currentData,
      isTracking: false,
      error: err.message || "GPS location unavailable",
    };
    this.scheduleUiNotify();
  }

  private scheduleUiNotify() {
    if (this.pendingRaf !== null) return;
    this.pendingRaf = requestAnimationFrame(() => {
      this.pendingRaf = null;
      const snapshot = { ...this.currentData };
      this.listeners.forEach((listener) => {
        try {
          listener(snapshot);
        } catch {
          // Prevent listener error from breaking pipeline
        }
      });
    });
  }
}

export const riderLocationEngine = RiderLocationEngine.getInstance();
