import { useNavigate } from "@tanstack/react-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useRiderContext } from "../context/RiderContext";
import { MapPin } from "lucide-react";
import { fetchRiderOffers, fetchRiderOrder } from "../api/rider/rider-orders-api";
import {
  fetchRiderDashboard,
} from "../api/rider/rider-dashboard-api";
import { fetchRiderProfile, resolveRiderPhotoUrl } from "../api/rider/rider-profile-api";
import { fetchRiderWallet } from "../api/rider/rider-wallet-api";

import { CaptainTopBar } from "../components/layout/CaptainTopBar";
import { CaptainSidebarDrawer } from "../components/layout/CaptainSidebarDrawer";
import { fetchUnreadCount } from "../api/rider/rider-notifications-api";
import { CaptainHomeOfflineScreen } from "../components/home/CaptainHomeOfflineScreen";
import { CaptainOnlineMapView } from "../components/map/CaptainOnlineMapView";
import { CaptainRateCardModal } from "../components/home/CaptainRateCardModal";
import { CaptainReferralModal } from "../components/layout/CaptainReferralModal";
import { CaptainSpotlightTour } from "../components/tutorial/CaptainSpotlightTour";
import { RiderBottomNav } from "../components/RiderBottomNav";
import { formatCaptainId } from "../lib/format-ids";
import { useLanguage } from "../lib/i18n";
import {
  playDutyToggleSound,
  playOrderAlertSound,
  speakDutyStatus,
  speakOrderAlert,
  triggerHaptic,
  unlockAudioContext,
} from "../lib/captain-audio";
import {
  subscribeRiderOffers,
  subscribeRiderStatus,
  subscribeRiderWallet,
  subscribeRiderOrders,
} from "../lib/rider-socket";
import { riderLocationEngine } from "../lib/rider-location-service";
import {
  bringAppToFront,
  canDrawOverlays,
  hasCompletedCaptainPermissions,
  isBackgroundLocationGranted,
  isBatteryOptimizationIgnored,
  isNativeAndroidApp,
  registerGlobalNavigationHook,
  setCaptainOnlineStatus,
  startFloatingBubble,
  stopFloatingBubble,
} from "../lib/captain-device-opt";

export function RiderDashboardScreen() {
  const navigate = useNavigate();
  const { session, isOnline, setOnline, syncOnlineState, getDutyEpoch, signOut } = useRiderContext();
  const { t } = useLanguage();

  // Sync duty status with native Android floating overlay engine
  useEffect(() => {
    setCaptainOnlineStatus(Boolean(isOnline));
  }, [isOnline]);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [dutyLoading, setDutyLoading] = useState(false);
  const [todayEarnings, setTodayEarnings] = useState(0);
  const [todayDeliveries, setTodayDeliveries] = useState(0);
  const [walletBalance, setWalletBalance] = useState(0);
  const [lastOrderEarnings, setLastOrderEarnings] = useState(0);
  const [isRateCardOpen, setIsRateCardOpen] = useState(false);
  const [isReferralModalOpen, setIsReferralModalOpen] = useState(false);
  const [captainName, setCaptainName] = useState(() => {
    const name = session?.fullName;
    return name && name !== "Delivery Captain" && name !== "Delivery Partner" ? name : "Captain";
  });
  const [captainId, setCaptainId] = useState(() => {
    const rid = session?.riderId;
    return rid && rid !== "CAP-100101" && rid !== "CP-9821" && rid !== "RDR-8821" ? formatCaptainId(rid) : "";
  });
  const [captainPhoto, setCaptainPhoto] = useState(() =>
    typeof window !== "undefined"
      ? resolveRiderPhotoUrl(window.localStorage.getItem("qp_rider_profile_photo"))
      : ""
  );

  useEffect(() => {
    const onPhotoUpdated = (e: Event) => {
      const next = resolveRiderPhotoUrl((e as CustomEvent)?.detail?.url);
      if (next) setCaptainPhoto(next);
    };
    window.addEventListener("qp:rider_photo_updated", onPhotoUpdated);
    return () => window.removeEventListener("qp:rider_photo_updated", onPhotoUpdated);
  }, []);
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [savedActiveOrder, setSavedActiveOrder] = useState<any>(null);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [isOwnFleetStaff, setIsOwnFleetStaff] = useState(
    () => String(session?.riderType || "").toLowerCase() === "partner_own_fleet" || Boolean(session?.isOwnFleetStaff)
  );
  const [employerPartnerName, setEmployerPartnerName] = useState(
    () => String(session?.employerPartnerName || "")
  );
  const [shopCashCollected, setShopCashCollected] = useState(0);

  useEffect(() => {
    const unsub = riderLocationEngine.subscribe((loc) => {
      if (loc.lat && loc.lng) {
        setCurrentCoords({ lat: loc.lat, lng: loc.lng });
      }
    });
    return () => unsub();
  }, []);

  const geoWatchIdRef = useRef<number | null>(null);

  // Restore saved active order safely and verify live server status
  useEffect(() => {
    const handleActiveUpdate = (e: any) => {
      setSavedActiveOrder(e?.detail || null);
    };
    window.addEventListener("qp:active_order_updated", handleActiveUpdate);

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === "qp_active_rider_order") {
        if (!e.newValue) {
          setSavedActiveOrder(null);
        } else {
          try {
            setSavedActiveOrder(JSON.parse(e.newValue));
          } catch {}
        }
      }
    };
    window.addEventListener("storage", handleStorageChange);

    // Live socket listener for instant order/ride cancellation
    const unsubOrders = subscribeRiderOrders((eventData: any) => {
      const evType = eventData?.event || "";
      const stat = String(eventData?.status || "").toLowerCase();
      if (evType === "order.cancelled" || evType === "ride.cancelled" || stat === "cancelled") {
        const cancelledId = String(eventData?.orderId || eventData?.id || eventData?._id || "");
        setSavedActiveOrder((current: any) => {
          if (!current) return null;
          const currentId = String(current.orderId || current.id || "");
          if (!cancelledId || cancelledId === currentId) {
            try {
              localStorage.removeItem("qp_active_rider_order");
              localStorage.removeItem("qp_active_delivery_order");
              window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: null }));
            } catch {}
            return null;
          }
          return current;
        });
      }
    });

    try {
      const saved = localStorage.getItem("qp_active_rider_order");
      if (saved) {
        const parsed = JSON.parse(saved);
        setSavedActiveOrder(parsed);

        const targetId = parsed.orderId || parsed.id;
        if (targetId && !String(targetId).startsWith("TEST-")) {
          fetchRiderOrder(targetId)
            .then((serverOrder: any) => {
              if ((serverOrder as any)?._fromOfflineCache) return;
              const s = String(serverOrder?.canonicalStatus || serverOrder?.status || "").toLowerCase();
              const isCompletedDelivered = s === "completed" && Boolean(serverOrder?.deliveredAt || serverOrder?.deliveryOtpVerified);
              if (
                ["delivered", "delivery_otp_verified", "cancelled", "failed", "delivery_rider_reassigning", "delivery_reassignment_required"].includes(s) ||
                isCompletedDelivered
              ) {
                localStorage.removeItem("qp_active_rider_order");
                localStorage.removeItem("qp_active_delivery_order");
                setSavedActiveOrder(null);
              }
            })
            .catch((err: any) => {
              const st = err?.status || err?.statusCode;
              if (st === 404 || st === 410) {
                localStorage.removeItem("qp_active_rider_order");
                localStorage.removeItem("qp_active_delivery_order");
                setSavedActiveOrder(null);
              }
            });
        }
      }
    } catch {}

    return () => {
      window.removeEventListener("qp:active_order_updated", handleActiveUpdate);
      window.removeEventListener("storage", handleStorageChange);
      unsubOrders();
    };
  }, []);

  const loadRealDataInFlightRef = useRef(false);
  const lastLoadRealDataAtRef = useRef(0);

  // Load real metrics from backend without echoing setOnline back to POST /api/rider/online
  const loadRealData = useCallback(async () => {
    const now = Date.now();
    if (loadRealDataInFlightRef.current || now - lastLoadRealDataAtRef.current < 800) {
      return;
    }
    loadRealDataInFlightRef.current = true;
    lastLoadRealDataAtRef.current = now;
    const reqEpoch = getDutyEpoch();
    try {
      const [dashRes, profileRes, offersRes, unreadRes, walletRes] = await Promise.all([
        fetchRiderDashboard().catch(() => null),
        fetchRiderProfile().catch(() => null),
        fetchRiderOffers().catch(() => []),
        fetchUnreadCount().catch(() => 0),
        fetchRiderWallet().catch(() => null),
      ]);

      if (profileRes) {
        const pName = profileRes.fullName || profileRes.name;
        if (pName && pName !== "Delivery Captain" && pName !== "Delivery Partner") {
          setCaptainName(pName);
        }
        const pId = profileRes.riderId || profileRes.id || session?.riderId;
        if (pId && pId !== "CAP-100101" && pId !== "CP-9821") {
          setCaptainId(formatCaptainId(pId));
        }
        const pPhoto = resolveRiderPhotoUrl(
          profileRes.profilePhoto || profileRes.photoUrl || profileRes.selfieUrl || profileRes.avatar
        );
        if (pPhoto) {
          setCaptainPhoto(pPhoto);
        }
        if (profileRes.isOnline !== undefined) {
          syncOnlineState(Boolean(profileRes.isOnline), reqEpoch);
        }
        if (profileRes.riderType) {
          setIsOwnFleetStaff(String(profileRes.riderType).toLowerCase() === "partner_own_fleet");
        }
        if (profileRes.employerPartnerName) {
          setEmployerPartnerName(String(profileRes.employerPartnerName));
        }
      }

      if (walletRes) {
        const nextBal = Number(walletRes.availableBalance ?? (walletRes as any).balance ?? 0);
        setWalletBalance(nextBal);
        try {
          localStorage.setItem("qp_wallet_balance", String(nextBal));
        } catch {}
      }

      if (Array.isArray(offersRes)) {
        setPendingOrdersCount(offersRes.length);
      }

      if (typeof unreadRes === "number") {
        setUnreadNotifCount(unreadRes);
      }

      if (dashRes) {
        const nextToday = Number(dashRes.todayEarnings ?? (dashRes as any).metrics?.earningsToday ?? 0);
        setTodayEarnings(nextToday);
        try {
          localStorage.setItem("qp_today_earnings", String(nextToday));
        } catch {}
        setTodayDeliveries(
          Number(dashRes.todayDeliveries ?? (dashRes as any).metrics?.deliveriesCompletedToday ?? 0)
        );
        if ((dashRes as any).lastOrderEarnings !== undefined) {
          setLastOrderEarnings(Number((dashRes as any).lastOrderEarnings || 0));
        }
        if (dashRes.isOwnFleetStaff !== undefined || dashRes.riderType) {
          setIsOwnFleetStaff(
            Boolean(dashRes.isOwnFleetStaff) ||
              String(dashRes.riderType || "").toLowerCase() === "partner_own_fleet"
          );
        }
        if (dashRes.employerPartnerName) {
          setEmployerPartnerName(String(dashRes.employerPartnerName));
        }
        if (dashRes.shopCashCollectedToday !== undefined) {
          setShopCashCollected(Number(dashRes.shopCashCollectedToday || 0));
        }
      }
    } catch {
      // quiet fallback
    } finally {
      loadRealDataInFlightRef.current = false;
    }
  }, [syncOnlineState, getDutyEpoch, session?.riderId]);

  useEffect(() => {
    loadRealData();
  }, [loadRealData]);

  // Real-time Socket.IO subscription for instant dashboard metrics & profile sync
  useEffect(() => {
    const myFormattedId = session?.riderId ? formatCaptainId(session.riderId).toUpperCase() : "";
    const myRawId = String(
      session?.riderId || (session as any)?.account?.linkedId || (session as any)?.account?.id || ""
    ).toUpperCase();
    const unsubStatus = subscribeRiderStatus((data: any) => {
      if (data) {
        const evIds = [data.riderId, data.id, data.rawRiderId]
          .map((v) => String(v || "").trim().toUpperCase())
          .filter(Boolean);
        if (evIds.length > 0 && myRawId && !evIds.some((id) => id === myRawId || id === myFormattedId || formatCaptainId(id).toUpperCase() === myFormattedId)) {
          return;
        }
      }
      loadRealData();
    });
    const unsubOffers = subscribeRiderOffers(() => {
      loadRealData();
    });
    const unsubWallet = subscribeRiderWallet(() => {
      loadRealData();
    });

    return () => {
      unsubStatus();
      unsubOffers();
      unsubWallet();
    };
  }, [loadRealData]);

  // Instant sync on foreground resume / visibility / Capacitor appStateChange
  useEffect(() => {
    const handleSync = () => {
      loadRealData();
    };
    window.addEventListener("visibilitychange", handleSync);
    window.addEventListener("focus", handleSync);

    let removeCapacitorListener: (() => void) | undefined;
    if (typeof window !== "undefined") {
      import("@capacitor/app")
        .then(({ App }) => {
          const handle = App.addListener("appStateChange", ({ isActive }) => {
            if (isActive) {
              loadRealData();
            }
          });
          removeCapacitorListener = () => {
            handle.then((h) => h.remove()).catch(() => {});
          };
        })
        .catch(() => {});
    }

    // Periodic polling for real-time notification badge updates
    const timer = setInterval(() => {
      fetchUnreadCount().then(setUnreadNotifCount).catch(() => {});
    }, 25000);

    return () => {
      clearInterval(timer);
      window.removeEventListener("visibilitychange", handleSync);
      window.removeEventListener("focus", handleSync);
      removeCapacitorListener?.();
    };
  }, [loadRealData]);

  // GPS Geolocation Tracking via High-Performance Engine
  useEffect(() => {
    riderLocationEngine.setOnline(isOnline);
    const unsubscribe = riderLocationEngine.subscribe((data) => {
      if (data.lat !== null && data.lng !== null) {
        setCurrentCoords({ lat: data.lat, lng: data.lng });
      }
    });
    return unsubscribe;
  }, [isOnline]);

  // Hook up global navigation for Floating Bubble taps
  useEffect(() => {
    return registerGlobalNavigationHook((targetRoute) => {
      navigate({ to: targetRoute as any });
    });
  }, [navigate]);

  // Ensure Floating Bubble matches duty state on launch safely
  useEffect(() => {
    if (isOnline) {
      if (canDrawOverlays()) {
        const timer = setTimeout(() => {
          startFloatingBubble();
        }, 500);
        return () => clearTimeout(timer);
      }
    } else {
      stopFloatingBubble();
    }
    return undefined;
  }, [isOnline]);

  // Permissions Gate: After login/registration, captain is guided to permissions page once.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (hasCompletedCaptainPermissions()) return;

    if (isNativeAndroidApp()) {
      const bgOk = isBackgroundLocationGranted();
      const batteryOk = isBatteryOptimizationIgnored();
      const overlayOk = canDrawOverlays();
      if (!bgOk || !batteryOk || !overlayOk) {
        navigate({ to: "/permissions" });
      } else {
        localStorage.setItem("qp_captain_permissions_allowed", "1");
      }
    } else {
      navigate({ to: "/permissions" });
    }
  }, [navigate]);

  // Handle Duty Toggle: updates backend first/with rollback on rejection
  const handleToggleDuty = async (overrideState?: boolean | any) => {
    if (dutyLoading) return;
    unlockAudioContext();
    const prevState = Boolean(isOnline);
    const nextState = typeof overrideState === "boolean" ? overrideState : !prevState;
    triggerHaptic(45);

    setDutyLoading(true);
    playDutyToggleSound(nextState);
    speakDutyStatus(nextState);

    try {
      await setOnline(nextState);
      if (!nextState) {
        setCaptainOnlineStatus(false);
        stopFloatingBubble();
      } else {
        setCaptainOnlineStatus(true);
        if (canDrawOverlays()) {
          startFloatingBubble();
        }
      }
    } catch (err: any) {
      // Backend rejected or failed (RiderContext already reverted state cleanly)
      setCaptainOnlineStatus(prevState);
      if (!prevState) {
        stopFloatingBubble();
      }
      toast.error(err?.message || t("Could not update duty status. Please try again."));
    } finally {
      setDutyLoading(false);
    }
  };

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-white shadow-2xl overflow-hidden text-neutral-900 select-none">
      {/* 1. Left Slide-Out Hamburger Drawer */}
      <CaptainSidebarDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        captainName={captainName}
        captainId={captainId}
        captainPhoto={captainPhoto}
        onLogout={() => {
          setIsDrawerOpen(false);
          signOut();
          navigate({ to: "/auth", replace: true });
        }}
        onOpenLanguage={() => {
          setIsDrawerOpen(false);
          navigate({ to: "/language" });
        }}
        onOpenOnboarding={() => {
          setIsDrawerOpen(false);
          navigate({ to: "/onboarding" });
        }}
      />

      {/* 2. Top Header Bar ONLY when Offline (Online uses full-bleed free-size map with floating Menu + Bell) */}
      {!isOnline && (
        <CaptainTopBar
          isOnline={isOnline}
          onToggleDuty={() => handleToggleDuty(!isOnline)}
          onOpenDrawer={() => {
            triggerHaptic(20);
            navigate({ to: "/menu" });
          }}
          captainPhoto={captainPhoto}
          onOpenNotifications={() => navigate({ to: "/notifications" })}
          onOpenEarnings={() => navigate({ to: "/wallet" })}
          onOpenRateCard={() => setIsRateCardOpen(true)}
          todayEarnings={todayEarnings}
          todayDeliveries={todayDeliveries}
          walletBalance={walletBalance}
          lastOrderEarnings={lastOrderEarnings}
          notificationCount={unreadNotifCount}
          loading={dutyLoading}
          isOwnFleetStaff={isOwnFleetStaff}
          employerPartnerName={employerPartnerName}
          shopCashCollected={shopCashCollected}
        />
      )}

      {/* 3. Screen Switcher: Offline Home vs Online Free-Size Map */}
      {!isOnline ? (
        <CaptainHomeOfflineScreen
          todayEarnings={todayEarnings}
          todayDeliveries={todayDeliveries}
          walletBalance={walletBalance}
          captainName={captainName}
          loading={dutyLoading}
          onGoOnline={() => handleToggleDuty(true)}
          onOpenReferralModal={() => setIsReferralModalOpen(true)}
          onOpenRateCard={() => setIsRateCardOpen(true)}
          isOwnFleetStaff={isOwnFleetStaff}
          employerPartnerName={employerPartnerName}
          shopCashCollected={shopCashCollected}
        />
      ) : (
        <CaptainOnlineMapView
          currentCoords={currentCoords}
          todayEarnings={todayEarnings}
          todayDeliveries={todayDeliveries}
          walletBalance={walletBalance}
          captainName={captainName}
          pendingOrdersCount={pendingOrdersCount}
          notificationCount={unreadNotifCount}
          loading={dutyLoading}
          isOwnFleetStaff={isOwnFleetStaff}
          employerPartnerName={employerPartnerName}
          shopCashCollected={shopCashCollected}
          captainPhoto={captainPhoto}
          onOpenDrawer={() => {
            triggerHaptic(20);
            navigate({ to: "/menu" });
          }}
          onOpenNotifications={() => navigate({ to: "/notifications" })}
          onGoOffline={() => handleToggleDuty(false)}
          onOpenOrders={() => navigate({ to: "/orders" })}
          onOpenRateCard={() => setIsRateCardOpen(true)}
          onRecenter={() => {
            window.dispatchEvent(new CustomEvent("qp:recenter_rider_map"));
          }}
        />
      )}

      {/* 4. 2-Tab Rapido Captain Bottom Navigation with live badge count on Orders */}
      <RiderBottomNav active="dashboard" ordersBadgeCount={pendingOrdersCount} />

      {/* 5. Root Modal Overlays */}
      <CaptainRateCardModal
        isOpen={isRateCardOpen}
        onClose={() => setIsRateCardOpen(false)}
      />
      <CaptainReferralModal
        isOpen={isReferralModalOpen}
        onClose={() => setIsReferralModalOpen(false)}
      />
      <CaptainSpotlightTour
        suppressAutoStart={Boolean(isOnline || pendingOrdersCount > 0 || savedActiveOrder)}
      />
    </div>
  );
}
