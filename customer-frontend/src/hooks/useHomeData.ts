/**
 * useHomeData — Home Screen state management.
 *
 * Owns the full Home load lifecycle: initial load, per-section loading and
 * error state, pull-to-refresh, network awareness and auto-retry when the
 * device comes back online. The screen stays presentational.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { isOnline, onNetworkChange } from "@/api/customer/api/network";
import {
  emptySections,
  initialSections,
  invalidateHomeCache,
  loadHome,
  type HomeSections,
  type SectionKey,
} from "@/api/customer/services/home-service";
import { changeLocation, refreshLocationFromGps, readLocation } from "@/api/customer/services/location-service";
import { greetingFor } from "@/api/customer/services/profile-service";
import type { SavedLocation } from "@/api/customer/location";
import { onRealtimeEvent } from "@/api/core/socket-client";

export type UseHomeData = {
  sections: HomeSections;
  greeting: string;
  /** True until the very first load settles. */
  initialLoading: boolean;
  refreshing: boolean;
  online: boolean;
  /** True when every section failed — the screen shows a full error state. */
  failed: boolean;
  refresh: () => Promise<void>;
  retry: () => Promise<void>;
  useCurrentLocation: () => Promise<void>;
  setLocation: (location: SavedLocation) => void;
};

export function useHomeData(): UseHomeData {
  // Use emptySections on SSR/initial hydration so server and client DOM are 100% identical
  const [sections, setSections] = useState<HomeSections>(() => emptySections());
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [online, setOnline] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const autoDetectTriggered = useRef(false);

  useEffect(() => {
    // Populate cache on client immediately after hydration completes (avoids React #418 error)
    const cached = initialSections();
    const hasCachedData = Boolean(
      cached.categories?.data?.length ||
      cached.banners?.data?.length ||
      cached.partners?.data?.length
    );
    setSections(cached);
    if (hasCachedData) {
      setInitialLoading(false);
    }
  }, []);

  const applySection = useCallback(
    <K extends SectionKey>(key: K, state: HomeSections[K]) => {
      setSections((prev) => ({ ...prev, [key]: state }));
    },
    [],
  );

  const load = useCallback(
    async (options: { forceRefresh?: boolean } = {}) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (options.forceRefresh) setSections(initialSections());

      try {
        await loadHome({
          forceRefresh: options.forceRefresh ?? false,
          signal: controller.signal,
          onSection: applySection,
        });
      } finally {
        if (!controller.signal.aborted) setInitialLoading(false);
      }
    },
    [applySection],
  );

  const refresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    invalidateHomeCache();
    try {
      await load({ forceRefresh: true });
    } finally {
      setRefreshing(false);
    }
  }, [load, refreshing]);

  const retry = useCallback(async () => {
    setInitialLoading(true);
    await load({ forceRefresh: true });
  }, [load]);

  const useCurrentLocation = useCallback(async () => {
    const prevLoc = readLocation() ?? null;
    applySection("location", { data: prevLoc, loading: true, error: null });
    try {
      const location = await refreshLocationFromGps({ allowFallback: true });
      applySection("location", { data: location, loading: false, error: null });
      await load({ forceRefresh: true });
    } catch {
      applySection("location", {
        data: prevLoc,
        loading: false,
        error: "Unable to detect your device location. Please enable GPS.",
      });
    }
  }, [applySection, load]);

  const setLocation = useCallback(
    (location: SavedLocation) => {
      const tagged: SavedLocation = { ...location, source: location.source || "manual" };
      changeLocation(tagged);
      applySection("location", { data: tagged, loading: false, error: null });
      void load({ forceRefresh: true });
    },
    [applySection, load],
  );

  useEffect(() => {
    setOnline(isOnline());
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  // Network awareness: auto-retry once connectivity returns.
  useEffect(() => {
    return onNetworkChange((next) => {
      setOnline(next);
      if (next) void load({ forceRefresh: true });
    });
  }, [load]);

  // Real-time catalog and partner sync: instant card patch + debounced cache-busted re-fetch
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleReload = () => {
      invalidateHomeCache();
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void load({ forceRefresh: true });
      }, 250);
    };
    const handlePartnerStatus = (payload: any) => {
      const pid = String(payload?.partnerId || payload?.id || "").trim();
      if (pid && typeof payload?.isOnline === "boolean") {
        const nextOpen = Boolean(payload.isOnline && (payload.isStoreOpen ?? true));
        setSections((prev) => {
          if (!Array.isArray(prev.partners.data)) return prev;
          return {
            ...prev,
            partners: {
              ...prev.partners,
              data: prev.partners.data.map((p) =>
                p.id === pid
                  ? {
                      ...p,
                      open: nextOpen,
                      status: nextOpen ? "open" : "closed",
                      acceptingNewOrders: nextOpen,
                    }
                  : p,
              ),
            },
          };
        });
      }
      scheduleReload();
    };
    const unsubStatus = onRealtimeEvent("partner.status_changed", handlePartnerStatus);
    const unsubCatalog = onRealtimeEvent("catalog.updated", scheduleReload);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubStatus();
      unsubCatalog();
    };
  }, [load]);

  // Auto-detect real live device GPS location on start if no valid city saved yet
  useEffect(() => {
    if (autoDetectTriggered.current) return;
    const saved = readLocation();
    if (!saved || !saved.city || saved.area === "Current Location") {
      autoDetectTriggered.current = true;
      void useCurrentLocation();
    }
  }, [useCurrentLocation]);

  const settled = Object.values(sections).filter((section) => !section.loading);
  const failed =
    settled.length > 0 && settled.every((section) => section.error !== null && section.data === null);

  return {
    sections,
    greeting: greetingFor(),
    initialLoading,
    refreshing,
    online,
    failed,
    refresh,
    retry,
    useCurrentLocation,
    setLocation,
  };
}
