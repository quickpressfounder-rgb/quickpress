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
  speakText,
  stopOrderAlertSound,
  triggerHaptic,
  unlockAudioContext,
} from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";
import {
  CancelledOrderAlertBanner,
  type CancelledOrderAlertInfo,
} from "./CancelledOrderAlertBanner";

interface ActiveRingingOffer {
  offerId: string;
  orderId: string;
  rideId?: string;
  orderCode?: string;
  rideType?: string;
}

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
  const readyAlertedRef = useRef<Map<string, number>>(new Map());
  const [cancelledAlert, setCancelledAlert] = useState<CancelledOrderAlertInfo | null>(null);
  const activeRingingOfferRef = useRef<ActiveRingingOffer | null>(null);
  const locallyAcceptedOfferIdsRef = useRef<Set<string>>(new Set());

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

      // If an offer is already actively ringing on this leg, or this order is already dispatched, don't interrupt
      if (
        (activeRingingOfferRef.current !== null && activeRingingOfferRef.current.orderId === targetId) ||
        lastDispatchedOrderIdRef.current === targetId
      ) {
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

      const flashData: ActiveRingingOffer = {
        offerId,
        orderId: targetId,
        rideId: String(offer.rideId || targetId),
        orderCode: String(offer.orderCode || (targetId ? targetId.slice(-6).toUpperCase() : "TRIP")),
        rideType: offer.rideType || "pickup",
      };

      // Do not ring if the offer has already expired
      if (offer.expiresAt) {
        const expMs = Date.parse(String(offer.expiresAt));
        if (Number.isFinite(expMs) && expMs <= Date.now()) {
          return;
        }
      }

      // Trigger loud ringtone, speech, and refresh the inline Live Queue (no popup overlay)
      activeRingingOfferRef.current = flashData;
      try {
        unlockAudioContext();
        triggerHaptic([350, 150, 350, 150, 600, 300]);
        playOrderAlertSound(
          flashData.orderCode,
          String(Math.round(fare)),
          String(offer.customerName || "Customer"),
          String(offer.pickupAddress || pickupTitle)
        );
        const destSpeech = String(dropTitle || tRef.current("Partner Store"));
        const totalEarning = Math.round(fare + riderBonus);
        window.setTimeout(() => {
          speakText(`${totalEarning} Rupees. ${destSpeech}.`);
        }, 350);
      } catch {}

      try {
        window.dispatchEvent(new CustomEvent("qp:rider:offer_arrived", { detail: offer }));
      } catch {}

      try {
        const hasActiveLeg = Boolean(localStorage.getItem("qp_active_rider_order"));
        if (!hasActiveLeg && typeof window !== "undefined" && window.location.pathname !== "/orders") {
          void navigate({ to: "/orders" as any }).catch(() => {});
        }
      } catch {}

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

    // 2. Listen for ride claimed / order assigned / stop_ring events to instantly stop siren on ALL competing phones & 2nd phone logged into same Captain ID
    const unsubscribeOrders = subscribeRiderOrders((eventData: any) => {
      const evType = String(eventData?.event || eventData?.type || "");
      const isManualAdminEvent = Boolean(
        eventData?.adminOverride ||
        eventData?.suppressAlarm ||
        String(eventData?.actorRole || "").toLowerCase() === "admin"
      );

      if (evType === "order.stop_ring") {
        const stopOrderId = String(eventData?.orderId || eventData?._id || eventData?.id || "").trim();
        const stopRideId = String(eventData?.rideId || "").trim();
        const currentOrderId = String(activeRingingOfferRef.current?.orderId || "").trim();
        const currentRideId = String(activeRingingOfferRef.current?.rideId || "").trim();
        const matchesCurrent =
          !activeRingingOfferRef.current ||
          !stopOrderId ||
          stopOrderId === currentOrderId ||
          stopOrderId === currentRideId ||
          (stopRideId && (stopRideId === currentRideId || stopRideId === currentOrderId));

        if (matchesCurrent) {
          stopOrderAlertSound();
          stopBackgroundOrderRing();
          activeRingingOfferRef.current = null;
          if (stopOrderId) acceptedOrderIdsRef.current.add(stopOrderId);
          if (stopRideId) acceptedOrderIdsRef.current.add(stopRideId);
        }
        return;
      }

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

        if (activeRingingOfferRef.current) {
          const currentOrderId = String(activeRingingOfferRef.current.orderId || "");
          const currentRideId = String(activeRingingOfferRef.current.rideId || "");

          const isMatch =
            (claimedOrderId && (claimedOrderId === currentOrderId || claimedOrderId === currentRideId)) ||
            (claimedRideId && (claimedRideId === currentRideId || claimedRideId === currentOrderId));

          const acceptedLocally = Boolean(
            (currentOrderId && locallyAcceptedOfferIdsRef.current.has(currentOrderId)) ||
            (currentRideId && locallyAcceptedOfferIdsRef.current.has(currentRideId))
          );

          if (isMatch && (!claimedBy || claimedBy !== myRiderId || !acceptedLocally)) {
            stopOrderAlertSound();
            stopBackgroundOrderRing();
            activeRingingOfferRef.current = null;
            if (claimedBy && claimedBy === myRiderId) {
              if (currentOrderId) acceptedOrderIdsRef.current.add(currentOrderId);
              if (currentRideId) acceptedOrderIdsRef.current.add(currentRideId);
              toast.info(tRef.current("Order accepted on your other phone — syncing active trip."));
              try {
                window.dispatchEvent(new CustomEvent("qp:rider:claimed_elsewhere", { detail: eventData }));
              } catch {}
            } else {
              declinedOrderIdsRef.current.add(currentOrderId);
              if (currentRideId) declinedOrderIdsRef.current.add(currentRideId);
              toast.info(tRef.current("Yeh order kisi aur Captain ne accept kar liya!"));
            }
          }
        }
      }

      // 2b. Partner completed processing -> Instant Bell Ring + Auto Dispatch Code ONLY for assigned / offered Captain
      const stLower = String(eventData?.status || "").toLowerCase();
      if (
        evType === "order.ready" ||
        evType === "order.ready_for_delivery" ||
        stLower === "ready_for_delivery" ||
        stLower === "ready"
      ) {
        const normalizeId = (val: unknown) =>
          String(val ?? "").trim().replace(/^(rider[-_:]?|rdr[-_:]?)/i, "").toLowerCase();
        const myRiderId = String(
          (session as any)?.riderId ||
          (session as any)?.account?.riderId ||
          (session as any)?.account?.linkedId ||
          (session as any)?.id ||
          (typeof window !== "undefined" ? localStorage.getItem("qp_rider_id") : "") ||
          ""
        ).trim();
        const targetRider = String(
          eventData?.assignedRiderId ||
          eventData?.autoAssignedRiderId ||
          eventData?.riderId ||
          (eventData?.rider || {}).id ||
          ""
        ).trim();
        const rId = String(eventData?.orderId || eventData?._id || eventData?.id || "").trim();
        const orderCode = String(
          eventData?.orderCode || eventData?.code || (rId ? rId.slice(-6).toUpperCase() : "READY")
        );
        const dispatchOtp = String(
          eventData?.dispatchOtp ||
          (typeof eventData?.otp?.dispatch === "object" ? eventData?.otp?.dispatch?.code : eventData?.otp?.dispatch) ||
          eventData?.handoverOtp ||
          ""
        );

        const assignedToMe =
          Boolean(targetRider && myRiderId) &&
          (targetRider === myRiderId || normalizeId(targetRider) === normalizeId(myRiderId));

        // If another captain is explicitly assigned to this ready order, do not ring this rider
        if (targetRider && myRiderId && !assignedToMe) {
          return;
        }

        const ringReadyForDelivery = () => {
          try {
            const lastAt = readyAlertedRef.current.get(rId) || 0;
            const shouldPlayAudio = !isManualAdminEvent && (!rId || Date.now() - lastAt > 12_000);
            if (rId) readyAlertedRef.current.set(rId, Date.now());

            if (shouldPlayAudio) {
              unlockAudioContext();
              triggerHaptic([350, 120, 350, 120, 600]);
              const amountLabel = String(
                Math.round(Number(eventData?.fare || eventData?.estimatedEarning || eventData?.roundTripTotalFare || 45))
              );
              const partnerTitle = String(eventData?.partnerName || eventData?.storeName || "QuickPress Partner Store");
              const pickupSub = dispatchOtp
                ? `Dispatch Code: ${dispatchOtp} · ${String(eventData?.partnerAddress || "Reach store to collect")}`
                : String(eventData?.partnerAddress || "Clothes ready at store");
              playTripAssignedBell();
              playOrderAlertSound(orderCode, amountLabel, partnerTitle, pickupSub);
              window.setTimeout(() => {
                speakLaundryReadyForDelivery();
              }, 400);
            }

            // Broadcast full event so RiderOrdersScreen & GoToPickupHUD immediately open Ready Dispatch Code
            window.dispatchEvent(
              new CustomEvent("qp:rider:order_ready_dispatch", {
                detail: {
                  ...eventData,
                  orderId: rId,
                  id: rId,
                  orderCode,
                  dispatchOtp: dispatchOtp || undefined,
                  status: "ready_for_delivery",
                  stage: "ready_pickup_store",
                },
              })
            );
            window.dispatchEvent(new CustomEvent("qp:waiting_orders_updated"));
          } catch { }
        };

        if (assignedToMe || Boolean(eventData?.continuousRide)) {
          ringReadyForDelivery();
          // Navigate to /orders so Captain sees the 4-digit Dispatch Code right away
          try {
            if (typeof window !== "undefined" && window.location.pathname !== "/orders") {
              void navigate({ to: "/orders" as any }).catch(() => {});
            }
          } catch {}
          return;
        }

        // Open delivery pool (e.g. Captain-1 opted out -> offer Ride 2 to Captains)
        fetchRiderOffers()
          .then((offers) => {
            if (Array.isArray(offers) && offers.length > 0) {
              const target = offers.find((o) => String(o.orderId || o.id) === rId) || offers[0];
              if (target) {
                ringReadyForDelivery();
                handleIncomingOffer(target);
              }
            }
          })
          .catch(() => { });
      }

      if (
        evType === "order.dispatch_verified" ||
        evType === "order.out_for_delivery" ||
        stLower === "out_for_delivery"
      ) {
        try {
          stopOrderAlertSound();
          stopBackgroundOrderRing();
        } catch {}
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

        // Always silence active ringing offer if this cancelled order is currently queued
        const currentRingOrderId = String(activeRingingOfferRef.current?.orderId || "").trim();
        const currentRingRideId = String(activeRingingOfferRef.current?.rideId || "").trim();
        const matchesActiveRingOffer = Boolean(
          activeRingingOfferRef.current &&
          ((cancelledOrderId && (cancelledOrderId === currentRingOrderId || cancelledOrderId === currentRingRideId)) ||
            (cancelledRideId && (cancelledRideId === currentRingOrderId || cancelledRideId === currentRingRideId)))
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

        if (matchesActiveRingOffer) {
          stopOrderAlertSound();
          stopBackgroundOrderRing();
          activeRingingOfferRef.current = null;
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
          if (
            !isManualAdminEvent &&
            isFreshCancellation(cancelTimestamp) &&
            !hasCancelBellAlreadyAlerted(cancelledOrderId)
          ) {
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
              ...(reason ? { reason } : {}),
              ...(cancelTimestamp ? { cancelledAt: String(cancelTimestamp) } : {}),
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
          activeRingingOfferRef.current = null;
          try {
            window.dispatchEvent(new CustomEvent("qp:rider:offer_arrived", { detail: match || null }));
          } catch {}
          void navigate({ to: "/orders" as any }).catch(() => {
            window.location.href = "/orders";
          });
          return;
        }

        const targetAcceptId = String(match?.orderId || match?.id || code || offerId || "").trim();
        if (!targetAcceptId) return;
        locallyAcceptedOfferIdsRef.current.add(targetAcceptId);
        if (match?.rideId) locallyAcceptedOfferIdsRef.current.add(String(match.rideId));
        await acceptRiderOrder(targetAcceptId);
        if (match) {
          rememberSeenOffer(match);
          try {
            window.dispatchEvent(new CustomEvent("qp:rider:offer_accepted", { detail: match }));
          } catch {}
        } else {
          try {
            window.dispatchEvent(
              new CustomEvent("qp:rider:offer_accepted", {
                detail: { orderId: targetAcceptId, id: targetAcceptId, offerId },
              })
            );
          } catch {}
        }
        activeRingingOfferRef.current = null;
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

    const handleInlineAccepted = (e: any) => {
      const offer = e?.detail;
      stopOrderAlertSound();
      stopBackgroundOrderRing();
      activeRingingOfferRef.current = null;
      if (offer) {
        rememberSeenOffer(offer);
        const legType = offer.rideType || (offer.type === "delivery" ? "delivery" : "pickup");
        const oid = String(offer.orderId || offer.id || "").trim();
        if (oid) locallyAcceptedOfferIdsRef.current.add(oid);
        if (offer.rideId) locallyAcceptedOfferIdsRef.current.add(String(offer.rideId));
        const keysToPersist = [
          oid ? `${oid}:${legType}` : "",
          offer.rideId ? String(offer.rideId) : "",
          offer.offerId ? String(offer.offerId) : "",
        ].filter(Boolean);
        for (const k of keysToPersist) {
          acceptedOrderIdsRef.current.add(k);
          writePersistedTtlEntry("qp_accepted_legs_v1", k, OFFER_SUPPRESS_TTL_MS);
        }
      }
    };

    const handleInlineDeclined = (e: any) => {
      const offer = e?.detail;
      stopOrderAlertSound();
      stopBackgroundOrderRing();
      activeRingingOfferRef.current = null;
      if (offer) {
        rememberSeenOffer(offer);
        const oid = String(offer.orderId || offer.id || "").trim();
        if (oid) rememberDeclined(oid);
        if (offer.rideId) rememberDeclined(String(offer.rideId));
        if (offer.offerId) rememberDeclined(String(offer.offerId));
      }
    };

    (window as any).__qpRiderOrdersReady = true;
    window.addEventListener("qp:rider:accept_offer", handleAcceptOfferEvent);
    window.addEventListener("qp:rider:view_offer", handleViewOfferEvent);
    window.addEventListener("qp:rider:offer_accepted", handleInlineAccepted);
    window.addEventListener("qp:rider:offer_declined", handleInlineDeclined);

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "QP_STOP_RING") {
        stopOrderAlertSound();
        stopBackgroundOrderRing();
        activeRingingOfferRef.current = null;
        return;
      }
      if (event.data?.type === "QP_ACCEPT_ORDER") {
        void processNativeOfferAction(
          "accept_offer",
          String(event.data?.orderCode || event.data?.orderId || ""),
          String(event.data?.offerId || "")
        );
      }
    };
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
    }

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
      window.removeEventListener("qp:rider:offer_accepted", handleInlineAccepted);
      window.removeEventListener("qp:rider:offer_declined", handleInlineDeclined);
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
      unsubscribeOffers();
      unsubscribeOrders();
      clearInterval(pollInterval);
    };
  }, [session?.token, isOnline]);

  return (
    <>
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
