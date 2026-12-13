import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { useRiderContext } from "../../context/RiderContext";
import { subscribeRiderOffers, subscribeRiderOrders } from "../../lib/rider-socket";
import { acceptRiderOrder, fetchRiderOffers } from "../../api/rider/rider-orders-api";
import { consumePendingOfferAction, stopBackgroundOrderRing } from "../../lib/captain-device-opt";
import {
  playTripAssignedBell,
  playOrderAlertSound,
  playOrderCancelledBell,
  stopOrderCancelledBell,
  speakOrderCancelled,
  speakLaundryReadyForDelivery,
  stopOrderAlertSound,
  unlockAudioContext,
} from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";
import { FlashTripOfferModal, type FlashOfferData } from "./FlashTripOfferModal";
import {
  CancelledOrderAlertBanner,
  type CancelledOrderAlertInfo,
} from "./CancelledOrderAlertBanner";

const MAX_CANCEL_BELL_AGE_MS = 120_000; // Block stale (>= 2 min, e.g. 3 hr old) cancel bells
const OFFER_SUPPRESS_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const CANCEL_DEDUP_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function readPersistedTtlSet(storageKey: string): Map<string, number> {
  const result = new Map<string, number>();
  if (typeof window === "undefined") return result;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return result;
    const parsed = JSON.parse(raw) as Record<string, number>;
    const now = Date.now();
    for (const [k, exp] of Object.entries(parsed)) {
      if (typeof exp === "number" && exp > now) result.set(k, exp);
    }
  } catch {}
  return result;
}

function writePersistedTtlEntry(storageKey: string, key: string, ttlMs: number): void {
  if (typeof window === "undefined" || !key) return;
  try {
    const map = readPersistedTtlSet(storageKey);
    map.set(key, Date.now() + ttlMs);
    window.localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(map.entries())));
  } catch {}
}

export const GlobalOrderDispatchListener: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const tRef = useRef(t);
  tRef.current = t;
  const { session, isOnline } = useRiderContext();
  const lastDispatchedOrderIdRef = useRef<string | null>(null);
  const acceptedOrderIdsRef = useRef<Set<string>>(new Set());
  const declinedOrderIdsRef = useRef<Set<string>>(new Set());
  const seenOfferKeysRef = useRef<Set<string>>(new Set());
  const cancelledAlertedRef = useRef<Set<string>>(new Set());
  const [activeFlashOffer, setActiveFlashOffer] = useState<FlashOfferData | null>(null);
  const [cancelledAlert, setCancelledAlert] = useState<CancelledOrderAlertInfo | null>(null);
  const activeFlashOfferRef = useRef<FlashOfferData | null>(null);

  const isRecentlyDeclined = (id: string) => {
    if (!id) return false;
    if (declinedOrderIdsRef.current.has(id)) return true;
    return readPersistedTtlSet("qp_declined_offers_v1").has(id);
  };

  const rememberDeclined = (id: string) => {
    if (!id) return;
    declinedOrderIdsRef.current.add(id);
    writePersistedTtlEntry("qp_declined_offers_v1", id, OFFER_SUPPRESS_TTL_MS);
  };

  const getOfferKeys = (offer: any): string[] => {
    if (!offer) return [];
    const targetId = String(offer.orderId || offer.id || offer.rideId || "").trim();
    const rideId = String(offer.rideId || "").trim();
    const offerId = String(offer.offerId || "").trim();
    const leg = String(offer.rideType || (offer.type === "delivery" ? "delivery" : "pickup")).trim();
    const wave = String(offer.wave ?? offer.waveNumber ?? offer.offerId ?? "1").trim();
    return Array.from(
      new Set(
        [
          targetId ? `${targetId}:${leg}:${wave}` : "",
          targetId ? `${targetId}:${leg}` : "",
          offerId,
          rideId,
        ].filter(Boolean)
      )
    );
  };

  const hasOfferAlreadyBeenHandled = (offer: any): boolean => {
    if (!offer) return true;
    const targetId = String(offer.orderId || offer.id || offer.rideId || "").trim();
    const leg = String(offer.rideType || (offer.type === "delivery" ? "delivery" : "pickup")).trim();
    const wave = String(offer.wave ?? offer.waveNumber ?? offer.offerId ?? "1").trim();
    const legKey = `${targetId}:${leg}`;
    const waveKey = `${targetId}:${leg}:${wave}`;
    const offerId = String(offer.offerId || "").trim();
    const rideId = String(offer.rideId || "").trim();

    if (targetId && (isRecentlyDeclined(targetId) || isRecentlyDeclined(legKey))) return true;
    if (offerId && isRecentlyDeclined(offerId)) return true;
    if (rideId && isRecentlyDeclined(rideId)) return true;

    const acceptedPersisted = readPersistedTtlSet("qp_accepted_legs_v1");
    if (
      acceptedOrderIdsRef.current.has(legKey) ||
      acceptedPersisted.has(legKey) ||
      (rideId && (acceptedOrderIdsRef.current.has(rideId) || acceptedPersisted.has(rideId)))
    ) {
      return true;
    }

    const seenPersisted = readPersistedTtlSet("qp_seen_rider_offers_v1");
    if (
      seenOfferKeysRef.current.has(waveKey) ||
      seenPersisted.has(waveKey) ||
      (offerId && (seenOfferKeysRef.current.has(offerId) || seenPersisted.has(offerId)))
    ) {
      return true;
    }
    return false;
  };

  const rememberSeenOffer = (offer: any) => {
    const targetId = String(offer?.orderId || offer?.id || offer?.rideId || "").trim();
    const leg = String(offer?.rideType || (offer?.type === "delivery" ? "delivery" : "pickup")).trim();
    const wave = String(offer?.wave ?? offer?.waveNumber ?? offer?.offerId ?? "1").trim();
    const waveKey = `${targetId}:${leg}:${wave}`;
    const offerId = String(offer?.offerId || "").trim();
    if (targetId) {
      seenOfferKeysRef.current.add(waveKey);
      writePersistedTtlEntry("qp_seen_rider_offers_v1", waveKey, OFFER_SUPPRESS_TTL_MS);
    }
    if (offerId) {
      seenOfferKeysRef.current.add(offerId);
      writePersistedTtlEntry("qp_seen_rider_offers_v1", offerId, OFFER_SUPPRESS_TTL_MS);
    }
  };

  const isFreshCancellation = (rawTimestamp: any): boolean => {
    if (!rawTimestamp) return true; // Real-time socket events without clock skew default fresh
    const parsedMs = Date.parse(String(rawTimestamp));
    if (!Number.isFinite(parsedMs)) return true;
    const ageMs = Date.now() - parsedMs;
    return ageMs <= MAX_CANCEL_BELL_AGE_MS;
  };

  const hasCancelBellAlreadyAlerted = (orderId: string): boolean => {
    if (!orderId) return false;
    if (cancelledAlertedRef.current.has(orderId)) return true;
    return readPersistedTtlSet("qp_cancel_bell_alerted_v1").has(orderId);
  };

  const rememberCancelBellAlerted = (orderId: string) => {
    if (!orderId) return;
    cancelledAlertedRef.current.add(orderId);
    writePersistedTtlEntry("qp_cancel_bell_alerted_v1", orderId, CANCEL_DEDUP_TTL_MS);
  };

  useEffect(() => {
    // Only listen for incoming orders if rider is registered, approved, authenticated, and online
    const hasAuth = Boolean(
      session?.token &&
        session.isOnboarded &&
        session.isVerified &&
        !session.isSuspended
    );
    if (!hasAuth || !isOnline) return;

    const handleIncomingOffer = (offer: any) => {
      if (!offer) return;

      const targetId = String(offer.orderId || offer.id || offer.rideId || "");
      const offerId = String(offer.offerId || targetId || `offer-${Date.now()}`);
      const legKey = `${targetId}:${offer.rideType || (offer.type === "delivery" ? "delivery" : "pickup")}`;

      // Permanently skip already shown, accepted (same leg), or declined/expired offers
      if (hasOfferAlreadyBeenHandled(offer)) {
        return;
      }

      // Check if rider already has THIS SAME leg active in local storage (allow Ride 2 delivery to ring!)
      const incomingRideType = String(offer.rideType || (offer.type === "delivery" ? "delivery" : "pickup"));
      try {
        const saved = localStorage.getItem("qp_active_rider_order");
        if (saved) {
          const parsed = JSON.parse(saved);
          const sameOrder = parsed && (String(parsed.orderId) === targetId || String(parsed.id) === targetId);
          const sameLeg = (parsed?.rideType || "pickup") === incomingRideType;
          if (sameOrder && sameLeg) {
            return;
          }
        }
      } catch { }

      // If an offer modal is already actively showing on screen, or this order is already dispatched, don't interrupt
      if (activeFlashOfferRef.current !== null || lastDispatchedOrderIdRef.current === targetId) {
        return;
      }

      // If event was a lifecycle ping without fare, fetch latest offers
      if (!offer.fare && !offer.estimatedEarning && targetId) {
        fetchRiderOffers()
          .then((offers) => {
            if (Array.isArray(offers) && offers.length > 0) {
              const fresh = offers.find((o) => !hasOfferAlreadyBeenHandled(o));
              if (fresh) handleIncomingOffer(fresh);
            }
          })
          .catch(() => { });
        return;
      }

      // Ignore terminal or finished order states
      const ordStatus = String(offer.orderStatus || offer.status || "").toLowerCase();
      if (ordStatus === "cancelled" || ordStatus === "completed" || ordStatus === "rejected" || ordStatus === "expired") {
        return;
      }

      lastDispatchedOrderIdRef.current = targetId;
      rememberSeenOffer(offer);

      const isExpress = Boolean(offer.isExpress || offer.express || (offer.rideDoc && offer.rideDoc.isExpress));
      const rawBonus = offer.riderExpressBonus ?? (offer.rideDoc && offer.rideDoc.riderExpressBonus);
      const riderBonus = isExpress ? (rawBonus !== undefined && rawBonus !== null ? Number(rawBonus) : 0) : 0;
      const fare = Number(offer.fare || offer.estimatedEarning || 45);
      const explicitBaseFare =
        offer.baseFare !== undefined && offer.baseFare !== null ? Number(offer.baseFare) : undefined;
      const pickupTitle = offer.pickupTitle || offer.pickupAddress || "Customer Pickup";
      const dropTitle = offer.dropTitle || offer.dropAddress || "QuickPress Partner Store";

      const flashData: FlashOfferData = {
        offerId: offerId,
        orderId: targetId,
        rideId: String(offer.rideId || targetId),
        orderCode: String(offer.orderCode || (targetId ? targetId.slice(-6).toUpperCase() : "TRIP")),
        rideType: offer.rideType || "pickup",
        ...(explicitBaseFare !== undefined ? { baseFare: explicitBaseFare } : {}),
        fare: fare,
        isExpress: isExpress,
        riderExpressBonus: riderBonus,
        pickupTitle: pickupTitle,
        pickupAddress: offer.pickupAddress || pickupTitle,
        dropTitle: dropTitle,
        dropAddress: offer.dropAddress || dropTitle,
        pickupDistanceKm: Number(offer.pickupDistanceKm || offer.distanceKm || 1.2),
        dropDistanceKm: Number(offer.dropDistanceKm || 2.5),
        customerName: offer.customerName || "Customer",
        customerPhone: offer.customerPhone || "",
        partnerName: offer.partnerName || "QuickPress Partner Store",
        partnerPhone: offer.partnerPhone || "",
        partnerAddress: offer.partnerAddress || offer.dropAddress || "",
        paymentMode: offer.paymentMode || "cod",
        amount: Number(offer.amount || fare),
        items: offer.items || [],
        placedAt: offer.placedAt || new Date().toISOString(),
        otp: offer.otp,
        pickupOtp: offer.pickupOtp,
        deliveryOtp: offer.deliveryOtp,
        dispatchOtp: offer.dispatchOtp,
        customerCoords: offer.customerCoords,
        partnerCoords: offer.partnerCoords,
        pickupCoords: offer.pickupCoords,
        dropCoords: offer.dropCoords,
        wave: offer.wave !== undefined ? Number(offer.wave) : undefined,
        proximityTier: offer.proximityTier,
        proximityBadge: offer.proximityBadge,
        estimatedArrivalMinutes: offer.estimatedArrivalMinutes !== undefined ? Number(offer.estimatedArrivalMinutes) : undefined,
        waveTimeoutSeconds: offer.waveTimeoutSeconds !== undefined ? Number(offer.waveTimeoutSeconds) : undefined,
        expiresAt: offer.expiresAt ? String(offer.expiresAt) : undefined,
        fareBreakdown: offer.fareBreakdown,
        fareBreakdownText: offer.fareBreakdownText || (offer.fareBreakdown ? offer.fareBreakdown.breakdownText : undefined),
      };

      // Do not pop modal if the offer has already expired
      if (flashData.expiresAt) {
        const expMs = Date.parse(flashData.expiresAt);
        if (Number.isFinite(expMs) && expMs <= Date.now()) {
          return;
        }
      }

      // Trigger Flash Offer Modal (FlashTripOfferModal handles the siren, language speech, and countdown)
      activeFlashOfferRef.current = flashData;
      setActiveFlashOffer(flashData);

      if (isExpress && riderBonus > 0) {
        toast.warning(
          tRef.current("EXPRESS PICKUP ALERT! +₹{bonus} Captain Bonus Shamil Hai!", {
            bonus: riderBonus,
          }),
          {
            duration: 5000,
          }
        );
      }
    };

    // 1. Listen for new incoming offers via WebSocket
    const unsubscribeOffers = subscribeRiderOffers((rawOffer) => {
      handleIncomingOffer(rawOffer);
    });

    // 2. Listen for ride claimed / order assigned events to instantly stop siren & dismiss modal if another captain accepted
    const unsubscribeOrders = subscribeRiderOrders((eventData: any) => {
      const evType = eventData?.event || "";
      if (
        evType === "ride.claimed" ||
        evType === "order.claimed" ||
        evType === "order.rider_assigned" ||
        eventData?.claimedBy ||
        eventData?.riderId
      ) {
        const claimedRideId = String(eventData?.rideId || "");
        const claimedOrderId = String(eventData?.orderId || eventData?._id || eventData?.id || "");
        const claimedBy = String(
          eventData?.claimedBy || eventData?.riderId || (eventData?.rider || {}).id || ""
        );

        const myRiderId = String(
          (session as any)?.riderId ||
          (session as any)?.account?.riderId ||
          (session as any)?.account?.linkedId ||
          (typeof window !== "undefined" ? localStorage.getItem("qp_rider_id") || "" : "")
        );

        if (activeFlashOfferRef.current) {
          const currentOrderId = String(activeFlashOfferRef.current.orderId || "");
          const currentRideId = String(activeFlashOfferRef.current.rideId || "");

          const isMatch =
            (claimedOrderId && (claimedOrderId === currentOrderId || claimedOrderId === currentRideId)) ||
            (claimedRideId && (claimedRideId === currentRideId || claimedRideId === currentOrderId));

          if (isMatch && claimedBy && claimedBy !== myRiderId) {
            console.log(
              `[DispatchListener] Offer ${currentOrderId} was claimed by another Captain (${claimedBy}). Stopping bell & dismissing modal.`
            );
            declinedOrderIdsRef.current.add(currentOrderId);
            if (currentRideId) declinedOrderIdsRef.current.add(currentRideId);
            stopOrderAlertSound();
            activeFlashOfferRef.current = null;
            setActiveFlashOffer(null);
            toast.info(tRef.current("Yeh order kisi aur Captain ne accept kar liya!"));
          }
        }
      }

      // 2b. Partner completed processing -> Instant Bell Ring ONLY for assigned / offered Captain
      const stLower = String(eventData?.status || "").toLowerCase();
      if (evType === "order.ready" || stLower === "ready_for_delivery" || stLower === "ready") {
        const myRiderId = String(
          (session as any)?.riderId ||
          (session as any)?.account?.riderId ||
          (session as any)?.account?.linkedId ||
          ""
        );
        const targetRider = String(
          eventData?.assignedRiderId ||
          eventData?.riderId ||
          (eventData?.rider || {}).id ||
          ""
        );
        const rId = String(eventData?.orderId || eventData?._id || eventData?.id || "");
        const notifyReady = () => {
          try {
            unlockAudioContext();
            playTripAssignedBell();
            playOrderAlertSound();
            speakLaundryReadyForDelivery();
            const rawWait = localStorage.getItem("qp_waiting_orders");
            if (rawWait && rId) {
              const list = JSON.parse(rawWait);
              if (Array.isArray(list)) {
                localStorage.setItem(
                  "qp_waiting_orders",
                  JSON.stringify(list.filter((w: any) => String(w.orderId || w.id) !== rId))
                );
                window.dispatchEvent(new CustomEvent("qp:waiting_orders_updated"));
              }
            }
          } catch { }
        };

        // If another captain is explicitly assigned to this ready order, do not ring this rider
        if (targetRider && myRiderId && targetRider !== myRiderId) {
          return;
        }
        if (targetRider && myRiderId && targetRider === myRiderId) {
          notifyReady();
        }

        fetchRiderOffers()
          .then((offers) => {
            if (Array.isArray(offers) && offers.length > 0) {
              const target = offers.find((o) => String(o.orderId || o.id) === rId) || offers[0];
              if (target) {
                if (!(targetRider && myRiderId && targetRider === myRiderId)) {
                  notifyReady();
                }
                handleIncomingOffer(target);
              }
            }
          })
          .catch(() => { });
      }

      // 2c. Listen for ride / order cancellation or expiry
      const lowerStatus = String(eventData?.status || "").toLowerCase();
      const isCancelledOrExpired =
        evType === "ride.cancelled" ||
        evType === "order.cancelled" ||
        evType === "order.expired" ||
        evType === "ride.expired" ||
        evType === "offer.expired" ||
        lowerStatus === "cancelled" ||
        lowerStatus === "expired" ||
        lowerStatus === "no_rider_found";
      if (isCancelledOrExpired) {
        const cancelledOrderId = String(eventData?.orderId || eventData?._id || eventData?.id || "").trim();
        const cancelledRideId = String(eventData?.rideId || "").trim();
        const myRiderId = String(
          (session as any)?.riderId ||
          (session as any)?.account?.riderId ||
          (session as any)?.account?.linkedId ||
          (typeof window !== "undefined" ? localStorage.getItem("qp_rider_id") || "" : "")
        ).trim();

        // Always silence active flash offer if this cancelled order is currently on screen
        const currentFlashOrderId = String(activeFlashOfferRef.current?.orderId || "").trim();
        const currentFlashRideId = String(activeFlashOfferRef.current?.rideId || "").trim();
        const matchesActiveFlash = Boolean(
          activeFlashOfferRef.current &&
          ((cancelledOrderId && (cancelledOrderId === currentFlashOrderId || cancelledOrderId === currentFlashRideId)) ||
            (cancelledRideId && (cancelledRideId === currentFlashOrderId || cancelledRideId === currentFlashRideId)))
        );

        // Rule: Cancel Bell ONLY rings if this Captain HAD ACCEPTED the trip & cancellation is fresh (<= 120s)
        let matchesActiveTripStorage = false;
        try {
          for (const sKey of ["qp_active_rider_order", "qp_active_delivery_order"]) {
            const rawActive = localStorage.getItem(sKey);
            if (!rawActive) continue;
            const parsedActive = JSON.parse(rawActive);
            const activeOid = String(parsedActive?.orderId || parsedActive?.id || "").trim();
            if (activeOid && (activeOid === cancelledOrderId || activeOid === cancelledRideId)) {
              matchesActiveTripStorage = true;
              break;
            }
          }
        } catch {}

        const acceptedPersisted = readPersistedTtlSet("qp_accepted_legs_v1");
        const matchesAcceptedMemory = Boolean(
          cancelledOrderId &&
          (acceptedOrderIdsRef.current.has(`${cancelledOrderId}:pickup`) ||
            acceptedOrderIdsRef.current.has(`${cancelledOrderId}:delivery`) ||
            acceptedPersisted.has(`${cancelledOrderId}:pickup`) ||
            acceptedPersisted.has(`${cancelledOrderId}:delivery`))
        );

        const acceptedRiderList: string[] = Array.isArray(eventData?.acceptedRiderIds)
          ? eventData.acceptedRiderIds.map((v: any) => String(v || "").trim()).filter(Boolean)
          : [];
        const assignedFields = [
          eventData?.assignedRiderId,
          eventData?.pickupRiderId,
          eventData?.deliveryRiderId,
          eventData?.riderId,
          eventData?.rider?.id,
        ]
          .map((v: any) => String(v || "").trim())
          .filter(Boolean);
        const matchesAssignedCaptain = Boolean(
          myRiderId && (acceptedRiderList.includes(myRiderId) || assignedFields.includes(myRiderId))
        );

        const wasAcceptedByMe = matchesActiveTripStorage || matchesAcceptedMemory || matchesAssignedCaptain;
        const isExpiredEv =
          evType.includes("expired") || lowerStatus === "expired" || lowerStatus === "no_rider_found";

        if (matchesActiveFlash) {
          stopOrderAlertSound();
          activeFlashOfferRef.current = null;
          setActiveFlashOffer(null);
          if (!wasAcceptedByMe) {
            toast.info(
              tRef.current(
                isExpiredEv
                  ? "Offer expired."
                  : "Offer withdrawn — customer/store cancelled before pickup."
              )
            );
          }
        }

        if (wasAcceptedByMe && !isExpiredEv && cancelledOrderId) {
          try {
            if (matchesActiveTripStorage) {
              localStorage.removeItem("qp_active_rider_order");
              localStorage.removeItem("qp_active_delivery_order");
              window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: null }));
            }
          } catch {}

          const cancelTimestamp = eventData?.cancelledAt || eventData?.at || eventData?.timestamp;
          if (isFreshCancellation(cancelTimestamp) && !hasCancelBellAlreadyAlerted(cancelledOrderId)) {
            rememberCancelBellAlerted(cancelledOrderId);
            const displayCode = String(
              eventData?.code || eventData?.orderCode || cancelledOrderId.slice(-6).toUpperCase()
            );
            const cancelledBy = String(eventData?.cancelledBy || eventData?.actorRole || "customer").toLowerCase();
            const reason = String(eventData?.cancelledReason || eventData?.reason || "").trim();

            try {
              unlockAudioContext();
              playOrderCancelledBell();
              window.setTimeout(() => {
                speakOrderCancelled(displayCode, cancelledBy);
              }, 700);
            } catch {}

            setCancelledAlert({
              orderId: cancelledOrderId,
              orderCode: displayCode,
              cancelledBy,
              reason: reason || undefined,
              cancelledAt: cancelTimestamp ? String(cancelTimestamp) : undefined,
            });
          }
        }
      }
    });

    // 3. Initial check + Native Lockscreen Accept / View Intent Handling
    fetchRiderOffers()
      .then((offers) => {
        if (Array.isArray(offers) && offers.length > 0) {
          const fresh = offers.find((o) => !hasOfferAlreadyBeenHandled(o));
          if (fresh) handleIncomingOffer(fresh);
        }
      })
      .catch(() => { });

    const processNativeOfferAction = async (
      actionType: "accept_offer" | "view_offer",
      code: string,
      offerId: string
    ) => {
      stopOrderAlertSound();
      stopBackgroundOrderRing();
      try {
        const offers = await fetchRiderOffers();
        const match = (Array.isArray(offers) ? offers : []).find(
          (o: any) =>
            (code && (o.orderCode === code || o.orderId === code || o.id === code || o.rideId === code)) ||
            (offerId && (o.offerId === offerId || o.id === offerId))
        ) || (Array.isArray(offers) && offers.length > 0 ? offers[0] : null);

        if (actionType === "view_offer") {
          if (match) {
            handleIncomingOffer(match);
          } else {
            void navigate({ to: "/orders" as any }).catch(() => {});
          }
          return;
        }

        const targetAcceptId = String(match?.orderId || match?.id || code || offerId || "").trim();
        if (!targetAcceptId) return;
        await acceptRiderOrder(targetAcceptId);
        if (match) rememberSeenOffer(match);
        activeFlashOfferRef.current = null;
        setActiveFlashOffer(null);
        toast.success(tRef.current("Trip Offer Accepted!"));
        try {
          void navigate({ to: "/orders" as any }).catch(() => {
            window.location.href = "/orders";
          });
        } catch {
          window.location.href = "/orders";
        }
      } catch (err: any) {
        toast.error(err?.message || tRef.current("Could not accept offer — it may have been claimed."));
      }
    };

    const handleAcceptOfferEvent = (e: any) => {
      const code = String(e?.detail?.code || "").trim();
      const offerId = String(e?.detail?.offerId || "").trim();
      void processNativeOfferAction("accept_offer", code, offerId);
    };

    const handleViewOfferEvent = (e: any) => {
      const code = String(e?.detail?.code || "").trim();
      const offerId = String(e?.detail?.offerId || "").trim();
      void processNativeOfferAction("view_offer", code, offerId);
    };

    (window as any).__qpRiderOrdersReady = true;
    window.addEventListener("qp:rider:accept_offer", handleAcceptOfferEvent);
    window.addEventListener("qp:rider:view_offer", handleViewOfferEvent);

    const pendingNative = consumePendingOfferAction();
    if (pendingNative) {
      void processNativeOfferAction(pendingNative.action, pendingNative.code, pendingNative.offerId);
    }

    // 4. Visibility-aware fallback polling (Socket.IO handles instant push)
    const pollInterval = setInterval(async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const offers = await fetchRiderOffers();
        if (Array.isArray(offers) && offers.length > 0) {
          const fresh = offers.find((o) => !hasOfferAlreadyBeenHandled(o));
          if (fresh) {
            handleIncomingOffer(fresh);
          }
        } else {
          lastDispatchedOrderIdRef.current = null;
        }
      } catch {
        // Quiet fallback
      }
    }, 12000);

    return () => {
      (window as any).__qpRiderOrdersReady = false;
      window.removeEventListener("qp:rider:accept_offer", handleAcceptOfferEvent);
      window.removeEventListener("qp:rider:view_offer", handleViewOfferEvent);
      unsubscribeOffers();
      unsubscribeOrders();
      clearInterval(pollInterval);
    };
  }, [session?.token, isOnline]);

  return (
    <>
      <FlashTripOfferModal
        offer={activeFlashOffer}
        onAccepted={(orderId, acceptedOffer) => {
          // 1. Instantly kill siren & sound effects
          stopOrderAlertSound();
          rememberSeenOffer(acceptedOffer);

          // 2. Remember this specific leg was accepted (persisted across reloads so offers never re-inflate)
          const legType = acceptedOffer.rideType || (acceptedOffer.type === "delivery" ? "delivery" : "pickup");
          const keysToPersist = [
            orderId ? `${orderId}:${legType}` : "",
            acceptedOffer.orderId ? `${acceptedOffer.orderId}:${legType}` : "",
            acceptedOffer.rideId ? String(acceptedOffer.rideId) : "",
            acceptedOffer.offerId ? String(acceptedOffer.offerId) : "",
          ].filter(Boolean);
          for (const k of keysToPersist) {
            acceptedOrderIdsRef.current.add(k);
            writePersistedTtlEntry("qp_accepted_legs_v1", k, OFFER_SUPPRESS_TTL_MS);
          }

        try {
          const rawWait = localStorage.getItem("qp_waiting_orders");
          if (rawWait && acceptedOffer.orderId) {
            const wList = JSON.parse(rawWait);
            if (Array.isArray(wList)) {
              localStorage.setItem(
                "qp_waiting_orders",
                JSON.stringify(wList.filter((w: any) => String(w.orderId || w.id) !== String(acceptedOffer.orderId)))
              );
              window.dispatchEvent(new CustomEvent("qp:waiting_orders_updated"));
            }
          }
        } catch { }

        const pOtp = (typeof acceptedOffer.otp?.pickup === "object" ? acceptedOffer.otp?.pickup?.code : acceptedOffer.otp?.pickup) || acceptedOffer.pickupOtp || "";
        const dOtp = (typeof acceptedOffer.otp?.delivery === "object" ? acceptedOffer.otp?.delivery?.code : acceptedOffer.otp?.delivery) || acceptedOffer.deliveryOtp || "";
        const hOtp = (typeof acceptedOffer.otp?.dispatch === "object" ? acceptedOffer.otp?.dispatch?.code : acceptedOffer.otp?.dispatch) || acceptedOffer.dispatchOtp || (typeof acceptedOffer.otp?.handover === "object" ? acceptedOffer.otp?.handover?.code : acceptedOffer.otp?.handover) || "";

        const activeOrderData = {
          orderId: acceptedOffer.orderId,
          orderCode: acceptedOffer.orderCode || acceptedOffer.orderId.slice(-6).toUpperCase(),
          customerName: acceptedOffer.customerName || "Customer",
          customerPhone: acceptedOffer.customerPhone || "",
          partnerName: acceptedOffer.partnerName || "QuickPress Partner Store",
          partnerPhone: acceptedOffer.partnerPhone || "",
          partnerAddress: acceptedOffer.partnerAddress || acceptedOffer.dropAddress || "",
          pickupAddress: acceptedOffer.pickupAddress,
          pickupTitle: acceptedOffer.pickupTitle,
          dropAddress: acceptedOffer.dropAddress,
          dropTitle: acceptedOffer.dropTitle,
          distanceMeters: Math.round((acceptedOffer.pickupDistanceKm || 1.2) * 1000),
          pickupDistanceKm: Number(acceptedOffer.pickupDistanceKm || 1.2),
          dropDistanceKm: Number(acceptedOffer.dropDistanceKm || 2.5),
          fare: acceptedOffer.fare,
          amount: Number(acceptedOffer.amount || acceptedOffer.fare),
          paymentMode: acceptedOffer.paymentMode || "cod",
          items: acceptedOffer.items || [],
          placedAt: acceptedOffer.placedAt || new Date().toISOString(),
          startOtp: String(pOtp),
          deliveryOtp: String(dOtp),
          dispatchOtp: String(hOtp),
          customerCoords: acceptedOffer.customerCoords,
          partnerCoords: acceptedOffer.partnerCoords,
          pickupCoords: acceptedOffer.pickupCoords,
          dropCoords: acceptedOffer.dropCoords,
          rideType: acceptedOffer.rideType || "pickup",
        };

        try {
          localStorage.setItem("qp_active_rider_order", JSON.stringify(activeOrderData));
          localStorage.setItem("qp_active_delivery_order", JSON.stringify(activeOrderData));
          window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: activeOrderData }));
        } catch { }

        activeFlashOfferRef.current = null;
        setActiveFlashOffer(null);
        try {
          void navigate({ to: "/orders" as any }).catch(() => {
            window.location.href = "/orders";
          });
        } catch {
          window.location.href = "/orders";
        }
      }}
        onDeclined={(declinedId) => {
          stopOrderAlertSound();
          const currentOffer = activeFlashOfferRef.current;
          if (currentOffer) rememberSeenOffer(currentOffer);
          if (declinedId) rememberDeclined(String(declinedId));
          if (currentOffer?.orderId) rememberDeclined(String(currentOffer.orderId));
          if (currentOffer?.rideId) rememberDeclined(String(currentOffer.rideId));
          if (currentOffer?.offerId) rememberDeclined(String(currentOffer.offerId));
          activeFlashOfferRef.current = null;
          setActiveFlashOffer(null);
        }}
      />
      <CancelledOrderAlertBanner
        alert={cancelledAlert}
        onDismiss={() => {
          stopOrderCancelledBell();
          stopOrderAlertSound();
          setCancelledAlert(null);
          try {
            void navigate({ to: "/orders" as any });
          } catch {}
        }}
      />
    </>
  );
};
