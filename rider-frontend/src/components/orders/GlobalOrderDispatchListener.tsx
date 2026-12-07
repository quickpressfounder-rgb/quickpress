import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { useRiderContext } from "../../context/RiderContext";
import { subscribeRiderOffers, subscribeRiderOrders } from "../../lib/rider-socket";
import { fetchRiderOffers } from "../../api/rider/rider-orders-api";
import { playTripAssignedBell, playOrderAlertSound, speakLaundryReadyForDelivery, stopOrderAlertSound, unlockAudioContext } from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";
import { FlashTripOfferModal, type FlashOfferData } from "./FlashTripOfferModal";

export const GlobalOrderDispatchListener: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const tRef = useRef(t);
  tRef.current = t;
  const { session, isOnline } = useRiderContext();
  const lastDispatchedOrderIdRef = useRef<string | null>(null);
  const acceptedOrderIdsRef = useRef<Set<string>>(new Set());
  const declinedOrderIdsRef = useRef<Set<string>>(new Set());
  const [activeFlashOffer, setActiveFlashOffer] = useState<FlashOfferData | null>(null);
  const activeFlashOfferRef = useRef<FlashOfferData | null>(null);

  const isRecentlyDeclined = (id: string) => {
    if (!id) return false;
    if (declinedOrderIdsRef.current.has(id)) return true;
    try {
      const raw = localStorage.getItem("qp_declined_offers_v1");
      if (!raw) return false;
      const map = JSON.parse(raw) as Record<string, number>;
      const exp = map[id];
      if (exp && Date.now() < exp) return true;
    } catch { }
    return false;
  };

  const rememberDeclined = (id: string) => {
    if (!id) return;
    declinedOrderIdsRef.current.add(id);
    try {
      const raw = localStorage.getItem("qp_declined_offers_v1");
      const map: Record<string, number> = raw ? JSON.parse(raw) : {};
      const now = Date.now();
      for (const [k, ts] of Object.entries(map)) {
        if (ts < now) delete map[k];
      }
      map[id] = now + 2 * 60 * 60 * 1000; // 2 hours suppress
      localStorage.setItem("qp_declined_offers_v1", JSON.stringify(map));
    } catch { }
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

      // Permanently skip already accepted (same leg) or recently declined/expired offers
      if (
        (targetId && (acceptedOrderIdsRef.current.has(legKey) || isRecentlyDeclined(targetId))) ||
        (offerId && (acceptedOrderIdsRef.current.has(offerId) || isRecentlyDeclined(offerId)))
      ) {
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
              const fresh = offers.find(
                (o) =>
                  !acceptedOrderIdsRef.current.has(String(o.orderId || o.id || o.rideId)) &&
                  !isRecentlyDeclined(String(o.orderId || o.id || o.rideId))
              );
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
        const cancelledOrderId = String(eventData?.orderId || eventData?._id || eventData?.id || "");
        if (activeFlashOfferRef.current) {
          const currentOrderId = String(activeFlashOfferRef.current.orderId || "");
          const currentRideId = String(activeFlashOfferRef.current.rideId || "");
          if (
            cancelledOrderId &&
            (cancelledOrderId === currentOrderId || cancelledOrderId === currentRideId)
          ) {
            stopOrderAlertSound();
            activeFlashOfferRef.current = null;
            setActiveFlashOffer(null);
            const isExpiredEv = evType.includes("expired") || lowerStatus === "expired" || lowerStatus === "no_rider_found";
            toast.error(
              tRef.current(
                isExpiredEv
                  ? "Yeh order offer expire ho chuka hai."
                  : "Yeh order customer/store dwara cancel kar diya gaya."
              )
            );
          }
        }
      }
    });

    // 3. Initial check
    fetchRiderOffers()
      .then((offers) => {
        if (Array.isArray(offers) && offers.length > 0) {
          const fresh = offers.find(
            (o) =>
              !acceptedOrderIdsRef.current.has(String(o.orderId || o.id || o.rideId)) &&
              !isRecentlyDeclined(String(o.orderId || o.id || o.rideId))
          );
          if (fresh) handleIncomingOffer(fresh);
        }
      })
      .catch(() => { });

    // 4. Visibility-aware fallback polling (Socket.IO handles instant push)
    const pollInterval = setInterval(async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const offers = await fetchRiderOffers();
        if (Array.isArray(offers) && offers.length > 0) {
          const fresh = offers.find(
            (o) =>
              !acceptedOrderIdsRef.current.has(String(o.orderId || o.id || o.rideId)) &&
              !isRecentlyDeclined(String(o.orderId || o.id || o.rideId))
          );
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
      unsubscribeOffers();
      unsubscribeOrders();
      clearInterval(pollInterval);
    };
  }, [session?.token, isOnline]);

  return (
    <FlashTripOfferModal
      offer={activeFlashOffer}
      onAccepted={(orderId, acceptedOffer) => {
        // 1. Instantly kill siren & sound effects
        stopOrderAlertSound();

        // 2. Remember this specific leg was accepted (allows Ride 2 delivery leg on same orderId to ring later)
        const legType = acceptedOffer.rideType || (acceptedOffer.type === "delivery" ? "delivery" : "pickup");
        if (orderId) acceptedOrderIdsRef.current.add(`${orderId}:${legType}`);
        if (acceptedOffer.orderId) acceptedOrderIdsRef.current.add(`${acceptedOffer.orderId}:${legType}`);
        if (acceptedOffer.rideId) acceptedOrderIdsRef.current.add(String(acceptedOffer.rideId));
        if (acceptedOffer.offerId) acceptedOrderIdsRef.current.add(String(acceptedOffer.offerId));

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
        if (declinedId) rememberDeclined(String(declinedId));
        if (activeFlashOfferRef.current?.rideId) rememberDeclined(String(activeFlashOfferRef.current.rideId));
        activeFlashOfferRef.current = null;
        setActiveFlashOffer(null);
      }}
    />
  );
};
