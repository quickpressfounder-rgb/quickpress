import React, { useCallback, useEffect, useRef, useState } from "react";
import { SwipeSlider } from "../ui/SwipeSlider";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bike,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Home,
  Crosshair,
  DollarSign,
  ExternalLink,
  Info,
  KeyRound,
  Layers,
  Locate,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquare,
  Navigation,
  CornerUpRight,
  CornerUpLeft,
  Package,
  PackageCheck,
  Phone,
  PhoneCall,
  Send,
  ShieldCheck,
  Shirt,
  Sparkles,
  Star,
  Timer,
  Volume2,
  VolumeX,
  X,
  Zap,
  User,
  QrCode,
  RefreshCw,
  HelpCircle,
  Headphones,
  Loader2,
  WifiOff,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  initRiderSocket,
  joinRiderOrderRoom,
  subscribeOrderPayment,
  subscribeRiderOrders,
  emitRiderLocation,
} from "../../lib/rider-socket";
import { riderLocationEngine } from "../../lib/rider-location-service";
import { stopBackgroundOrderRing } from "../../lib/captain-device-opt";
import {
  playArrivalChime,
  playSuccessChime,
  playTripAssignedBell,
  playOrderAlertSound,
  speakArrival,
  speakTripComplete,
  speakText,
  speakStoreProcessingStarted,
  speakLaundryReadyForDelivery,
  speakDispatchOtpPrompt,
  speakDispatchOtpVerified,
  speakCustomerDeliveryOtpPrompt,
  speakPickupOtpPrompt,
  stopOrderAlertSound,
  triggerHaptic,
  unlockAudioContext,
} from "../../lib/captain-audio";
import { InAppVoiceNavigationModal } from "../navigation/InAppVoiceNavigationModal";
import {
  createNavigationTrackerState,
  fetchStreetRoute,
  smoothNavHeading,
  distancePointToPolylineMeters,
  getDistanceKm,
  voiceNavEngine,
  type ManeuverType,
  type NavigationStep,
  type NavigationTrackerState,
} from "../../lib/voice-navigation-engine";
import {
  buildInterpolationWalk,
  createCaptainPuckElement,
  createDestinationPinElement,
  createOlaHtmlMarker,
  createQuickPressOlaMap,
  lerpAngle,
  sampleInterpolationWalk,
  type OlaHtmlMarkerHandle,
  type OlaMapController,
} from "../../lib/ola-maps-engine";
import { subscribeOlaMapsError } from "../../shared/lib/ola-maps-loader";
import { RiderCancelTripModal } from "../orders/RiderCancelTripModal";
import { RiderUnableToDeliverModal } from "../orders/RiderUnableToDeliverModal";
import { RiderHandoverWaitingCard } from "../orders/RiderHandoverWaitingCard";
import { DoorstepRazorpayQrCard } from "../orders/DoorstepRazorpayQrCard";
import { CaptainReviewModal } from "./CaptainReviewModal";
import { pushRiderLocation } from "../../api/rider/rider-dashboard-api";
import { createCaptainSupportTicket } from "../../api/rider/rider-support-api";
import { RiderCustomerOtpInput, RiderStoreDispatchDisplay } from "./RiderOtpCard";
import { useLanguage } from "../../lib/i18n";
import { useRiderContext } from "../../context/RiderContext";
import { RiderTripDetailModal } from "../trips/RiderTripDetailModal";
import { RiderOrderTimelineModal } from "../trips/RiderOrderTimelineModal";
import { SmartRouteBatchModal } from "../trips/SmartRouteBatchModal";
import { RiderDoorstepPickupCard } from "../trips/RiderDoorstepPickupCard";

import {
  verifyHandoverOtp,
  fetchDispatchOtp,
  fetchRiderOrder,
  isPickupLegSupersededStatus,
  upsertWaitingOrderFromPayload,
  confirmArrivalAtPickup,
  confirmArrivalAtStore,
  confirmArrivalAtCustomer,
  confirmPickup,
  confirmDelivery,
  confirmDoorstepGarments,
  confirmDropAtPartner,
  startDelivery,
  collectCashPayment,
  submitRiderOrderReview,
} from "../../api/rider/rider-orders-api";

export interface ActiveOrderData {
  orderId: string;
  id?: string | undefined;
  code?: string | undefined;
  orderCode?: string | undefined;
  customerName: string;
  customerPhone?: string | undefined;
  pickupAddress: string;
  pickupTitle?: string | undefined;
  dropAddress: string;
  dropTitle?: string | undefined;
  distanceMeters?: number | undefined;
  pickupDistanceKm?: number | undefined;
  dropDistanceKm?: number | undefined;
  fare: number;
  startOtp?: string | undefined;
  deliveryOtp?: string | undefined;
  dispatchOtp?: string | undefined;
  pickupCoords?: { lat: number; lng: number } | undefined;
  dropCoords?: { lat: number; lng: number } | undefined;
  customerCoords?: { lat: number; lng: number } | undefined;
  partnerCoords?: { lat: number; lng: number } | undefined;
  currentLeg?: "pickup_to_store" | "store_to_customer" | undefined;
  status?: string | undefined;
  canonicalStatus?: string | undefined;
  statusLabel?: string | undefined;
  dedicatedOtpMode?: "pickup" | "delivery" | "store_dispatch" | undefined;
  rideType?: string | undefined;
  isHandoverTransfer?: boolean | undefined;
  handoverOtp?: string | undefined;
  pickupLegPayout?: number | undefined;
  singleRiderMode?: boolean | undefined;
  payoutStatus?: string | undefined;
  roundTripTotalFare?: number | undefined;
  roundTripPendingPayout?: number | undefined;
  isReassigned?: boolean | undefined;
  extraBonusAmount?: number | undefined;
  reassignmentPool?: number | undefined;
  partnerName?: string | undefined;
  partnerAddress?: string | undefined;
  partnerPhone?: string | undefined;
  custody?: string | undefined;
  partnerHandoverConfirmed?: boolean | undefined;
  paymentMode?: string | undefined;
  amount?: number | undefined;
  totalAmount?: number | undefined;
  payableAmount?: number | undefined;
  grandTotal?: number | undefined;
  codAmount?: number | undefined;
  placedAt?: string | undefined;
  items?: any[] | undefined;
  garmentVerification?: any;
  processingEstimateMinutes?: number | undefined;
  estimatedReadyAt?: string | undefined;
  processingStartedAt?: string | undefined;
  expectedReadyAt?: string | undefined;
  stage?: TripStage | undefined;
  bagTag?: string | undefined;
  bag_tag?: string | undefined;
  doorstepPiecesVerified?: boolean | undefined;
  isOwnFleetTask?: boolean | undefined;
  usesOwnRiders?: boolean | undefined;
  employerPartnerName?: string | undefined;
  rideId?: string | undefined;
  taskType?: string | undefined;
  assignedRiderId?: string | undefined;
  deliveryRiderId?: string | undefined;
  pickupRiderId?: string | undefined;
}

interface GoToPickupHUDProps {
  order: ActiveOrderData;
  onOpenDrawer?: () => void;
  onTripCompleted?: () => void;
  onCancelTrip?: () => void;
  onBackToTrips?: () => void;
}

type TripStage = "en_route_pickup" | "arrived_pickup" | "in_trip" | "arrived_store" | "store_processing" | "ready_pickup_store" | "handover_waiting" | "completed";

function computeStageRank(s: TripStage, leg: "pickup_to_store" | "store_to_customer"): number {
  switch (s) {
    case "en_route_pickup":
      return 1;
    case "arrived_pickup":
      return 2;
    case "in_trip":
      return leg === "store_to_customer" ? 7 : 3;
    case "arrived_store":
      return 4;
    case "store_processing":
      return 5;
    case "ready_pickup_store":
      return 6;
    case "handover_waiting":
      return 9;
    case "completed":
      return 10;
    default:
      return 1;
  }
}

function inferLegFromOrder(ord: any): "pickup_to_store" | "store_to_customer" {
  if (!ord) return "pickup_to_store";
  const s = String(ord.canonicalStatus || ord.status || "").toLowerCase().trim();
  const handoverConfirmed = Boolean(ord.partnerHandoverConfirmed);
  if (
    s === "ready_for_delivery" ||
    s === "ready" ||
    s === "ready-for-delivery" ||
    s === "delivery_rider_assigning" ||
    s === "delivery_rider_assigned" ||
    s === "delivery_rider_2_assigned" ||
    s === "delivery_rider_accepted" ||
    s === "handover_rider_assigned" ||
    s === "handover_otp_pending" ||
    s === "dispatch_otp_pending" ||
    s === "dispatch_otp_verified" ||
    s === "out_for_delivery" ||
    s === "arrived_at_customer" ||
    s === "delivery_otp_pending" ||
    s === "delivery_otp_verified" ||
    s === "delivered"
  ) {
    return "store_to_customer";
  }
  if (ord.rideType === "delivery" || ord.rideType === "handover_delivery" || ord.taskType === "delivery") {
    return "store_to_customer";
  }
  // Never flip Leg 1 store drop wait ("at_partner"/"at_store" with unconfirmed handover) into Leg 2 delivery
  if (ord.currentLeg === "store_to_customer" && (handoverConfirmed || s !== "at_partner" && s !== "at-partner" && s !== "at_store")) {
    return "store_to_customer";
  }
  return "pickup_to_store";
}

function inferStageFromOrder(ord: any): TripStage {
  if (!ord) return "en_route_pickup";
  const savedStage = ord.stage as TripStage;
  if (
    savedStage &&
    [
      "en_route_pickup",
      "arrived_pickup",
      "in_trip",
      "arrived_store",
      "store_processing",
      "ready_pickup_store",
      "handover_waiting",
      "completed",
    ].includes(savedStage)
  ) {
    return savedStage;
  }
  const s = String(ord.canonicalStatus || ord.status || "").toLowerCase().trim();
  if (s === "delivery_reassignment_required") return "handover_waiting";
  if (s === "ready_for_delivery" || s === "ready" || s === "dispatch_otp_pending") {
    return "ready_pickup_store";
  }
  if (s === "out_for_delivery" || s === "ready-for-delivery" || s === "dispatch_otp_verified" || s === "delivery_otp_pending") {
    return "in_trip";
  }
  if (s === "processing" || s === "processing_started" || s === "washing" || s === "dry_cleaning" || s === "ironing") {
    return "store_processing";
  }
  if (s === "at_partner" || s === "at-partner" || s === "at_store" || ord.riderHandoverInitiated) {
    return "arrived_store";
  }
  if (s === "in_trip" || s === "picked_up" || s === "picked" || s === "pickup_otp_verified" || s === "in_transit_to_store" || ord.pickupCompletedAt) {
    return "in_trip";
  }
  if (s === "arrived_pickup" || ord.arrivedAtPickupAt || ord.riderArrived) {
    return "arrived_pickup";
  }
  return "en_route_pickup";
}

function resolveMergedOrderState(orderProp: ActiveOrderData): any {
  const propAny: any = orderProp || {};
  const propId = String(propAny.orderId || propAny.id || "").trim();
  let merged = propAny;
  if (typeof window !== "undefined" && propId) {
    try {
      const raw = localStorage.getItem("qp_active_rider_order");
      if (raw) {
        const saved = JSON.parse(raw);
        const savedId = String(saved?.orderId || saved?.id || "").trim();
        if (savedId && savedId === propId) {
          const propLeg = inferLegFromOrder(propAny);
          const propStage = inferStageFromOrder(propAny);
          const savedLeg = inferLegFromOrder(saved);
          const savedStage = inferStageFromOrder(saved);
          if (computeStageRank(savedStage, savedLeg) >= computeStageRank(propStage, propLeg)) {
            merged = { ...propAny, ...saved };
          } else {
            merged = { ...saved, ...propAny };
          }
        }
      }
    } catch { }
  }
  return merged;
}

export const GoToPickupHUD: React.FC<GoToPickupHUDProps> = ({
  order,
  onOpenDrawer,
  onTripCompleted,
  onCancelTrip,
  onBackToTrips,
}) => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { session } = useRiderContext();

  // Guard safe defaults & merge latest persisted monotonic state so Back + Reopen never resets stage
  const safeOrder = resolveMergedOrderState(order || ({} as ActiveOrderData));
  const isOwnFleetContext = Boolean(
    session?.riderType === "partner_own_fleet" ||
      session?.isOwnFleetStaff ||
      (safeOrder as any)?.isOwnFleetTask ||
      (safeOrder as any)?.usesOwnRiders
  );
  const [liveFare, setLiveFare] = useState<number>(0);
  const [liveBillAmount, setLiveBillAmount] = useState<number>(0);
  const safeFare =
    liveFare > 0
      ? liveFare
      : Number(safeOrder.fare ?? (safeOrder as any).estimatedEarning ?? (safeOrder as any).delivery_fee ?? 0) || 0;

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapCtrlRef = useRef<OlaMapController | null>(null);
  const [hudMapReady, setHudMapReady] = useState(false);
  const [hudMapError, setHudMapError] = useState<string | null>(null);
  const activeRouteCoordsRef = useRef<[number, number][]>([]);
  const hudNavStepsRef = useRef<NavigationStep[]>([]);
  const hudNavTrackerRef = useRef<NavigationTrackerState>(createNavigationTrackerState());
  const hudLastTurnHighlightRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastRerouteAtRef = useRef<number>(0);
  const lastGpsCameraAtRef = useRef<number>(0);
  const lastGpsRoutePaintAtRef = useRef<number>(0);
  const lastGpsCameraPosRef = useRef<{ lat: number; lng: number; bearing: number } | null>(null);

  const [navCameraMode, setNavCameraMode] = useState<"follow" | "overview">("follow");
  const navCameraModeRef = useRef<"follow" | "overview">("follow");
  navCameraModeRef.current = navCameraMode;
  const [navMapStyle, setNavMapStyle] = useState<"roadmap" | "satellite">("roadmap");
  const [navVoiceMuted, setNavVoiceMuted] = useState<boolean>(() => voiceNavEngine.getMuted());
  const [routeEtaMins, setRouteEtaMins] = useState<number | null>(null);
  const [routeDistKm, setRouteDistKm] = useState<number | null>(null);
  const [nextStepText, setNextStepText] = useState<string>("");
  const [roadSteps, setRoadSteps] = useState<NavigationStep[]>([]);
  const [showHudTurnsList, setShowHudTurnsList] = useState<boolean>(false);
  const [isMapDismissed, setIsMapDismissed] = useState<boolean>(false);
  const isMapDismissedRef = useRef<boolean>(false);
  isMapDismissedRef.current = isMapDismissed;
  const [trafficDelayMins, setTrafficDelayMins] = useState<number>(0);
  const [liveCustomerCoords, setLiveCustomerCoords] = useState<{ lat: number; lng: number } | undefined>(() => {
    const isDel = order?.rideType === "delivery" || order?.rideType === "handover_delivery";
    const c =
      order?.customerCoords ||
      (order as any)?.deliveryLocation ||
      (isDel ? order?.dropCoords : order?.pickupCoords);
    return c && (Math.abs(Number(c.lat ?? (c as any).latitude)) > 0.001 || Math.abs(Number(c.lng ?? (c as any).longitude)) > 0.001)
      ? { lat: Number(c.lat ?? (c as any).latitude), lng: Number(c.lng ?? (c as any).longitude) }
      : undefined;
  });
  const [livePartnerCoords, setLivePartnerCoords] = useState<{ lat: number; lng: number } | undefined>(() => {
    const isDel = order?.rideType === "delivery" || order?.rideType === "handover_delivery";
    const p =
      order?.partnerCoords ||
      (order as any)?.partnerLocation ||
      (isDel ? order?.pickupCoords : order?.dropCoords);
    return p && (Math.abs(Number(p.lat ?? (p as any).latitude)) > 0.001 || Math.abs(Number(p.lng ?? (p as any).longitude)) > 0.001)
      ? { lat: Number(p.lat ?? (p as any).latitude), lng: Number(p.lng ?? (p as any).longitude) }
      : undefined;
  });

  // Two-Leg State Machine: "pickup_to_store" (Leg 1) vs "store_to_customer" (Leg 2)
  const [currentLeg, setCurrentLegRaw] = useState<"pickup_to_store" | "store_to_customer">(() =>
    inferLegFromOrder(safeOrder)
  );
  const currentLegRef = useRef<"pickup_to_store" | "store_to_customer">(currentLeg);
  const setCurrentLeg = useCallback((nextLeg: "pickup_to_store" | "store_to_customer") => {
    if (currentLegRef.current === "store_to_customer" && nextLeg === "pickup_to_store") {
      return;
    }
    currentLegRef.current = nextLeg;
    setCurrentLegRaw(nextLeg);
  }, []);

  const isHandoverRide = order.rideType === "handover_delivery" || order.isHandoverTransfer;
  const isDeliveryRide = currentLeg === "store_to_customer" || order.rideType === "delivery" || order.rideType === "handover_delivery" || order.isHandoverTransfer;
  const isStorePickupForDelivery = isDeliveryRide;
  const isPickupRide = currentLeg === "pickup_to_store" && !isStorePickupForDelivery;

  const [isInAppNavActive, setIsInAppNavActive] = useState<boolean>(() => {
    const s = String((order as any).canonicalStatus || order.status || "").toLowerCase();
    return s === "out_for_delivery" || s === "ready-for-delivery" || s === "in_trip" || s === "picked_up";
  });
  const [customerDeliveryOtpDigits, setCustomerDeliveryOtpDigits] = useState<string[]>(["", "", "", ""]);
  // Initial doorstep pieces calculation from real order items
  const initialDoorstepPieces = (() => {
    const intakePieces = (order as any)?.garmentVerification?.storeIntake?.totalReceivedPieces;
    if (typeof intakePieces === "number" && intakePieces > 0) return intakePieces;
    if (Array.isArray(order.items) && order.items.length > 0) {
      const sum = order.items.reduce((acc: number, it: any) => acc + Number(it.quantity || it.qty || 1), 0);
      if (sum > 0) return sum;
    }
    return 1;
  })();
  const [doorstepPieces, setDoorstepPieces] = useState<number>(initialDoorstepPieces);
  const [isGarmentVerified, setIsGarmentVerified] = useState<boolean>(true);
  const [doorstepNotes, setDoorstepNotes] = useState<string>("");
  const [bagPhotoUrl, setBagPhotoUrl] = useState<string>("");
  const [showDiscrepancyInput, setShowDiscrepancyInput] = useState<boolean>(false);
  const [showUnableModal, setShowUnableModal] = useState(false);
  const [showRiderCancelModal, setShowRiderCancelModal] = useState(false);
  const [isVerifyingHandover, setIsVerifyingHandover] = useState(false);
  const [handoverVerifyOtpDigits, setHandoverVerifyOtpDigits] = useState<string[]>(["", "", "", ""]);

  // COD and Doorstep Razorpay / Cash Payment States
  const isPrepaidOrQrSettled = Boolean(
    (order as any).isPaid ||
    String((order as any).paymentStatus || "").toLowerCase() === "paid" ||
    ["online", "upi", "razorpay", "razorpay_qr", "razorpay_upi"].includes(
      String(order.paymentMode || "").toLowerCase()
    )
  );
  const isCodOrder = Boolean(
    !isPrepaidOrQrSettled &&
    ((order as any).isCod ||
      order.paymentMode === "cash" ||
      order.paymentMode === "cod" ||
      (order as any).paymentMethod === "cash" ||
      (order as any).paymentMethod === "cod")
  );
  const [isPaymentConfirmed, setIsPaymentConfirmed] = useState<boolean>(!isCodOrder);
  const [paymentMethodUsed, setPaymentMethodUsed] = useState<"razorpay_upi" | "cash">(
    isPrepaidOrQrSettled ? "razorpay_upi" : "cash"
  );
  const [isCollectingCash, setIsCollectingCash] = useState<boolean>(false);
  const [isCheckingArrival, setIsCheckingArrival] = useState<boolean>(false);
  const [hasArrivedAtCustomer, setHasArrivedAtCustomer] = useState<boolean>(() =>
    Boolean((safeOrder as any).riderArrivedAtCustomer || (safeOrder as any).arrivedAtCustomerAt)
  );
  const [isSheetCollapsed, setIsSheetCollapsed] = useState<boolean>(false);
  const [isNetworkOffline, setIsNetworkOffline] = useState<boolean>(
    () => typeof navigator !== "undefined" && !navigator.onLine
  );
  useEffect(() => {
    const handleOnline = () => setIsNetworkOffline(false);
    const handleOffline = () => setIsNetworkOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);
  const isActionLockedRef = useRef<boolean>(false);
  const codPayableAmount =
    liveBillAmount > 0
      ? liveBillAmount
      : Number(
        (order as any).payableAmount ||
        (order as any).grandTotal ||
        (order as any).totalAmount ||
        (order as any).codAmount ||
        (order as any).amount ||
        0
      );

  const [handoverData, setHandoverData] = useState<{
    handoverOtp: string;
    pickupLegPayout: number;
    deliveryLegPayout: number;
  } | null>(() => {
    if (order.handoverOtp) {
      return {
        handoverOtp: order.handoverOtp,
        pickupLegPayout: order.pickupLegPayout || 28.0,
        deliveryLegPayout: 25.0,
      };
    }
    return null;
  });

  const [isWaitingPartnerHandoverConfirm, setIsWaitingPartnerHandoverConfirm] = useState<boolean>(() => {
    if ((safeOrder as any).isWaitingPartnerHandoverConfirm !== undefined) {
      const s = String((safeOrder as any).canonicalStatus || safeOrder.status || "").toLowerCase();
      const confirmed = Boolean(
        (safeOrder as any).partnerHandoverConfirmed ||
        s === "store_drop_confirmed" ||
        s === "processing" ||
        s === "processing_started" ||
        s === "washing" ||
        s === "ironing" ||
        s === "ready_for_delivery" ||
        s === "ready"
      );
      return Boolean((safeOrder as any).isWaitingPartnerHandoverConfirm) && !confirmed;
    }
    const s = String((safeOrder as any).canonicalStatus || safeOrder.status || "").toLowerCase();
    const isHandoverInit = Boolean(
      (safeOrder as any).riderHandoverInitiated ||
      (safeOrder as any).droppedAtPartnerAt ||
      (safeOrder as any).stage === "arrived_store" ||
      s === "at_partner" ||
      s === "at-partner" ||
      s === "at_store"
    );
    const isAlreadyConfirmed = Boolean(
      (safeOrder as any).partnerHandoverConfirmed ||
      s === "store_drop_confirmed" ||
      s === "processing" ||
      s === "processing_started" ||
      s === "washing" ||
      s === "ironing" ||
      s === "ready_for_delivery" ||
      s === "ready" ||
      (safeOrder as any).processingStartedAt
    );
    return isHandoverInit && !isAlreadyConfirmed;
  });
  const isWaitingPartnerHandoverConfirmRef = useRef(isWaitingPartnerHandoverConfirm);
  isWaitingPartnerHandoverConfirmRef.current = isWaitingPartnerHandoverConfirm;

  const getStageRank = useCallback(
    (s: TripStage, leg: "pickup_to_store" | "store_to_customer") => computeStageRank(s, leg),
    []
  );

  const [stage, setStageRaw] = useState<TripStage>(() => inferStageFromOrder(safeOrder));
  const stageRef = useRef<TripStage>(stage);
  const lastTrackedOrderIdRef = useRef<string>(String(order?.orderId || (order as any)?.id || ""));
  const setStage = useCallback(
    (nextStage: TripStage, legOverride?: "pickup_to_store" | "store_to_customer") => {
      const targetLeg = legOverride || currentLegRef.current;
      const curRank = getStageRank(stageRef.current, currentLegRef.current);
      const nextRank = getStageRank(nextStage, targetLeg);
      if (nextRank < curRank) {
        return;
      }
      stageRef.current = nextStage;
      setStageRaw(nextStage);
    },
    [getStageRank]
  );

  // Reset monotonic tracking only when switching to a genuinely different order ID
  useEffect(() => {
    const nextOrderId = String(order?.orderId || (order as any)?.id || "");
    if (nextOrderId && nextOrderId !== lastTrackedOrderIdRef.current) {
      lastTrackedOrderIdRef.current = nextOrderId;
      const initialStage = ((order as any)?.stage as TripStage) || "en_route_pickup";
      const initialLeg = ((order as any)?.currentLeg as "pickup_to_store" | "store_to_customer") || currentLegRef.current;
      currentLegRef.current = initialLeg;
      stageRef.current = initialStage;
      setCurrentLegRaw(initialLeg);
      setStageRaw(initialStage);
    }
  }, [order?.orderId, (order as any)?.id]);
  const [distanceMeters, setDistanceMeters] = useState(order.distanceMeters || 258);
  const [waitingSeconds, setWaitingSeconds] = useState(180); // 3 mins waiting from video
  const [isWaitingTimerActive, setIsWaitingTimerActive] = useState(false);
  const [otpDigits, setOtpDigits] = useState<string[]>(["", "", "", ""]);
  const [showChatModal, setShowChatModal] = useState(false);
  const [showCallModal, setShowCallModal] = useState(false);
  const [showTimelineModal, setShowTimelineModal] = useState(false);
  const [showTripDetailModal, setShowTripDetailModal] = useState(false);
  const [acceptedTime] = useState(() => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  const [arrivedTime, setArrivedTime] = useState<string | null>(() => (order as any).arrivedTime || null);
  const [startTime, setStartTime] = useState<string | null>(() => (order as any).startTime || null);
  const [completedTime, setCompletedTime] = useState<string | null>(null);
  const [showVoiceNavModal, setShowVoiceNavModal] = useState(false);
  const captainBearingRef = useRef<number>(0);
  const [nextTurnManeuver, setNextTurnManeuver] = useState<ManeuverType>("straight");
  const [nextTurnDistanceM, setNextTurnDistanceM] = useState<number>(order.distanceMeters || 250);
  const [nextTurnInstruction, setNextTurnInstruction] = useState<string>("");
  const prevCaptainPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const captainMarkerRef = useRef<OlaHtmlMarkerHandle | null>(null);
  const customerMarkerRef = useRef<OlaHtmlMarkerHandle | null>(null);
  const storeMarkerRef = useRef<OlaHtmlMarkerHandle | null>(null);
  const hudAnimatedPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const hudAnimatedHeadingRef = useRef<number>(0);
  const hudAnimFrameRef = useRef<number | null>(null);

  const [chatMessages, setChatMessages] = useState<Array<{ sender: "rider" | "customer"; text: string; time: string }>>([]);
  const [inputMsg, setInputMsg] = useState("");
  const [sliderProgress, setSliderProgress] = useState(0);

  const [captainDispatchOtp, setCaptainDispatchOtp] = useState<string>(
    order.dispatchOtp || order.handoverOtp || ""
  );
  const [partnerStoreName, setPartnerStoreName] = useState(order.partnerName || t("QuickPress Partner Store"));
  const [partnerStoreAddress, setPartnerStoreAddress] = useState(
    order.partnerAddress ||
    (order.rideType === "delivery" || order.rideType === "handover_delivery" ? order.pickupAddress : "") ||
    t("Partner Store")
  );
  const [customerAddress, setCustomerAddress] = useState(
    (order as any).customerAddress ||
    (order.rideType === "delivery" || order.rideType === "handover_delivery"
      ? order.dropAddress
      : order.pickupAddress || order.dropAddress) ||
    t("Customer Address")
  );
  const [showManualHandoverInput, setShowManualHandoverInput] = useState(false);
  const [showCaptainReviewModal, setShowCaptainReviewModal] = useState(false);
  const [hasRatedTrip, setHasRatedTrip] = useState(false);
  const [isAddressCopied, setIsAddressCopied] = useState(false);

  // --- VIDEO THEME INTEGRATION STATES (RAPIDO YELLOW THEME) ---
  const [showArrivedConfirmModal, setShowArrivedConfirmModal] = useState(false);
  const [showHandoverConfirmModal, setShowHandoverConfirmModal] = useState(false);
  const [showProximityWarningModal, setShowProximityWarningModal] = useState(false);
  const [showDedicatedOtpScreen, setShowDedicatedOtpScreen] = useState<boolean>(() => {
    if ((safeOrder as any).showDedicatedOtpScreen !== undefined) {
      return Boolean((safeOrder as any).showDedicatedOtpScreen);
    }
    const s = String(safeOrder.status || "").toLowerCase();
    const savedStage = (safeOrder as any).stage;
    return savedStage === "arrived_pickup" || s === "arrived_pickup";
  });
  const [dedicatedOtpMode, setDedicatedOtpModeRaw] = useState<"pickup" | "delivery" | "store_dispatch">(() => {
    const s = String((safeOrder as any).canonicalStatus || safeOrder.status || "").toLowerCase();
    if (
      s === "out_for_delivery" ||
      s === "dispatch_otp_verified" ||
      s === "delivery_otp_pending" ||
      s === "delivery_otp_verified" ||
      (safeOrder as any).dispatchOtpVerified
    ) {
      return "delivery";
    }
    if ((safeOrder as any).dedicatedOtpMode) {
      return (safeOrder as any).dedicatedOtpMode;
    }
    if (s === "ready_for_delivery" || s === "ready" || s === "ready_pickup_store") {
      return "store_dispatch";
    }
    if (currentLeg === "store_to_customer" || safeOrder.rideType === "delivery") {
      return "delivery";
    }
    return "pickup";
  });
  const dedicatedOtpModeRef = useRef<"pickup" | "delivery" | "store_dispatch">(dedicatedOtpMode);
  const setDedicatedOtpMode = useCallback(
    (nextMode: "pickup" | "delivery" | "store_dispatch") => {
      if (
        (dedicatedOtpModeRef.current === "delivery" ||
          (stageRef.current === "in_trip" && currentLegRef.current === "store_to_customer")) &&
        nextMode !== "delivery"
      ) {
        return;
      }
      dedicatedOtpModeRef.current = nextMode;
      setDedicatedOtpModeRaw(nextMode);
    },
    []
  );

  // Synchronize incoming order stage updates from parent / storage (strictly forward-only within same order)
  useEffect(() => {
    if (!order) return;
    const incomingLeg = ((order as any).currentLeg as "pickup_to_store" | "store_to_customer" | undefined) || currentLegRef.current;
    if (incomingLeg && incomingLeg !== currentLegRef.current) {
      setCurrentLeg(incomingLeg);
    }
    const incomingStage = (order as any).stage as TripStage;
    if (incomingStage && incomingStage !== stageRef.current) {
      const curRank = getStageRank(stageRef.current, currentLegRef.current);
      const nextRank = getStageRank(incomingStage, incomingLeg);
      if (nextRank >= curRank) {
        setStage(incomingStage, incomingLeg);
      }
    }
    if ((order as any).showDedicatedOtpScreen !== undefined && (order as any).showDedicatedOtpScreen !== showDedicatedOtpScreen) {
      setShowDedicatedOtpScreen(Boolean((order as any).showDedicatedOtpScreen));
    }
    if ((order as any).dedicatedOtpMode && (order as any).dedicatedOtpMode !== dedicatedOtpMode) {
      setDedicatedOtpMode((order as any).dedicatedOtpMode);
    }
    const incomingDispatch = order.dispatchOtp || (order as any).handoverOtp;
    if (incomingDispatch && String(incomingDispatch) !== captainDispatchOtp) {
      setCaptainDispatchOtp(String(incomingDispatch));
    }
  }, [
    order?.orderId,
    order?.dispatchOtp,
    (order as any)?.handoverOtp,
    (order as any)?.stage,
    (order as any)?.showDedicatedOtpScreen,
    (order as any)?.dedicatedOtpMode,
    (order as any)?.currentLeg,
    getStageRank,
    setCurrentLeg,
    setStage,
  ]);

  const [dedicatedOtpDigits, setDedicatedOtpDigits] = useState<string[]>(["", "", "", ""]);
  const [isOtpUpdatingStatus, setIsOtpUpdatingStatus] = useState(false);
  const [showQuickPressMapsModal, setShowQuickPressMapsModal] = useState(false);
  const [showPerfectPickupBanner, setShowPerfectPickupBanner] = useState(false);
  const [showCompleteRideConfirmation, setShowCompleteRideConfirmation] = useState(false);
  const [showPaymentScreen, setShowPaymentScreen] = useState(false);
  const [isPaymentSuccessStep, setIsPaymentSuccessStep] = useState(false);
  const [isCashCollected, setIsCashCollected] = useState<boolean>(() =>
    Boolean(
      (safeOrder as any).cashCollectedByRider ||
      (isPrepaidOrQrSettled && String(safeOrder.paymentMode || "").toLowerCase() === "cash")
    )
  );
  const [showOrderCompleteRatingScreen, setShowOrderCompleteRatingScreen] = useState(false);
  const [currentSpeed, setCurrentSpeed] = useState<number>(0);
  const [customerRating, setCustomerRating] = useState<number>(5);
  const [ratingReaction, setRatingReaction] = useState<string>("VERY GOOD");
  const [selectedRatingTags, setSelectedRatingTags] = useState<string[]>(["Polite", "Timely"]);
  const [isQrGenerated, setIsQrGenerated] = useState(false);
  const [quickMessageText, setQuickMessageText] = useState(() => t("I am on my way to your pickup location"));

  // Option 4: Doorstep Garment Intake & Security Bag Tagging (Deterministic real tag)
  const [bagTagCode, setBagTagCode] = useState<string>(
    order.bagTag ||
    order.bag_tag ||
    (order as any)?.garmentVerification?.doorstepPickup?.bagTag ||
    (order.orderCode ? `QP-BAG-${order.orderCode.slice(-4).toUpperCase()}` : "")
  );
  const [showRouteBatchModal, setShowRouteBatchModal] = useState<boolean>(false);

  const handleRatingChange = (stars: number) => {
    setCustomerRating(stars);
    triggerHaptic(30);
    if (stars === 5) setRatingReaction("EXCELLENT");
    else if (stars === 4) setRatingReaction("VERY GOOD");
    else if (stars === 3) setRatingReaction("GOOD");
    else if (stars === 2) setRatingReaction("AVERAGE");
    else setRatingReaction("POOR");
  };

  const handleCopyAddress = (address: string) => {
    if (!address) return;
    navigator.clipboard.writeText(address);
    setIsAddressCopied(true);
    toast.success(t("Address Copied!"));
    setTimeout(() => setIsAddressCopied(false), 2000);
  };

  const handleOpenWhatsApp = (phone?: string, name?: string) => {
    if (!phone) {
      toast.error(t("Contact phone not available"));
      return;
    }
    let clean = phone.replace(/[^0-9]/g, "");
    if (clean.length === 10) clean = "91" + clean;
    const orderRef = order.orderCode || (order.orderId ? order.orderId.slice(-6).toUpperCase() : "");
    const msg = t("Namaste {name}, QuickPress Captain here for Order #{orderRef}. I am on my way to your location.", {
      name: name || t("Ji"),
      orderRef,
    });
    window.open(`https://wa.me/${clean}?text=${encodeURIComponent(msg)}`, "_blank");
  };

  // SLA Processing Timer for Leg 1 store processing (Strict Real-Time Sync)
  const computeProcessingSecs = useCallback(() => {
    const readyAt =
      order.estimatedReadyAt ||
      order.expectedReadyAt ||
      (order as any).processingTimeline?.expectedReadyAt;
    if (readyAt) {
      const parsed = new Date(readyAt).getTime();
      if (Number.isFinite(parsed)) {
        const diff = Math.floor((parsed - Date.now()) / 1000);
        return Number.isFinite(diff) ? Math.max(0, diff) : 0;
      }
    }
    return null;
  }, [order.estimatedReadyAt, order.expectedReadyAt, (order as any).processingTimeline?.expectedReadyAt]);

  const [processingRemainingSecs, setProcessingRemainingSecs] = useState<number>(() => {
    const readyAt =
      order.estimatedReadyAt ||
      order.expectedReadyAt ||
      (order as any).processingTimeline?.expectedReadyAt;
    if (readyAt) {
      const parsed = new Date(readyAt).getTime();
      if (Number.isFinite(parsed)) {
        const diff = Math.floor((parsed - Date.now()) / 1000);
        return Number.isFinite(diff) ? Math.max(0, diff) : 0;
      }
    }
    const mins = order.processingEstimateMinutes || 120;
    return mins * 60;
  });
  const [processingTotalSecs, setProcessingTotalSecs] = useState<number>(() => {
    const mins = order.processingEstimateMinutes || 120;
    return mins * 60;
  });

  // Keep remaining time real-time in sync with absolute expectedReadyAt
  useEffect(() => {
    const realSecs = computeProcessingSecs();
    if (realSecs !== null) {
      setProcessingRemainingSecs(realSecs);
    }
  }, [computeProcessingSecs]);

  // Handle Back to Trips page without cancelling the trip (works from OTP screens too)
  const handleBack = useCallback(() => {
    triggerHaptic(40);
    if (onBackToTrips) {
      onBackToTrips();
    } else {
      navigate({ to: "/orders" });
    }
  }, [onBackToTrips, navigate]);

  // Keep active order and stage persisted to localStorage on every state change
  useEffect(() => {
    if (!order.orderId) return;
    try {
      const cur = localStorage.getItem("qp_active_rider_order");
      const parsed = cur ? JSON.parse(cur) : { ...order };
      let changed = false;
      if (parsed.stage !== stage) {
        parsed.stage = stage;
        changed = true;
      }
      if (parsed.currentLeg !== currentLeg) {
        parsed.currentLeg = currentLeg;
        changed = true;
      }
      if (parsed.showDedicatedOtpScreen !== showDedicatedOtpScreen) {
        parsed.showDedicatedOtpScreen = showDedicatedOtpScreen;
        changed = true;
      }
      if (parsed.dedicatedOtpMode !== dedicatedOtpMode) {
        parsed.dedicatedOtpMode = dedicatedOtpMode;
        changed = true;
      }
      if (parsed.isWaitingPartnerHandoverConfirm !== isWaitingPartnerHandoverConfirm) {
        parsed.isWaitingPartnerHandoverConfirm = isWaitingPartnerHandoverConfirm;
        changed = true;
      }
      if (stage === "arrived_store" && currentLeg === "pickup_to_store" && !parsed.riderHandoverInitiated) {
        parsed.status = parsed.status || "at_partner";
        parsed.riderHandoverInitiated = true;
        changed = true;
      }
      if (arrivedTime && parsed.arrivedTime !== arrivedTime) {
        parsed.arrivedTime = arrivedTime;
        changed = true;
      }
      if (startTime && parsed.startTime !== startTime) {
        parsed.startTime = startTime;
        changed = true;
      }
      if (changed) {
        localStorage.setItem("qp_active_rider_order", JSON.stringify(parsed));
        localStorage.setItem("qp_active_delivery_order", JSON.stringify(parsed));
        window.dispatchEvent(new CustomEvent("qp:active_order_sync", { detail: parsed }));
      }
    } catch { }
  }, [stage, currentLeg, showDedicatedOtpScreen, dedicatedOtpMode, isWaitingPartnerHandoverConfirm, arrivedTime, startTime, order.orderId]);

  // Android Hardware Back Handler: return cleanly to Trips list while keeping trip & OTP resumable
  useEffect(() => {
    const onAndroidBack = (e: any) => {
      try {
        if (typeof e?.preventDefault === "function") e.preventDefault();
      } catch { }
      if (onBackToTrips) {
        onBackToTrips();
      } else {
        navigate({ to: "/orders" });
      }
    };

    window.addEventListener("qp:android-back", onAndroidBack);
    return () => {
      window.removeEventListener("qp:android-back", onAndroidBack);
    };
  }, [onBackToTrips, navigate]);

  // Ticking countdown timer when stage === "store_processing" (computes against real-time timestamp)
  useEffect(() => {
    if (stage !== "store_processing") return;
    const interval = setInterval(() => {
      const realSecs = computeProcessingSecs();
      if (realSecs !== null) {
        setProcessingRemainingSecs(realSecs);
      } else {
        setProcessingRemainingSecs((prev) => Math.max(0, prev - 1));
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [stage, computeProcessingSecs]);

  // Format HH:MM:SS for countdown timer
  const formatCountdown = (totalSecs: number) => {
    const s = Number.isFinite(totalSecs) && totalSecs > 0 ? Math.floor(totalSecs) : 0;
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) {
      return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  // Load dispatch OTP for Rider 2 (skip for simulated test orders)
  useEffect(() => {
    if (order.orderId && !order.orderId.startsWith("TEST-")) {
      fetchDispatchOtp(order.orderId)
        .then((res) => {
          if (res?.dispatchOtp) setCaptainDispatchOtp(res.dispatchOtp);
          if (res?.partnerName) setPartnerStoreName(res.partnerName);
          if (res?.partnerAddress) setPartnerStoreAddress(res.partnerAddress);
          if (res?.processingEstimateMinutes && !order.processingEstimateMinutes) {
            setProcessingTotalSecs(res.processingEstimateMinutes * 60);
          }
          if (res?.isVerified || res?.status === "out_for_delivery" || res?.status === "OUT_FOR_DELIVERY") {
            if (stage === "arrived_pickup") {
              unlockAudioContext();
              playSuccessChime();
              speakDispatchOtpVerified();
              toast.success(t("✓ Dispatch OTP verified by Partner! Navigating to customer."));
              setCurrentLeg("store_to_customer");
              setStage("in_trip", "store_to_customer");
              setIsInAppNavActive(true);
              setStartTime(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
            }
          }
        })
        .catch(() => { });
    }
  }, [order.orderId, stage]);

  const onTripCompletedRef = useRef(onTripCompleted);
  const onCancelTripRef = useRef(onCancelTrip);
  const navigateRef = useRef(navigate);
  onTripCompletedRef.current = onTripCompleted;
  onCancelTripRef.current = onCancelTrip;
  navigateRef.current = navigate;

  // Verify order status on mount/order switch and auto-exit if order is already completed / delivered / cancelled
  useEffect(() => {
    const targetId = order.orderId || order.id;
    if (!targetId || targetId.startsWith("TEST-")) return;

    let isMounted = true;
    const checkLiveStatus = async () => {
      try {
        const liveOrder = await fetchRiderOrder(targetId);
        if (!isMounted) return;
        const liveBill = Number(
          (liveOrder as any)?.payableAmount ??
          (liveOrder as any)?.grandTotal ??
          (liveOrder as any)?.totalAmount ??
          (liveOrder as any)?.codAmount ??
          (liveOrder as any)?.amount ??
          0
        );
        if (liveBill > 0) setLiveBillAmount(liveBill);
        const liveEarning = Number((liveOrder as any)?.estimatedEarning ?? (liveOrder as any)?.fare ?? 0);
        if (liveEarning > 0) setLiveFare(liveEarning);
        const liveDispOtp =
          (liveOrder as any)?.dispatchOtp ||
          (liveOrder as any)?.otp?.dispatch?.code ||
          (liveOrder as any)?.otp?.dispatch;
        if (liveDispOtp) setCaptainDispatchOtp(String(liveDispOtp));
        const liveBag =
          (liveOrder as any)?.bagTag ||
          (liveOrder as any)?.garmentVerification?.doorstepPickup?.bagTag;
        if (liveBag) setBagTagCode(String(liveBag));
        if ((liveOrder as any)?.partnerName) setPartnerStoreName(String((liveOrder as any).partnerName));
        if ((liveOrder as any)?.partnerAddress) setPartnerStoreAddress(String((liveOrder as any).partnerAddress));
        const srvCustAddr =
          (liveOrder as any)?.customerAddress ||
          (liveOrder as any)?.deliveryAddress ||
          ((liveOrder as any)?.taskType !== "delivery" ? (liveOrder as any)?.pickupAddress : "");
        if (srvCustAddr) setCustomerAddress(String(srvCustAddr));
        const srvCust = (liveOrder as any)?.customerCoords || (liveOrder as any)?.deliveryLocation || ((liveOrder as any)?.taskType !== "delivery" ? (liveOrder as any)?.pickupLocation : null);
        const clat = Number(srvCust?.lat ?? srvCust?.latitude ?? 0);
        const clng = Number(srvCust?.lng ?? srvCust?.longitude ?? 0);
        if (Math.abs(clat) > 0.001 || Math.abs(clng) > 0.001) {
          setLiveCustomerCoords({ lat: clat, lng: clng });
        }
        const srvPart = (liveOrder as any)?.partnerCoords || (liveOrder as any)?.partnerLocation || ((liveOrder as any)?.taskType === "delivery" ? (liveOrder as any)?.pickupLocation : null);
        const plat = Number(srvPart?.lat ?? srvPart?.latitude ?? 0);
        const plng = Number(srvPart?.lng ?? srvPart?.longitude ?? 0);
        if (Math.abs(plat) > 0.001 || Math.abs(plng) > 0.001) {
          setLivePartnerCoords({ lat: plat, lng: plng });
        }
        const s = String((liveOrder as any)?.canonicalStatus || liveOrder?.status || "").toLowerCase();
        const partnerConfirmed = Boolean((liveOrder as any)?.partnerHandoverConfirmed);
        const livePayBlock = ((liveOrder as any)?.payment || {}) as any;
        const livePayMode = String((liveOrder as any)?.paymentMode || livePayBlock?.mode || "").toLowerCase();
        const liveIsPaid = Boolean(
          (liveOrder as any)?.isPaid ||
          String((liveOrder as any)?.paymentStatus || "").toLowerCase() === "paid" ||
          livePayBlock?.paid ||
          (liveOrder as any)?.cashCollectedByRider
        );
        if (liveIsPaid) {
          const paidMethod = livePayMode === "cash" || livePayMode === "cod" || (liveOrder as any)?.cashCollectedByRider
            ? "cash"
            : "razorpay_upi";
          setIsPaymentConfirmed(true);
          setPaymentMethodUsed(paidMethod);
          if (paidMethod === "cash") setIsCashCollected(true);
        }
        if ((liveOrder as any)?.riderArrivedAtCustomer || (liveOrder as any)?.arrivedCustomerAt || s === "arrived_at_customer") {
          setHasArrivedAtCustomer(true);
        }
        const isDeliveryPhase =
          String((liveOrder as any)?.taskType || "").toLowerCase() === "delivery" ||
          [
            "ready_for_delivery",
            "ready",
            "ready-for-delivery",
            "delivery_rider_assigning",
            "delivery_rider_assigned",
            "delivery_rider_2_assigned",
            "delivery_rider_accepted",
            "handover_rider_assigned",
            "handover_otp_pending",
            "dispatch_otp_pending",
            "out_for_delivery",
            "dispatch_otp_verified",
            "arrived_at_customer",
            "delivery_otp_pending",
          ].includes(s);
        const isPickupHandedOff =
          !isDeliveryPhase &&
          currentLegRef.current === "pickup_to_store" &&
          order.rideType !== "delivery" &&
          order.rideType !== "handover_delivery" &&
          order.taskType !== "delivery" &&
          isPickupLegSupersededStatus(s, partnerConfirmed);

        // Skip destructive state exit if response came only from stale offline cache
        const fromOfflineCache = Boolean((liveOrder as any)?._fromOfflineCache);

        // Monotonic forward state sync from live server record (prevents stale stage on Resume)
        if (!isPickupHandedOff && !["delivered", "completed", "cancelled", "failed", "delivery_rider_reassigning", "delivery_reassignment_required"].includes(s)) {
          if (
            s === "ready_for_delivery" ||
            s === "ready" ||
            s === "ready-for-delivery" ||
            s === "dispatch_otp_pending" ||
            s === "delivery_rider_assigning" ||
            s === "delivery_rider_assigned" ||
            s === "delivery_rider_2_assigned" ||
            s === "delivery_rider_accepted" ||
            s === "handover_rider_assigned" ||
            s === "handover_otp_pending"
          ) {
            setIsWaitingPartnerHandoverConfirm(false);
            setCurrentLeg("store_to_customer");
            setStage("ready_pickup_store", "store_to_customer");
          } else if (s === "out_for_delivery" || s === "dispatch_otp_verified" || s === "delivery_otp_pending" || s === "arrived_at_customer") {
            setIsWaitingPartnerHandoverConfirm(false);
            setCurrentLeg("store_to_customer");
            setStage("in_trip", "store_to_customer");
          } else if ((s === "at_partner" || s === "at-partner" || s === "at_store") && !partnerConfirmed) {
            setStage("arrived_store", "pickup_to_store");
            setShowDedicatedOtpScreen(false);
            setIsWaitingPartnerHandoverConfirm(true);
          } else if (s === "picked_up" || s === "pickup_otp_verified" || s === "in_transit_to_store") {
            setStage("in_trip", "pickup_to_store");
            setShowDedicatedOtpScreen(false);
          } else if ((liveOrder as any)?.riderArrived || s === "arrived_pickup") {
            setStage("arrived_pickup", "pickup_to_store");
          }
        }

        if (!fromOfflineCache && (["delivered", "completed", "cancelled", "failed", "delivery_rider_reassigning", "delivery_reassignment_required"].includes(s) || isPickupHandedOff)) {
          const isReassigned = ["delivery_rider_reassigning", "delivery_reassignment_required"].includes(s);
          const isTerminalOrReassigned = [
            "delivered",
            "completed",
            "cancelled",
            "failed",
            "delivery_rider_reassigning",
            "delivery_reassignment_required",
          ].includes(s);
          if (isTerminalOrReassigned || isPickupHandedOff) {
            const isWaitingProcessing =
              isPickupHandedOff &&
              !isTerminalOrReassigned &&
              !["ready_for_delivery", "ready", "out_for_delivery", "delivery_otp_pending"].includes(s);
            try {
              if (isWaitingProcessing) {
                upsertWaitingOrderFromPayload(liveOrder, order, true);
              }
              localStorage.removeItem("qp_active_rider_order");
              localStorage.removeItem("qp_active_delivery_order");
              window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: null }));
            } catch { }
            toast.info(
              isReassigned
                ? t("Order #{code} delivery was reassigned to another captain.", { code: order.orderCode || targetId.slice(-6).toUpperCase() })
                : isWaitingProcessing
                ? t("Handover confirmed! Order #{code} moved to Waiting tab.", { code: order.orderCode || targetId.slice(-6).toUpperCase() })
                : isPickupHandedOff
                  ? t("Trip #{code} pickup completed and handed to store.", { code: order.orderCode || targetId.slice(-6).toUpperCase() })
                  : t("Trip #{code} is already completed/closed.", { code: order.orderCode || targetId.slice(-6).toUpperCase() })
            );
            if (isWaitingProcessing) {
              onBackToTrips?.();
              navigateRef.current({ to: "/orders", search: { tab: "waiting" } as any });
              return;
            }
            if (onTripCompletedRef.current) {
              onTripCompletedRef.current();
            } else if (onCancelTripRef.current) {
              onCancelTripRef.current();
            } else {
              navigateRef.current({ to: "/orders" });
            }
          }
        }
      } catch (err: any) {
        if (!isMounted) return;
        const st = err?.status || err?.statusCode;
        if (st === 404 || st === 410) {
          try {
            localStorage.removeItem("qp_active_rider_order");
            localStorage.removeItem("qp_active_delivery_order");
            window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: null }));
          } catch { }
          toast.info(t("Trip #{code} is no longer active.", { code: order.orderCode || targetId.slice(-6).toUpperCase() }));
          if (onTripCompletedRef.current) {
            onTripCompletedRef.current();
          } else {
            navigateRef.current({ to: "/orders" });
          }
        }
      }
    };

    void checkLiveStatus();
    return () => {
      isMounted = false;
    };
  }, [order.orderId, order.id, order.orderCode]);

  const persistPaymentToStorage = useCallback(
    (mode: "razorpay_qr" | "cash", cashCollected: boolean) => {
      try {
        const raw = localStorage.getItem("qp_active_rider_order");
        if (raw) {
          const parsed = JSON.parse(raw);
          const pid = String(parsed?.orderId || parsed?.id || "");
          if (!pid || pid === (order.orderId || order.id)) {
            parsed.isPaid = true;
            parsed.paymentStatus = "paid";
            parsed.paymentMode = mode;
            parsed.cashCollectedByRider = cashCollected;
            localStorage.setItem("qp_active_rider_order", JSON.stringify(parsed));
            localStorage.setItem("qp_active_delivery_order", JSON.stringify(parsed));
            window.dispatchEvent(new CustomEvent("qp:active_order_sync", { detail: parsed }));
          }
        }
      } catch { }
    },
    [order.orderId, order.id]
  );

  // Realtime payment webhook receiver synced at HUD level (prevents stale payment UI)
  useEffect(() => {
    const targetId = order.orderId || order.id;
    if (!targetId || String(targetId).startsWith("TEST-")) return;
    const leaveRoom = joinRiderOrderRoom(targetId);
    const unsubPayment = subscribeOrderPayment((evt: any) => {
      if (!evt || !evt.paid) return;
      const evtId = String(evt.orderId || evt.id || "");
      const evtCode = String(evt.orderCode || evt.code || "");
      const matches =
        (evtId && evtId === targetId) ||
        (order.orderCode && evtCode && evtCode.toLowerCase() === order.orderCode.toLowerCase());
      if (!matches) return;
      const isCash = String(evt.method || evt.paymentMode || "").toLowerCase() === "cash";
      setIsPaymentConfirmed(true);
      setPaymentMethodUsed(isCash ? "cash" : "razorpay_upi");
      if (isCash) setIsCashCollected(true);
      persistPaymentToStorage(isCash ? "cash" : "razorpay_qr", isCash);
    });
    return () => {
      leaveRoom();
      unsubPayment();
    };
  }, [order.orderId, order.id, order.orderCode, persistPaymentToStorage]);

  // Fallback heartbeat poll while at partner store for partner verification
  useEffect(() => {
    if (stage !== "arrived_pickup" || (!isHandoverRide && !isStorePickupForDelivery) || order.orderId?.startsWith("TEST-")) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetchDispatchOtp(order.orderId);
        if (res?.dispatchOtp) setCaptainDispatchOtp(res.dispatchOtp);
        if (res?.isVerified || res?.status === "out_for_delivery" || res?.status === "OUT_FOR_DELIVERY") {
          unlockAudioContext();
          playSuccessChime();
          speakDispatchOtpVerified();
          toast.success(t("✓ Dispatch OTP verified by Partner! Navigating to customer."));
          setCurrentLeg("store_to_customer");
          setStage("in_trip", "store_to_customer");
          setIsInAppNavActive(true);
          setStartTime(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
        }
      } catch { }
    }, 10000);
    return () => clearInterval(interval);
  }, [stage, isHandoverRide, isStorePickupForDelivery, order.orderId]);

  // Fallback heartbeat poll while in "arrived_store" waiting for partner to confirm handover
  useEffect(() => {
    if (stage !== "arrived_store" || !isWaitingPartnerHandoverConfirm || !order.orderId || order.orderId.startsWith("TEST-")) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetchDispatchOtp(order.orderId);
        const stat = String(res?.status || "").toLowerCase();
        const isConfirmed = Boolean(
          res?.partnerHandoverConfirmed ||
          stat === "store_drop_confirmed" ||
          stat === "processing" ||
          stat === "processing_started" ||
          stat === "washing" ||
          stat === "dry_cleaning" ||
          stat === "ironing" ||
          stat === "ready_for_delivery" ||
          stat === "ready" ||
          res?.processingStartedAt
        );
        if (isConfirmed) {
          setIsWaitingPartnerHandoverConfirm(false);
          const isReady = stat === "ready_for_delivery" || stat === "ready";
          setIsInAppNavActive(false);
          if (res?.estimatedReadyAt || (res as any)?.expectedReadyAt) {
            const readyAt = res?.estimatedReadyAt || (res as any)?.expectedReadyAt;
            const diff = Math.floor((new Date(readyAt).getTime() - Date.now()) / 1000);
            setProcessingRemainingSecs(Math.max(0, diff));
          }
          if (res?.processingEstimateMinutes) {
            setProcessingTotalSecs(res.processingEstimateMinutes * 60);
          }
          unlockAudioContext();
          playSuccessChime();
          if (isReady) {
            const dispCode = res?.dispatchOtp || captainDispatchOtp || order.dispatchOtp || "";
            if (res?.dispatchOtp) setCaptainDispatchOtp(res.dispatchOtp);
            setStage("ready_pickup_store");
            setCurrentLeg("store_to_customer");
            playTripAssignedBell();
            playOrderAlertSound(
              order.orderCode || order.orderId?.slice(-6) || "READY",
              String(Math.round(order.fare || 45)),
              order.partnerName || "Partner Store",
              dispCode ? `Dispatch Code: ${dispCode}` : order.partnerAddress || "Reach store"
            );
            speakLaundryReadyForDelivery();
            toast.success(t("Order Packed & Ready! Show Dispatch Code to Store Partner."));
          } else {
            speakStoreProcessingStarted(res?.processingEstimateMinutes || 120);
            handleStoreIntakeVerified(true, {
              processingStartedAt: res?.processingStartedAt,
              estimatedReadyAt: res?.estimatedReadyAt || (res as any)?.expectedReadyAt,
              processingEstimateMinutes: res?.processingEstimateMinutes,
            });
          }
        }
      } catch { }
    }, 3000);
    return () => clearInterval(interval);
  }, [stage, isWaitingPartnerHandoverConfirm, order.orderId]);

  // Fallback heartbeat poll while in "store_processing" waiting for partner to finish cleaning
  useEffect(() => {
    if (stage !== "store_processing" || !order.orderId || order.orderId.startsWith("TEST-")) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetchDispatchOtp(order.orderId);
        if (res?.dispatchOtp) setCaptainDispatchOtp(res.dispatchOtp);
        if (res?.processingEstimateMinutes && !order.processingEstimateMinutes) {
          setProcessingTotalSecs(res.processingEstimateMinutes * 60);
        }
        if (
          res?.status === "ready_for_delivery" ||
          res?.status === "READY_FOR_DELIVERY" ||
          res?.status === "out_for_delivery" ||
          res?.status === "OUT_FOR_DELIVERY" ||
          res?.status === "ready" ||
          res?.isVerified
        ) {
          const dispCode = res?.dispatchOtp || captainDispatchOtp || order.dispatchOtp || "";
          unlockAudioContext();
          playTripAssignedBell();
          playOrderAlertSound(
            order.orderCode || order.orderId?.slice(-6) || "READY",
            String(Math.round(order.fare || 45)),
            order.partnerName || "Partner Store",
            dispCode ? `Dispatch Code: ${dispCode}` : order.partnerAddress || "Reach store"
          );
          playSuccessChime();
          speakLaundryReadyForDelivery();
          toast.success(t("Order Packed & Ready! Go to Partner Store to collect package."));
          setStage("ready_pickup_store");
        }
      } catch { }
    }, 4000);
    return () => clearInterval(interval);
  }, [stage, order.orderId]);

  // Polling while in "ready_pickup_store" waiting for partner to verify dispatch OTP
  useEffect(() => {
    if (stage !== "ready_pickup_store" || !order.orderId || order.orderId.startsWith("TEST-")) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetchDispatchOtp(order.orderId);
        if (res?.dispatchOtp) setCaptainDispatchOtp(res.dispatchOtp);
        if (
          res?.status === "out_for_delivery" ||
          res?.status === "OUT_FOR_DELIVERY" ||
          res?.isVerified
        ) {
          unlockAudioContext();
          playSuccessChime();
          speakDispatchOtpVerified();
          toast.success(t("✓ Dispatch OTP verified by Partner! Navigating to customer."));
          setCurrentLeg("store_to_customer");
          setStage("in_trip", "store_to_customer");
          setIsInAppNavActive(true);
          setStartTime(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
          setTimeout(() => {
            launchTurnByTurnOlaMaps(customerCoords, captainCoords, order.customerName || t("Customer"));
          }, 600);
        }
      } catch { }
    }, 3000);
    return () => clearInterval(interval);
  }, [stage, order.orderId]);

  // Real-time socket listener for order ready, processing & dispatch verification events
  useEffect(() => {
    if (!order.orderId) return;
    const handleOrderEvent = (data: any) => {
      const oid = data?.orderId || data?.id || data?._id;
      if (oid === order.orderId) {
        const stat = String(data?.status || "").toLowerCase();

        const isHandoverConfirmedEvent = Boolean(
          data?.event === "order.handover_confirmed" ||
          data?.partnerHandoverConfirmed ||
          stat === "store_drop_confirmed"
        );

        // 1. Partner confirmed handover OR started washing -> move to Waiting tab with live timer & credit payout
        if (
          isHandoverConfirmedEvent ||
          stat === "processing" ||
          stat === "processing_started" ||
          stat === "washing" ||
          stat === "ironing" ||
          data?.event === "order.processing_started" ||
          data?.processingStartedAt
        ) {
          const readyAt = data?.expectedReadyAt || data?.estimatedReadyAt;
          if (readyAt) {
            const diff = Math.floor((new Date(readyAt).getTime() - Date.now()) / 1000);
            setProcessingRemainingSecs(Math.max(0, diff));
          }
          if (data.processingEstimateMinutes) {
            setProcessingTotalSecs(data.processingEstimateMinutes * 60);
          }
          if (isWaitingPartnerHandoverConfirmRef.current || stage === "arrived_store") {
            if (isWaitingPartnerHandoverConfirmRef.current || stage === "arrived_store" || !isDeliveryRide) {
              setIsWaitingPartnerHandoverConfirm(false);
              setIsInAppNavActive(false);
              unlockAudioContext();
              playSuccessChime();
              speakStoreProcessingStarted(data.processingEstimateMinutes || 120);
              handleStoreIntakeVerifiedRef.current(true, {
                processingStartedAt: data?.processingStartedAt,
                estimatedReadyAt: readyAt,
                processingEstimateMinutes: data?.processingEstimateMinutes,
              });
            } else if (stage !== "store_processing") {
              setStage("store_processing");
              setCurrentLeg("store_to_customer");
              speakStoreProcessingStarted(data.processingEstimateMinutes || 120);
            }
          }
        }

        // 2. Partner marked ready -> ring bell & prompt Captain to ask Partner for 4-digit Dispatch Code
        const isManualAdminReady = Boolean(
          data?.adminOverride ||
          data?.suppressAlarm ||
          String(data?.actorRole || "").toLowerCase() === "admin"
        );
        if (stat === "ready_for_delivery" || stat === "ready" || data?.event === "order.ready_for_delivery" || data?.event === "order.ready") {
          if (!isManualAdminReady) {
            unlockAudioContext();
            playTripAssignedBell();
            playOrderAlertSound(
              order.orderCode || order.orderId?.slice(-6) || "READY",
              String(Math.round(order.fare || 45)),
              order.partnerName || "Partner Store",
              `${order.partnerAddress || "Reach store"} · Ask Partner for Dispatch Code`
            );
            playSuccessChime();
            speakLaundryReadyForDelivery();
          }
          toast.success(t("Order Packed & Ready! Ask Store Partner for the 4-digit Dispatch Code."));
          setCurrentLeg("store_to_customer");
          setStage("ready_pickup_store", "store_to_customer");
        }

        // 3. Dispatch OTP verified by Partner OR Admin recovered to Out for Delivery / Delivery OTP -> advance cleanly
        if (
          stat === "out_for_delivery" ||
          stat === "delivery_otp_pending" ||
          stat === "dispatch_otp_verified" ||
          data?.dispatchOtpVerified ||
          data?.dispatchVerified
        ) {
          stopOrderAlertSound();
          stopBackgroundOrderRing();
          unlockAudioContext();
          playSuccessChime();
          if (!data?.adminOverride) {
            speakDispatchOtpVerified();
            toast.success(t("✓ Dispatch OTP verified by Partner! Navigating to customer."));
          } else {
            toast.info(t("Order status updated to Out for Delivery by Admin."));
          }
          setIsWaitingPartnerHandoverConfirm(false);
          setCurrentLeg("store_to_customer");
          setStage("in_trip", "store_to_customer");
          if (dedicatedOtpModeRef.current === "store_dispatch") {
            setDedicatedOtpMode("delivery");
            setShowDedicatedOtpScreen(false);
          }
          setIsInAppNavActive(true);
          setStartTime(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
          if (stat === "delivery_otp_pending") {
            setDedicatedOtpMode("delivery");
            setShowDedicatedOtpScreen(true);
          } else if (!data?.adminOverride) {
            setTimeout(() => {
              launchTurnByTurnOlaMaps(customerCoords, captainCoords, order.customerName || t("Customer"));
            }, 600);
          }
        }

        // 3b. Delivered (OTP verified or Admin override)
        if (stat === "delivered" || stat === "delivery_otp_verified") {
          try {
            localStorage.removeItem("qp_active_rider_order");
            localStorage.removeItem("qp_active_delivery_order");
            window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: null }));
          } catch { }
          setShowDedicatedOtpScreen(false);
          setStage("completed");
          if (onTripCompleted) onTripCompleted();
        }

        // 4. Order / Ride Cancelled by Customer or Store
        if (
          stat === "cancelled" ||
          data?.event === "order.cancelled" ||
          data?.event === "ride.cancelled"
        ) {
          try {
            localStorage.removeItem("qp_active_rider_order");
            localStorage.removeItem("qp_active_delivery_order");
            window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: null }));
          } catch { }
          toast.error(t("This order was cancelled by the customer/store."));
          if (onCancelTrip) {
            onCancelTrip();
          } else if (onTripCompleted) {
            onTripCompleted();
          } else {
            navigate({ to: "/orders" });
          }
        }
      }
    };
    const handlePaymentConfirmedEvent = (data: any) => {
      if (!data?.paid) return;
      const evtOrderId = String(data?.orderId || "");
      const evtOrderCode = String(data?.orderCode || "");
      const matches =
        (evtOrderId && (evtOrderId === order.orderId || evtOrderId === (order as any).canonicalOrderId)) ||
        (order.orderCode && evtOrderCode && evtOrderCode.toLowerCase() === order.orderCode.toLowerCase());
      if (matches) {
        setPaymentMethodUsed("razorpay_upi");
        setIsPaymentConfirmed(true);
      }
    };
    try {
      const socket = initRiderSocket();
      socket?.on("order.handover_confirmed", handleOrderEvent);
      socket?.on("order.processing", handleOrderEvent);
      socket?.on("order.processing_started", handleOrderEvent);
      socket?.on("order.ready", handleOrderEvent);
      socket?.on("order.ready_for_delivery", handleOrderEvent);
      socket?.on("order.status_changed", handleOrderEvent);
      socket?.on("order.out_for_delivery", handleOrderEvent);
      socket?.on("order.dispatch_verified", handleOrderEvent);
      socket?.on("order.payment_confirmed", handlePaymentConfirmedEvent);
      socket?.on("order.cancelled", handleOrderEvent);
      socket?.on("ride.cancelled", handleOrderEvent);
      return () => {
        socket?.off("order.handover_confirmed", handleOrderEvent);
        socket?.off("order.processing", handleOrderEvent);
        socket?.off("order.processing_started", handleOrderEvent);
        socket?.off("order.ready", handleOrderEvent);
        socket?.off("order.ready_for_delivery", handleOrderEvent);
        socket?.off("order.status_changed", handleOrderEvent);
        socket?.off("order.out_for_delivery", handleOrderEvent);
        socket?.off("order.dispatch_verified", handleOrderEvent);
        socket?.off("order.payment_confirmed", handlePaymentConfirmedEvent);
        socket?.off("order.cancelled", handleOrderEvent);
        socket?.off("ride.cancelled", handleOrderEvent);
      };
    } catch { }
    return undefined;
  }, [order.orderId, stage]);


  const handleVerifyHandoverTransfer = async (directOtp?: string) => {
    const code = (directOtp || handoverVerifyOtpDigits.join("")).replace(/\D/g, "").slice(0, 4);
    if (code.length !== 4) {
      toast.error(t("Please enter the 4-digit Dispatch Code shared by Partner Store"));
      return;
    }
    if (isVerifyingHandover) return;
    try {
      setIsVerifyingHandover(true);
      triggerHaptic();
      try {
        await startDelivery(order.orderId, code);
      } catch (startErr: any) {
        if (isHandoverRide) {
          await verifyHandoverOtp(order.orderId, code);
        } else {
          throw startErr;
        }
      }
      stopOrderAlertSound();
      stopBackgroundOrderRing();
      unlockAudioContext();
      playSuccessChime();
      speakDispatchOtpVerified();
      toast.success(t("Dispatch Code verified! Order is now Out for Delivery."));
      const startedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setIsWaitingPartnerHandoverConfirm(false);
      setCurrentLeg("store_to_customer");
      setStage("in_trip", "store_to_customer");
      setDedicatedOtpMode("delivery");
      setShowDedicatedOtpScreen(false);
      setIsInAppNavActive(true);
      setStartTime(startedAt);
      setHandoverVerifyOtpDigits(["", "", "", ""]);

      try {
        const syncedOrder: any = {
          ...order,
          status: "out_for_delivery",
          canonicalStatus: "out_for_delivery",
          stage: "in_trip",
          currentLeg: "store_to_customer",
          dispatchOtpVerified: true,
          dedicatedOtpMode: "delivery",
          showDedicatedOtpScreen: false,
          isWaitingPartnerHandoverConfirm: false,
          startTime: startedAt,
        };
        localStorage.setItem("qp_active_rider_order", JSON.stringify(syncedOrder));
        localStorage.setItem("qp_active_delivery_order", JSON.stringify(syncedOrder));
        window.dispatchEvent(new CustomEvent("qp:active_order_sync", { detail: syncedOrder }));
      } catch { }

      setTimeout(() => {
        launchTurnByTurnOlaMaps(customerCoords, captainCoords, order.customerName);
      }, 600);
    } catch (err: any) {
      toast.error(err?.message || t("Invalid Dispatch Code. Ask Partner Store and try again."));
    } finally {
      setIsVerifyingHandover(false);
    }
  };

  const handleOwnFleetStartDelivery = async () => {
    if (isVerifyingHandover) return;
    try {
      setIsVerifyingHandover(true);
      triggerHaptic();
      if (order.orderId && !order.orderId.startsWith("TEST-")) {
        await startDelivery(order.orderId);
      }
      stopOrderAlertSound();
      stopBackgroundOrderRing();
      unlockAudioContext();
      playSuccessChime();
      speakDispatchOtpVerified();
      toast.success(t("Dispatch confirmed! Order is now Out for Delivery."));
      const startedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setIsWaitingPartnerHandoverConfirm(false);
      setCurrentLeg("store_to_customer");
      setStage("in_trip", "store_to_customer");
      setDedicatedOtpMode("delivery");
      setShowDedicatedOtpScreen(false);
      setIsInAppNavActive(true);
      setStartTime(startedAt);
      setHandoverVerifyOtpDigits(["", "", "", ""]);

      try {
        const syncedOrder: any = {
          ...order,
          status: "out_for_delivery",
          canonicalStatus: "out_for_delivery",
          stage: "in_trip",
          currentLeg: "store_to_customer",
          dispatchOtpVerified: true,
          dedicatedOtpMode: "delivery",
          showDedicatedOtpScreen: false,
          isWaitingPartnerHandoverConfirm: false,
          isOwnFleetTask: true,
          startTime: startedAt,
        };
        localStorage.setItem("qp_active_rider_order", JSON.stringify(syncedOrder));
        localStorage.setItem("qp_active_delivery_order", JSON.stringify(syncedOrder));
        window.dispatchEvent(new CustomEvent("qp:active_order_sync", { detail: syncedOrder }));
      } catch { }

      setTimeout(() => {
        launchTurnByTurnOlaMaps(customerCoords, captainCoords, order.customerName);
      }, 600);
    } catch (err: any) {
      toast.error(err?.message || t("Could not start delivery right now. Please try again."));
    } finally {
      setIsVerifyingHandover(false);
    }
  };

  // Live Device GPS Coordinates for Captain (Hydrated strictly from real GPS / cached GPS, zero customer/store fallback)
  const [captainCoords, setCaptainCoords] = useState<{ lat: number; lng: number }>(() => {
    const snap = riderLocationEngine.getCurrentLocation();
    if (snap && (Math.abs(snap.lat) > 0.001 || Math.abs(snap.lng) > 0.001)) {
      return { lat: snap.lat, lng: snap.lng };
    }
    if (typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem("qp_rider_last_gps");
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed?.lat && parsed?.lng && (Math.abs(parsed.lat) > 0.001 || Math.abs(parsed.lng) > 0.001)) {
            return parsed;
          }
        }
      } catch { }
    }
    return { lat: 0, lng: 0 };
  });

  // Track Captain's real-time device GPS coordinates via Singleton Engine
  useEffect(() => {
    riderLocationEngine.setActiveOrder(order.orderId, order.orderCode);

    const unsubscribe = riderLocationEngine.subscribe((loc) => {
      if (loc.lat && loc.lng) {
        setCaptainCoords({ lat: loc.lat, lng: loc.lng });
        try {
          localStorage.setItem("qp_rider_last_gps", JSON.stringify({ lat: loc.lat, lng: loc.lng }));
        } catch { }
      }
    });

    return () => {
      unsubscribe();
      riderLocationEngine.setActiveOrder(null);
    };
  }, [order.orderId, order.orderCode]);

  const validGeo = (c?: { lat?: number; lng?: number } | null): { lat: number; lng: number } | undefined => {
    if (!c || typeof c.lat !== "number" || typeof c.lng !== "number") return undefined;
    if (Math.abs(c.lat) < 0.001 && Math.abs(c.lng) < 0.001) return undefined;
    return { lat: c.lat, lng: c.lng };
  };
  const customerCoords =
    liveCustomerCoords ||
    validGeo(order.customerCoords) ||
    validGeo((order as any).deliveryLocation) ||
    (order.rideType === "delivery" || order.rideType === "handover_delivery"
      ? validGeo(order.dropCoords)
      : validGeo(order.pickupCoords)) ||
    { lat: 0, lng: 0 };
  const storeCoords =
    livePartnerCoords ||
    validGeo(order.partnerCoords) ||
    validGeo((order as any).partnerLocation) ||
    (order.rideType === "delivery" || order.rideType === "handover_delivery"
      ? validGeo(order.pickupCoords)
      : validGeo(order.dropCoords)) ||
    { lat: 0, lng: 0 };

  const activeDestCoords =
    currentLeg === "pickup_to_store"
      ? stage === "in_trip" || stage === "arrived_store"
        ? storeCoords
        : customerCoords
      : stage === "ready_pickup_store" || (stage === "arrived_pickup" && isStorePickupForDelivery)
        ? storeCoords
        : customerCoords;

  const activeDestTitle =
    currentLeg === "pickup_to_store"
      ? stage === "in_trip" || stage === "arrived_store"
        ? (partnerStoreName || t("Partner Store"))
        : (order.customerName || t("Customer Pickup"))
      : stage === "ready_pickup_store" || (stage === "arrived_pickup" && isStorePickupForDelivery)
        ? (partnerStoreName || t("Partner Store"))
        : (order.customerName || t("Customer Delivery"));

  const activeDestAddress =
    currentLeg === "pickup_to_store"
      ? stage === "in_trip" || stage === "arrived_store"
        ? (partnerStoreAddress || t("Partner Store"))
        : (customerAddress || t("Customer Pickup Address"))
      : stage === "ready_pickup_store" || (stage === "arrived_pickup" && isStorePickupForDelivery)
        ? (partnerStoreAddress || t("Partner Store"))
        : (customerAddress || t("Customer Delivery Address"));

  const activeDestPhone =
    currentLeg === "pickup_to_store"
      ? stage === "in_trip" || stage === "arrived_store"
        ? (order.partnerPhone || order.customerPhone)
        : order.customerPhone
      : stage === "ready_pickup_store" || (stage === "arrived_pickup" && isStorePickupForDelivery)
        ? (order.partnerPhone || order.customerPhone)
        : (order.customerPhone || order.partnerPhone);

  const distanceRemainingKm =
    distanceMeters > 0
      ? distanceMeters / 1000
      : currentLeg === "store_to_customer"
        ? (order.dropDistanceKm ?? 2.2)
        : (order.pickupDistanceKm ?? 0.8);

  const pickupCoords = customerCoords;
  const dropCoords = storeCoords;

  // Free waiting timer when arrived at pickup
  useEffect(() => {
    if (stage !== "arrived_pickup" || !isWaitingTimerActive) return;
    const interval = setInterval(() => {
      setWaitingSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [stage, isWaitingTimerActive]);

  // Format MM:SS
  const formatTimer = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  };

  useEffect(() => {
    return subscribeOlaMapsError((reason) => setHudMapError(reason));
  }, []);

  // Initialize Ola Maps HUD Surface
  useEffect(() => {
    if (isMapDismissed || stage === "store_processing" || stage === "completed") return;
    let isMounted = true;
    if (typeof window === "undefined" || !mapContainerRef.current) return;

    const startCenter =
      validGeo(captainCoords) || validGeo(customerCoords) || validGeo(storeCoords) || { lat: 27.813, lng: 78.647 };

    void createQuickPressOlaMap(mapContainerRef.current, {
      center: { lat: startCenter.lat, lng: startCenter.lng },
      zoom: 17,
      tilt: navCameraModeRef.current === "overview" ? 0 : 44,
      heading: navCameraModeRef.current === "overview" ? 0 : captainBearingRef.current,
      layer: navMapStyle,
      onUserDrag: () => setNavCameraMode("overview"),
    })
      .then((ctrl) => {
        if (!isMounted) {
          ctrl.destroy();
          return;
        }
        mapCtrlRef.current = ctrl;
        setHudMapReady(true);
      })
      .catch((err: unknown) => {
        if (isMounted) {
          setHudMapError(err instanceof Error ? err.message : "Ola Maps unavailable.");
        }
      });

    return () => {
      isMounted = false;
      if (hudAnimFrameRef.current) {
        cancelAnimationFrame(hudAnimFrameRef.current);
        hudAnimFrameRef.current = null;
      }
      captainMarkerRef.current?.remove();
      captainMarkerRef.current = null;
      hudAnimatedPosRef.current = null;
      customerMarkerRef.current?.remove();
      customerMarkerRef.current = null;
      storeMarkerRef.current?.remove();
      storeMarkerRef.current = null;
      mapCtrlRef.current?.destroy();
      mapCtrlRef.current = null;
      setHudMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMapDismissed]);

  // Sync Roadmap <-> Satellite view cleanly
  useEffect(() => {
    mapCtrlRef.current?.setLayer(navMapStyle);
  }, [navMapStyle]);

  // Update Ola Maps Layers (Real 3-Party Pins + Dual-Layer Blinkit Route + Camera Fit)
  const updateMapLayers = async (
    currentStage: TripStage,
    leg: "pickup_to_store" | "store_to_customer"
  ) => {
    const ctrl = mapCtrlRef.current;
    if (!ctrl) return;
    const { map, maplibregl } = ctrl;

    try {
      const dest =
        leg === "pickup_to_store"
          ? currentStage === "in_trip" || currentStage === "arrived_store"
            ? storeCoords
            : customerCoords
          : currentStage === "ready_pickup_store" || (currentStage === "arrived_pickup" && isStorePickupForDelivery)
            ? storeCoords
            : customerCoords;

      const isStoreDrop = leg === "pickup_to_store" && currentStage === "in_trip";
      const realCaptain = validGeo(captainCoords);
      const startPoint = realCaptain || dest;

      // 1. Directional Captain Blinkit Scooter Puck
      if (!captainMarkerRef.current) {
        captainMarkerRef.current = createOlaHtmlMarker({
          map,
          maplibregl,
          position: startPoint,
          element: createCaptainPuckElement("nav", "scooter"),
          anchor: "center",
          rotation: captainBearingRef.current,
          zIndex: 120,
        });
      } else {
        captainMarkerRef.current.setPosition(startPoint, captainBearingRef.current);
      }

      // 2. Customer Real Pin
      if (validGeo(customerCoords)) {
        if (!customerMarkerRef.current) {
          customerMarkerRef.current = createOlaHtmlMarker({
            map,
            maplibregl,
            position: customerCoords,
            element: createDestinationPinElement("customer"),
            anchor: "bottom",
            zIndex: 95,
          });
        } else {
          customerMarkerRef.current.setPosition(customerCoords);
        }
        const el = customerMarkerRef.current.getElement();
        el.style.opacity = isStoreDrop && navCameraModeRef.current !== "overview" ? "0.65" : "1";
      } else if (customerMarkerRef.current) {
        customerMarkerRef.current.remove();
        customerMarkerRef.current = null;
      }

      // 3. Partner Store Real Pin
      if (validGeo(storeCoords)) {
        if (!storeMarkerRef.current) {
          storeMarkerRef.current = createOlaHtmlMarker({
            map,
            maplibregl,
            position: storeCoords,
            element: createDestinationPinElement("store"),
            anchor: "bottom",
            zIndex: 90,
          });
        } else {
          storeMarkerRef.current.setPosition(storeCoords);
        }
        const el = storeMarkerRef.current.getElement();
        el.style.opacity =
          isStoreDrop || navCameraModeRef.current === "overview" || currentStage === "ready_pickup_store"
            ? "1"
            : "0.7";
      } else if (storeMarkerRef.current) {
        storeMarkerRef.current.remove();
        storeMarkerRef.current = null;
      }

      if (validGeo(dest)) {
        const directDistM = validGeo(captainCoords)
          ? getDistanceKm(captainCoords.lat, captainCoords.lng, dest.lat, dest.lng) * 1000
          : 9999;
        setDistanceMeters(Math.round(directDistM));
      }

      // 4. Real Ola Routes 2-Wheeler Street Polyline & Turn Telemetry
      if (validGeo(dest) && (Math.abs(startPoint.lat - dest.lat) > 0.0001 || Math.abs(startPoint.lng - dest.lng) > 0.0001)) {
        const routeData = await fetchStreetRoute(startPoint, dest, activeDestTitle);
        const points: [number, number][] = routeData.coordinates;
        activeRouteCoordsRef.current = points;
        hudNavStepsRef.current = routeData.steps || [];
        hudNavTrackerRef.current = createNavigationTrackerState();
        setRouteDistKm(Number(routeData.totalDistanceKm.toFixed(1)));
        setRouteEtaMins(routeData.totalDurationMins);
        setTrafficDelayMins(routeData.trafficDelayMinutes || 0);
        if (routeData.totalDistanceMeters > 0) setDistanceMeters(routeData.totalDistanceMeters);

        const initialProgress = voiceNavEngine.evaluateRouteProgress(
          startPoint,
          dest,
          activeDestTitle,
          points,
          hudNavStepsRef.current,
          hudNavTrackerRef.current,
          24,
          { speak: false }
        );
        hudLastTurnHighlightRef.current = initialProgress.turnHighlight;

        if (routeData.steps && routeData.steps.length > 0) {
          setRoadSteps(initialProgress.upcomingSteps.length > 0 ? initialProgress.upcomingSteps : routeData.steps);
          setNextTurnManeuver(initialProgress.currentManeuver);
          setNextTurnDistanceM(initialProgress.turnDistanceMeters);
          setNextStepText(initialProgress.nextTurnText || "");
          setNextTurnInstruction(initialProgress.instruction);
        }

        const showDashedPreview =
          navCameraModeRef.current === "overview" &&
          leg === "pickup_to_store" &&
          currentStage === "en_route_pickup" &&
          validGeo(customerCoords) &&
          validGeo(storeCoords);

        if (points.length >= 2) {
          ctrl.setRoutes({
            coords: initialProgress.remainingCoords.length >= 2 ? initialProgress.remainingCoords : points,
            completedCoords: initialProgress.completedCoords,
            lineColor: isStoreDrop ? "#2563EB" : "#05AC5F",
            casingColor: "#FFFFFF",
            turnHighlight: initialProgress.turnHighlight,
            showDirectionArrows: true,
            secondaryDashedCoords: showDashedPreview
              ? [
                  [customerCoords.lat, customerCoords.lng],
                  [storeCoords.lat, storeCoords.lng],
                ]
              : undefined,
          });
        } else {
          ctrl.clearRoutes();
        }

        if (navCameraModeRef.current === "overview") {
          const overviewPts: { lat: number; lng: number }[] = points.map(([lat, lng]) => ({ lat, lng }));
          if (validGeo(storeCoords)) overviewPts.push(storeCoords);
          if (validGeo(customerCoords)) overviewPts.push(customerCoords);
          if (realCaptain) overviewPts.push(realCaptain);
          ctrl.fitLatLngBounds(overviewPts, 68);
        } else if (realCaptain) {
          const nearM = getDistanceKm(realCaptain.lat, realCaptain.lng, dest.lat, dest.lng) * 1000;
          const zoomVal = nearM <= 150 ? 18 : 17.2;
          ctrl.moveCamera({
            center: realCaptain,
            zoom: zoomVal,
            tilt: 44,
            heading: captainBearingRef.current,
          });
        } else if (points.length >= 2) {
          ctrl.fitLatLngBounds(
            points.map(([lat, lng]) => ({ lat, lng })),
            64
          );
        }
      }
    } catch (e) {
      console.warn("Error updating Ola Maps layers:", e);
    }
  };

  // Real-Time Captain Heading, Smooth Camera Follow, and Automatic >45m Off-Route Rerouting
  useEffect(() => {
    const validCap = validGeo(captainCoords);
    if (!validCap) return;

    if (prevCaptainPosRef.current) {
      captainBearingRef.current = smoothNavHeading(
        prevCaptainPosRef.current,
        validCap,
        captainBearingRef.current
      );
      prevCaptainPosRef.current = validCap;
    } else {
      prevCaptainPosRef.current = validCap;
    }

    const directDistM = validGeo(activeDestCoords)
      ? getDistanceKm(validCap.lat, validCap.lng, activeDestCoords.lat, activeDestCoords.lng) * 1000
      : null;

    let markerPos = validCap;
    const isNavLeg = stage === "en_route_pickup" || stage === "in_trip";
    if (isNavLeg && validGeo(activeDestCoords) && activeRouteCoordsRef.current.length >= 2) {
      const progress = voiceNavEngine.evaluateRouteProgress(
        validCap,
        activeDestCoords,
        activeDestTitle,
        activeRouteCoordsRef.current,
        hudNavStepsRef.current,
        hudNavTrackerRef.current,
        24,
        { speak: !showVoiceNavModal && !isMapDismissedRef.current }
      );
      if (progress.offRouteMeters <= 35) {
        markerPos = progress.snappedPos;
      }
      hudLastTurnHighlightRef.current = progress.turnHighlight;
      setDistanceMeters((prev) => (prev === progress.distanceMeters ? prev : progress.distanceMeters));
      const nextDistKmVal = Number(progress.distanceKm.toFixed(1));
      setRouteDistKm((prev) => (prev === nextDistKmVal ? prev : nextDistKmVal));
      setRouteEtaMins((prev) => (prev === progress.etaMinutes ? prev : progress.etaMinutes));
      setNextTurnManeuver((prev) => (prev === progress.currentManeuver ? prev : progress.currentManeuver));
      setNextTurnDistanceM((prev) => (Math.abs(prev - progress.turnDistanceMeters) < 5 ? prev : progress.turnDistanceMeters));
      setNextTurnInstruction((prev) => (prev === progress.instruction ? prev : progress.instruction));
      const nextSubText = progress.nextTurnText || "";
      setNextStepText((prev) => (prev === nextSubText ? prev : nextSubText));
      if (progress.upcomingSteps.length > 0) {
        setRoadSteps((prev) =>
          prev.length === progress.upcomingSteps.length && prev[0]?.id === progress.upcomingSteps[0]?.id
            ? prev
            : progress.upcomingSteps
        );
      }

      const nowRouteTs = Date.now();
      if (
        mapCtrlRef.current &&
        navCameraMode !== "overview" &&
        nowRouteTs - lastGpsRoutePaintAtRef.current >= 1200
      ) {
        lastGpsRoutePaintAtRef.current = nowRouteTs;
        const isStoreDrop = currentLeg === "pickup_to_store" && stage === "in_trip";
        mapCtrlRef.current.setRoutes({
          coords:
            progress.remainingCoords.length >= 2
              ? progress.remainingCoords
              : activeRouteCoordsRef.current,
          completedCoords: progress.completedCoords,
          lineColor: isStoreDrop ? "#2563EB" : "#05AC5F",
          casingColor: "#FFFFFF",
          turnHighlight: progress.turnHighlight,
          showDirectionArrows: true,
        });
      }
    } else if (directDistM !== null && Number.isFinite(directDistM)) {
      const roundedDistM = Math.round(directDistM);
      const roundedDistKm = Number((directDistM / 1000).toFixed(1));
      setDistanceMeters((prev) => (prev === roundedDistM ? prev : roundedDistM));
      setRouteDistKm((prev) => (prev === roundedDistKm ? prev : roundedDistKm));
    }

    if (captainMarkerRef.current) {
      if (!hudAnimatedPosRef.current) {
        hudAnimatedPosRef.current = { ...markerPos };
        hudAnimatedHeadingRef.current = captainBearingRef.current;
        captainMarkerRef.current.setPosition(markerPos, captainBearingRef.current);
      } else {
        if (hudAnimFrameRef.current) cancelAnimationFrame(hudAnimFrameRef.current);
        const startPos = { ...hudAnimatedPosRef.current };
        const startHeading = hudAnimatedHeadingRef.current;
        const targetHeading = captainBearingRef.current;
        const walk = buildInterpolationWalk(startPos, markerPos, activeRouteCoordsRef.current);
        const zoomVal = directDistM !== null && directDistM <= 150 ? 18 : 17.2;
        const startTime = performance.now();
        const durationMs = 850;

        const stepHudFrame = (now: number) => {
          const progress = Math.min(1, (now - startTime) / durationMs);
          const ease = -(Math.cos(Math.PI * progress) - 1) / 2;
          const sampled = sampleInterpolationWalk(walk, ease);
          const goalBrg =
            walk.points.length > 2 && typeof sampled.tangentBearing === "number"
              ? lerpAngle(targetHeading, sampled.tangentBearing, 0.5)
              : targetHeading;
          const heading = lerpAngle(startHeading, goalBrg, ease);
          const pos = { lat: sampled.lat, lng: sampled.lng };

          hudAnimatedPosRef.current = pos;
          hudAnimatedHeadingRef.current = heading;
          captainMarkerRef.current?.setPosition(pos, heading);

          if (navCameraModeRef.current === "follow" && mapCtrlRef.current) {
            mapCtrlRef.current.jumpCamera({
              center: pos,
              zoom: zoomVal,
              tilt: 44,
              heading,
              padding: { top: 70, bottom: 110, left: 0, right: 0 },
            });
          }

          if (progress < 1) {
            hudAnimFrameRef.current = requestAnimationFrame(stepHudFrame);
          } else {
            hudAnimFrameRef.current = null;
          }
        };
        hudAnimFrameRef.current = requestAnimationFrame(stepHudFrame);
      }
    }

    // Automatic Off-Route Detection (>45m off route polyline -> auto reroute throttled to 6s)
    if (
      (stage === "en_route_pickup" || stage === "in_trip") &&
      activeRouteCoordsRef.current.length >= 2 &&
      Date.now() - lastRerouteAtRef.current > 6000
    ) {
      const devMeters = distancePointToPolylineMeters(validCap, activeRouteCoordsRef.current);
      if (devMeters > 45) {
        lastRerouteAtRef.current = Date.now();
        void updateMapLayers(stage, currentLeg);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [captainCoords.lat, captainCoords.lng, navCameraMode, stage, currentLeg]);

  // Trigger layer & route update on map ready, stage, leg, camera mode, or live coordinate changes
  useEffect(() => {
    if (!hudMapReady) return;
    void updateMapLayers(stage, currentLeg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hudMapReady,
    stage,
    currentLeg,
    navCameraMode,
    liveCustomerCoords?.lat,
    liveCustomerCoords?.lng,
    livePartnerCoords?.lat,
    livePartnerCoords?.lng,
  ]);

  // Recenter GPS on Captain Location & Resume Follow-Me Lock
  const handleRecenter = () => {
    triggerHaptic(40);
    setNavCameraMode("follow");
    const target = hudAnimatedPosRef.current || validGeo(captainCoords) || validGeo(activeDestCoords);
    if (!target || !mapCtrlRef.current) return;
    mapCtrlRef.current.moveCamera({
      center: target,
      zoom: 17.2,
      tilt: 44,
      heading: captainBearingRef.current,
      durationMs: 480,
      padding: { top: 70, bottom: 110, left: 0, right: 0 },
    });
  };

  // Launch Rapido-Style In-App Turn-by-Turn Voice Navigation (100% In-App, respects Close Map preference)
  const launchTurnByTurnOlaMaps = (
    dest: { lat: number; lng: number },
    origin?: { lat: number; lng: number },
    destName?: string
  ) => {
    triggerHaptic(40);
    if (isMapDismissedRef.current) return;
    // Rapido-style In-App Turn-by-Turn Navigation directly inside QuickPress
    handleStartInAppNavigation();
  };

  // Optional External Device Geo App launcher (neutral geo: URI scheme, zero Google links)
  const launchExternalGeoApp = (
    dest: { lat: number; lng: number },
    _origin?: { lat: number; lng: number },
    destName?: string
  ) => {
    triggerHaptic(40);
    const destCoords = `${dest.lat},${dest.lng}`;
    const label = encodeURIComponent(destName || destCoords);
    const geoUrl = `geo:${destCoords}?q=${destCoords}(${label})`;
    const isAndroid = typeof navigator !== "undefined" && /android/i.test(navigator.userAgent || "");

    if (isAndroid) {
      try {
        const link = document.createElement("a");
        link.href = geoUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
          if (document.body.contains(link)) {
            document.body.removeChild(link);
          }
        }, 500);
      } catch {
        window.open(geoUrl, "_blank", "noopener,noreferrer");
      }
    } else {
      window.open(geoUrl, "_blank", "noopener,noreferrer");
    }
  };

  // Open Direct in External Geo App (Convenience Shortcut)
  const handleOpenExternalGeoApp = () => {
    const dest =
      currentLeg === "pickup_to_store"
        ? stage === "in_trip"
          ? storeCoords
          : customerCoords
        : customerCoords;
    stopOrderAlertSound();
    launchExternalGeoApp(dest, captainCoords, activeDestTitle);
  };

  const handleNavigationArrived = useCallback(() => {
    setShowVoiceNavModal(false);
    if (isDeliveryRide) {
      if (stage === "en_route_pickup") {
        // Ride-2 Delivery Captain arriving at Store -> enter 4-digit Dispatch Code shared by Partner
        setStage("ready_pickup_store");
        toast.info(t("Arrived at Store! Enter the 4-Digit Dispatch Code from Partner."));
      } else if (stage === "ready_pickup_store") {
        toast.info(t("Enter the 4-Digit Dispatch Code shared by Partner Store to begin Customer Delivery."));
      } else {
        handleReachedAtCustomer();
      }
    } else {
      if (stage === "en_route_pickup") {
        handleMarkArrived();
      } else if (stage === "in_trip") {
        handleCompleteTrip();
      }
    }
  }, [isDeliveryRide, stage, order.orderId]);

  const handleNavigationArrivedRef = useRef(handleNavigationArrived);
  handleNavigationArrivedRef.current = handleNavigationArrived;

  useEffect(() => {
    const onNativeArrived = () => {
      handleNavigationArrivedRef.current();
    };
    window.addEventListener("qp:native-nav-arrived", onNativeArrived);
    return () => window.removeEventListener("qp:native-nav-arrived", onNativeArrived);
  }, []);

  // Launch Native 60FPS Ola Maps (MapLibre) Android Activity on APK, or Ola Maps Web Modal on Browser
  const handleStartInAppNavigation = () => {
    stopOrderAlertSound();
    unlockAudioContext();
    triggerHaptic();

    const bridge = (window as any).QuickPressNativeBridge || (window as any).QuickPressRiderBridge;
    const phaseLabel =
      currentLeg === "pickup_to_store"
        ? stage === "in_trip"
          ? "To Partner Store"
          : "To Customer Pickup"
        : stage === "ready_pickup_store" || (stage === "arrived_pickup" && isStorePickupForDelivery)
          ? "To Partner Store"
          : "To Customer Delivery";

    if (bridge?.openNativeBlinkitNavigation && validGeo(activeDestCoords)) {
      const origin = validGeo(captainCoords) || activeDestCoords;
      bridge.openNativeBlinkitNavigation(
        origin.lat,
        origin.lng,
        activeDestCoords.lat,
        activeDestCoords.lng,
        activeDestTitle,
        activeDestAddress,
        activeDestPhone || "",
        order.orderCode || order.orderId || "",
        phaseLabel
      );
      return;
    }

    setIsInAppNavActive(true);
    setShowVoiceNavModal(true);
    toast.info(t("In-App GPS Navigation active to {dest}", { dest: activeDestTitle }));
  };

  // Video Frame 00:29 Proximity Arrival Check
  const handleArrivalCheck = () => {
    if (distanceMeters > 50) {
      setShowProximityWarningModal(true);
    } else {
      if (isDeliveryRide) {
        if (stage === "en_route_pickup") {
          setStage("ready_pickup_store");
          toast.info(t("Arrived at Store! Enter Partner's Dispatch Code."));
        } else if (stage === "ready_pickup_store") {
          toast.info(t("Ask Store Partner for the 4-digit Dispatch Code and enter it below."));
        } else {
          handleReachedAtCustomer();
        }
      } else {
        handleMarkArrived();
      }
    }
  };

  // Dedicated OTP Verification Handler
  const handleVerifyDedicatedOtp = async (code: string) => {
    setIsOtpUpdatingStatus(true);
    triggerHaptic(40);
    try {
      if (dedicatedOtpMode === "pickup") {
        await handleStartTrip(code);
        setShowDedicatedOtpScreen(false);
        setShowPerfectPickupBanner(true);
      } else if (dedicatedOtpMode === "store_dispatch") {
        setShowDedicatedOtpScreen(false);
        setCurrentLeg("store_to_customer");
        setStage("in_trip", "store_to_customer");
        toast.success(t("Custody verified! Navigating to customer drop."));
        setShowPerfectPickupBanner(true);
      } else {
        // Delivery leg handles Prepaid -> Direct Order Success vs Unpaid -> Payment Page
        await handleCompleteTrip(code);
      }
    } catch (e: any) {
      toast.error(e?.message || t("Invalid OTP. Please check and try again."));
    } finally {
      setIsOtpUpdatingStatus(false);
    }
  };

  // Action Handlers
  const handleMarkArrived = async () => {
    // Enforce live backend geofence verification before advancing pickup arrival
    if (order.orderId && !order.orderId.startsWith("TEST-")) {
      try {
        await confirmArrivalAtPickup(order.orderId);
      } catch (err: any) {
        if (err?.status === 400 || err?.status === 403 || /geofence|gps|location|mock/i.test(String(err?.message || ""))) {
          toast.error(err?.message || t("Reach customer location with GPS enabled before marking arrived."));
          return;
        }
      }
    }

    stopOrderAlertSound();
    unlockAudioContext();
    triggerHaptic();
    playArrivalChime();
    speakPickupOtpPrompt();
    setStage("arrived_pickup");
    setWaitingSeconds(180);
    setIsWaitingTimerActive(true);
    const nowTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setArrivedTime(nowTime);
    toast.success(t("You have arrived at Pickup location! Customer notified."));

    // Direct transition to Full-Screen 4-Digit OTP Screen
    setDedicatedOtpMode("pickup");
    setDedicatedOtpDigits(["", "", "", ""]);
    setShowDedicatedOtpScreen(true);

    try {
      const cur = localStorage.getItem("qp_active_rider_order");
      const parsed = cur ? JSON.parse(cur) : { ...order };
      parsed.stage = "arrived_pickup";
      parsed.status = "arrived_pickup";
      parsed.showDedicatedOtpScreen = true;
      parsed.dedicatedOtpMode = "pickup";
      parsed.arrivedTime = nowTime;
      parsed.arrivedAtPickupAt = new Date().toISOString();
      localStorage.setItem("qp_active_rider_order", JSON.stringify(parsed));
      localStorage.setItem("qp_active_delivery_order", JSON.stringify(parsed));
    } catch { }
  };

  const handleStartTrip = async (directOtp?: string) => {
    if (isActionLockedRef.current) return;
    const enteredOtp = (directOtp || otpDigits.join("")).trim();
    const otpToVerify = enteredOtp || order.startOtp;

    if (!otpToVerify || otpToVerify.length < 4) {
      toast.error(t("Please enter the 4-digit pickup code told by customer"));
      return;
    }

    isActionLockedRef.current = true;
    try {
      // Call Real Backend verification first (skip for simulated test orders)
      if (order.orderId && !order.orderId.startsWith("TEST-")) {
        try {
          await confirmPickup(order.orderId, otpToVerify, {
            bagTag: bagTagCode.trim(),
            verifiedPieces: doorstepPieces,
            notes: doorstepNotes.trim(),
            ...(bagPhotoUrl ? { bagPhotoUrl } : {}),
          });
          order.bagTag = bagTagCode;
          order.doorstepPiecesVerified = true;
          try {
            const cur = localStorage.getItem("qp_active_rider_order");
            if (cur) {
              const parsed = JSON.parse(cur);
              parsed.bagTag = bagTagCode;
              parsed.doorstepPiecesVerified = true;
              localStorage.setItem("qp_active_rider_order", JSON.stringify(parsed));
            }
          } catch { }
        } catch (err: any) {
          const msg = (err?.message || "").toLowerCase();
          if (msg.includes("already") || msg.includes("picked") || msg.includes("completed")) {
            console.log("Order already picked up, proceeding to in_trip");
          } else {
            try {
              await startDelivery(order.orderId, otpToVerify);
            } catch {
              const displayMsg = err?.message || t("Invalid Pickup OTP. Please ask customer for correct 4-digit code.");
              toast.error(displayMsg);
              return;
            }
          }
        }
      }

      unlockAudioContext();
      triggerHaptic();
      playSuccessChime();
      speakText("पिकअप पूरा हुआ। स्टोर के लिए इन-ऐप नेविगेशन शुरू हो रहा है।");
      setStage("in_trip");
      setCurrentLeg("pickup_to_store");
      setShowDedicatedOtpScreen(false);
      setIsWaitingTimerActive(false);
      setIsInAppNavActive(true);
      const sTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setStartTime(sTime);
      toast.success(t("Pickup Done! In-App Navigation active to Partner Store..."));

      try {
        const cur = localStorage.getItem("qp_active_rider_order");
        const parsed = cur ? JSON.parse(cur) : { ...order };
        parsed.stage = "in_trip";
        parsed.currentLeg = "pickup_to_store";
        parsed.status = "picked_up";
        parsed.showDedicatedOtpScreen = false;
        parsed.startTime = sTime;
        parsed.pickupCompletedAt = new Date().toISOString();
        localStorage.setItem("qp_active_rider_order", JSON.stringify(parsed));
        localStorage.setItem("qp_active_delivery_order", JSON.stringify(parsed));
      } catch { }

      // Real Ola Maps Turn-by-Turn Navigation Intent (keeping overlay HUD screen active)
      setTimeout(() => {
        launchTurnByTurnOlaMaps(storeCoords, captainCoords, partnerStoreName);
      }, 600);
    } finally {
      isActionLockedRef.current = false;
    }
  };

  const handleStoreIntakeVerified = (
    skipDropApi = false,
    serverTiming?: {
      processingStartedAt?: string | undefined;
      estimatedReadyAt?: string | undefined;
      processingEstimateMinutes?: number | undefined;
    }
  ) => {
    unlockAudioContext();
    triggerHaptic();
    setIsInAppNavActive(false);

    const nowIso = new Date().toISOString();
    const estMins = Number(serverTiming?.processingEstimateMinutes || order.processingEstimateMinutes || 120);
    const procStartedIso = serverTiming?.processingStartedAt || order.processingStartedAt || nowIso;
    const estReadyIso =
      serverTiming?.estimatedReadyAt ||
      order.estimatedReadyAt ||
      new Date(Date.now() + estMins * 60 * 1000).toISOString();

    // Save into Orders Waiting Tab with Live Turnaround Timer (ONLY after Partner accepts handover)
    try {
      const rawWait = localStorage.getItem("qp_waiting_orders");
      const list = rawWait ? JSON.parse(rawWait) : [];
      const waitingList = Array.isArray(list) ? list : [];
      const waitingEntry = {
        orderId: order.orderId,
        orderCode: order.orderCode || (order.orderId ? order.orderId.slice(-6).toUpperCase() : "ORDER"),
        partnerName: partnerStoreName,
        partnerAddress: partnerStoreAddress,
        customerName: order.customerName,
        dropAddress: order.dropAddress || order.pickupAddress,
        status: "processing",
        pickupPayout: order.pickupLegPayout || safeFare / 2 || 35,
        garmentsCount: doorstepPieces,
        processingStartedAt: procStartedIso,
        estimatedReadyAt: estReadyIso,
        processingEstimateMinutes: estMins,
        rawOrder: { ...order, partnerHandoverConfirmed: true },
      };
      const filtered = waitingList.filter((w: any) => String(w.orderId) !== String(order.orderId));
      localStorage.setItem("qp_waiting_orders", JSON.stringify([waitingEntry, ...filtered]));
      upsertWaitingOrderFromPayload(
        {
          orderId: order.orderId,
          orderCode: order.orderCode,
          partnerName: partnerStoreName,
          partnerAddress: partnerStoreAddress,
          customerName: order.customerName,
          dropAddress: order.dropAddress || order.pickupAddress,
          status: "processing_started",
          canonicalStatus: "processing_started",
          pickupLegPayout: order.pickupLegPayout || safeFare / 2 || 35,
          garmentsCount: doorstepPieces,
          processingStartedAt: procStartedIso,
          estimatedReadyAt: estReadyIso,
          expectedReadyAt: estReadyIso,
          processingEstimateMinutes: estMins,
          partnerHandoverConfirmed: true,
        },
        order,
        true
      );
      localStorage.removeItem("qp_active_rider_order");
      localStorage.removeItem("qp_active_delivery_order");
      window.dispatchEvent(new CustomEvent("qp:waiting_orders_updated"));
      window.dispatchEvent(new CustomEvent("qp:active_order_updated", { detail: null }));
      window.dispatchEvent(new CustomEvent("qp:open_waiting_tab"));
    } catch { }

    toast.success(
      t("Partner Confirmed Handover! Order moved to Waiting tab with live timer.")
    );

    if (!skipDropApi && order.orderId && !order.orderId.startsWith("TEST-")) {
      confirmDropAtPartner(order.orderId, false).catch((e) => {
        console.warn("confirmDropAtPartner error:", e);
      });
    }

    onBackToTrips?.();
    navigate({ to: "/orders", search: { tab: "waiting" } as any });
  };

  const handleStoreIntakeVerifiedRef = useRef(handleStoreIntakeVerified);
  handleStoreIntakeVerifiedRef.current = handleStoreIntakeVerified;

  const handleMarkArrivedAtStore = async () => {
    if (order.orderId && !order.orderId.startsWith("TEST-")) {
      try {
        await confirmArrivalAtStore(order.orderId);
      } catch (err: any) {
        if (err?.status === 400 || err?.status === 403 || /geofence|gps|location|mock/i.test(String(err?.message || ""))) {
          toast.error(err?.message || t("Reach partner store geofence with GPS enabled."));
          return;
        }
      }
    }
    setStage("arrived_store");
    void handleCompleteTrip();
  };

  const isOrderPaymentSettled = () =>
    Boolean(
      (order as any).isPaid ||
      String((order as any).paymentStatus || "").toLowerCase() === "paid" ||
      ["online", "upi", "razorpay", "razorpay_qr", "razorpay_upi", "wallet"].includes(
        String(order.paymentMode || "").toLowerCase()
      ) ||
      isPaymentConfirmed ||
      isCashCollected
    );

  const handleReachedAtCustomer = async () => {
    if (isCheckingArrival) return;
    setIsCheckingArrival(true);
    try {
      if (order.orderId && !order.orderId.startsWith("TEST-")) {
        try {
          await confirmArrivalAtCustomer(order.orderId);
          setHasArrivedAtCustomer(true);
          try {
            const raw = localStorage.getItem("qp_active_rider_order");
            if (raw) {
              const parsed = JSON.parse(raw);
              parsed.riderArrivedAtCustomer = true;
              localStorage.setItem("qp_active_rider_order", JSON.stringify(parsed));
              localStorage.setItem("qp_active_delivery_order", JSON.stringify(parsed));
            }
          } catch { }
        } catch (err: any) {
          if (err?.status === 400 || err?.status === 403 || /geofence|gps|location|mock/i.test(String(err?.message || ""))) {
            toast.error(err?.message || t("Reach customer doorstep with GPS enabled before delivery OTP."));
            return;
          }
        }
      }
      unlockAudioContext();
      triggerHaptic(30);
      playArrivalChime();

      // Payment-First Gate: Agar payment baki hai (COD/Unpaid) toh pehle Payment screen khole
      if (!isOrderPaymentSettled()) {
        setIsPaymentSuccessStep(false);
        setShowPaymentScreen(true);
        toast.info(t("Arrived! Collect pending payment before entering Delivery OTP."));
        return;
      }

      // Paid / Prepaid -> Seedha 4-Digit Delivery OTP verify karo
      speakCustomerDeliveryOtpPrompt();
      setDedicatedOtpMode("delivery");
      setDedicatedOtpDigits(["", "", "", ""]);
      setShowDedicatedOtpScreen(true);
    } finally {
      setIsCheckingArrival(false);
    }
  };

  const handleCompleteTrip = async (directOtp?: string) => {
    if (isActionLockedRef.current) return;
    isActionLockedRef.current = true;
    try {
      unlockAudioContext();
      triggerHaptic();
      playSuccessChime();

      if (currentLeg === "pickup_to_store" && (stage === "in_trip" || stage === "arrived_store")) {
        // --- LEG 1 DROPPED AT STORE: Call backend FIRST so Partner Handover tab receives order ---
        let dropResp: any = null;
        if (order.orderId && !order.orderId.startsWith("TEST-")) {
          try {
            dropResp = await confirmDropAtPartner(order.orderId, false);
          } catch (e: any) {
            console.warn("confirmDropAtPartner error:", e);
            toast.error(e?.message || t("Could not submit handover to store. Please try again."));
            return;
          }
        }

        const dropCanon = String(
          dropResp?.order?.canonicalStatus || dropResp?.order?.status || ""
        ).toLowerCase();
        const nowIso = new Date().toISOString();

        if (isOwnFleetContext || dropCanon === "processing" || dropCanon === "processing_started") {
          setShowDedicatedOtpScreen(false);
          setIsWaitingPartnerHandoverConfirm(false);
          setIsInAppNavActive(false);
          setStage("store_processing", "pickup_to_store");
          toast.success(
            t("Bag checked into {storeName}! Processing started.", {
              storeName: partnerStoreName,
            })
          );
          const updatedOwnOrder: ActiveOrderData = {
            ...order,
            status: "processing",
            canonicalStatus: "processing",
            stage: "store_processing",
            currentLeg: "pickup_to_store",
            showDedicatedOtpScreen: false,
            isWaitingPartnerHandoverConfirm: false,
            partnerHandoverConfirmed: true,
            isOwnFleetTask: true,
            droppedAtPartnerAt: nowIso,
            droppedAtStoreAt: nowIso,
            pickupAddress: partnerStoreAddress,
            pickupTitle: partnerStoreName,
            dropAddress: order.dropAddress || order.pickupAddress,
            dropTitle: order.customerName,
            pickupCoords: storeCoords,
            dropCoords: customerCoords,
            partnerCoords: storeCoords,
            customerCoords: customerCoords,
          } as any;
          try {
            localStorage.setItem("qp_active_rider_order", JSON.stringify(updatedOwnOrder));
            localStorage.setItem("qp_active_delivery_order", JSON.stringify(updatedOwnOrder));
            window.dispatchEvent(new CustomEvent("qp:active_order_sync", { detail: updatedOwnOrder }));
          } catch { }
          return;
        }

        // Now move to Store Arrival Waiting state & persist across Back / Resume
        setStage("arrived_store", "pickup_to_store");
        setShowDedicatedOtpScreen(false);
        setIsWaitingPartnerHandoverConfirm(true);
        setIsInAppNavActive(false);
        toast.success(
          t("Drop request sent to {storeName}! Waiting for Partner to accept handover.", {
            storeName: partnerStoreName,
          })
        );

        // Persist handover initiated state in localStorage & sync parent RiderOrdersScreen
        const updatedOrder: ActiveOrderData = {
          ...order,
          status: "at_partner",
          canonicalStatus: "at_store",
          stage: "arrived_store",
          currentLeg: "pickup_to_store",
          showDedicatedOtpScreen: false,
          isWaitingPartnerHandoverConfirm: true,
          riderHandoverInitiated: true,
          partnerHandoverConfirmed: false,
          droppedAtPartnerAt: nowIso,
          droppedAtStoreAt: nowIso,
          pickupAddress: partnerStoreAddress,
          pickupTitle: partnerStoreName,
          dropAddress: order.dropAddress || order.pickupAddress,
          dropTitle: order.customerName,
          pickupCoords: storeCoords,
          dropCoords: customerCoords,
          partnerCoords: storeCoords,
          customerCoords: customerCoords,
        } as any;
        try {
          localStorage.setItem("qp_active_rider_order", JSON.stringify(updatedOrder));
          localStorage.setItem("qp_active_delivery_order", JSON.stringify(updatedOrder));
          window.dispatchEvent(new CustomEvent("qp:active_order_sync", { detail: updatedOrder }));
        } catch { }
      } else {
        // --- LEG 2 COMPLETE: Payment-First Gate before Customer Delivery OTP ---
        const alreadyPaid = isOrderPaymentSettled();
        if (!alreadyPaid) {
          setShowDedicatedOtpScreen(false);
          setIsPaymentSuccessStep(false);
          setShowPaymentScreen(true);
          toast.info(t("Payment pending! Collect payment before verifying Delivery OTP."));
          return;
        }
        if (doorstepPieces <= 0) {
          toast.error(t("Garment count must be at least 1 piece before completing delivery"));
          return;
        }
        const enteredOtp = (directOtp || customerDeliveryOtpDigits.join("") || otpDigits.join("")).trim();
        if (!enteredOtp || enteredOtp.length < 4) {
          toast.error(t("Please enter the 4-digit delivery code from the customer"));
          return;
        }

        if (order.orderId && !order.orderId.startsWith("TEST-")) {
          try {
            await confirmDoorstepGarments(order.orderId, {
              verifiedPieces: doorstepPieces,
              notes: doorstepNotes,
            });
          } catch (e) {
            console.warn("confirmDoorstepGarments error:", e);
          }

          try {
            await confirmDelivery(order.orderId, enteredOtp, {
              garmentVerified: isGarmentVerified,
              verifiedPieces: doorstepPieces,
              notes: doorstepNotes,
              requirePaymentConfirmed: true,
              cashCollected: isCashCollected || paymentMethodUsed === "cash",
            });
          } catch (e: any) {
            const msg = (e?.message || "").toLowerCase();
            if (msg.includes("already") || msg.includes("delivered") || msg.includes("completed")) {
              console.log("Order already verified/delivered, completing trip HUD");
            } else {
              toast.error(e?.message || t("Invalid Delivery OTP. Please verify with customer."));
              return;
            }
          }
        }

        try {
          localStorage.removeItem("qp_active_rider_order");
          localStorage.removeItem("qp_active_delivery_order");
        } catch { }

        setShowDedicatedOtpScreen(false);
        setIsInAppNavActive(false);

        speakTripComplete(isOwnFleetContext ? 0 : safeFare);
        setStage("completed");
        setCompletedTime(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
        setShowOrderCompleteRatingScreen(true);
        toast.success(
          isOwnFleetContext
            ? t("Store Delivery Completed for {storeName}", { storeName: partnerStoreName })
            : t("Delivery Completed! Earned ₹{amount} — Credited to Wallet", {
                amount: safeFare.toFixed(2),
              })
        );
      }
    } finally {
      isActionLockedRef.current = false;
    }
  };

  const handleStartCustomerDelivery = async () => {
    unlockAudioContext();
    triggerHaptic(40);
    playSuccessChime();
    speakText("डिस्पैच वेरिफाई हुआ। कस्टमर डिलीवरी के लिए नेविगेशन शुरू हो रहा है।");
    setCurrentLeg("store_to_customer");
    setStage("in_trip");
    setIsInAppNavActive(true);
    setStartTime(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    toast.success(t("Package Collected! Heading to Customer Doorstep..."));

    const updatedOrder: ActiveOrderData = {
      ...order,
      currentLeg: "store_to_customer",
      rideType: "delivery",
      status: "out_for_delivery",
      pickupAddress: partnerStoreAddress,
      pickupTitle: partnerStoreName,
      dropAddress: order.dropAddress || order.pickupAddress,
      dropTitle: order.customerName,
      pickupCoords: storeCoords,
      dropCoords: customerCoords,
      partnerCoords: storeCoords,
      customerCoords: customerCoords,
    };
    try {
      localStorage.setItem("qp_active_rider_order", JSON.stringify(updatedOrder));
    } catch { }

    if (order.orderId && !order.orderId.startsWith("TEST-")) {
      try {
        await startDelivery(order.orderId, captainDispatchOtp || order.dispatchOtp);
      } catch (e) {
        console.warn("startDelivery error:", e);
      }
    }
  };

  const handleSendChat = (text: string) => {
    if (!text.trim()) return;
    setChatMessages((prev) => [
      ...prev,
      { sender: "rider", text: text.trim(), time: t("Now") },
    ]);
    setInputMsg("");
    triggerHaptic();
    toast.success(t("Message sent to customer"));
  };

  // 6-Step Upgraded QuickPress Lifecycle Stepper
  const isEnRoute = stage === "en_route_pickup";
  const isAtPickup = stage === "arrived_pickup" && !isStorePickupForDelivery;
  const isWaitingStoreConfirm = stage === "arrived_store";
  const isDroppedAtStoreOrProcessing =
    stage === "store_processing" || (stage === "in_trip" && currentLeg === "pickup_to_store");
  const isAtStoreHandover =
    stage === "ready_pickup_store" || (stage === "arrived_pickup" && isStorePickupForDelivery);
  const isOutForDelivery = stage === "in_trip" && currentLeg === "store_to_customer";
  const isTripCompleted = stage === "completed";

  const timelineSteps = [
    {
      id: "accept",
      label: t("Accept"),
      hindi: t("Accepted"),
      isDone: true,
      isActive: false,
      icon: CheckCircle2,
    },
    {
      id: "reach",
      label: isStorePickupForDelivery ? t("At Store") : t("Reach"),
      hindi: isStorePickupForDelivery ? t("At Store") : t("Reached"),
      isDone: !isEnRoute,
      isActive: isEnRoute,
      icon: MapPin,
    },
    {
      id: "pickup",
      label: isStorePickupForDelivery ? t("Collect") : t("Pickup"),
      hindi: isStorePickupForDelivery ? t("Collect") : t("Picked Up"),
      isDone:
        stage === "in_trip" ||
        isWaitingStoreConfirm ||
        stage === "store_processing" ||
        stage === "ready_pickup_store" ||
        isTripCompleted,
      isActive: isAtPickup,
      icon: KeyRound,
    },
    {
      id: "wash",
      label: isWaitingStoreConfirm ? t("Handover") : t("Wash/SLA"),
      hindi: isWaitingStoreConfirm ? t("Store Confirm") : t("Washing"),
      isDone: isAtStoreHandover || isOutForDelivery || isTripCompleted,
      isActive: isDroppedAtStoreOrProcessing || isWaitingStoreConfirm,
      icon: Sparkles,
    },
    {
      id: "dispatch",
      label: t("Dispatch"),
      hindi: t("Code"),
      isDone: isOutForDelivery || isTripCompleted,
      isActive: isAtStoreHandover,
      icon: ShieldCheck,
    },
    {
      id: "delivered",
      label: t("Delivered"),
      hindi: t("Delivered Successfully"),
      isDone: isTripCompleted,
      isActive: isOutForDelivery,
      icon: PackageCheck,
    },
  ];

  const activeStepIndex = isTripCompleted
    ? 6
    : isOutForDelivery
      ? 6
      : isAtStoreHandover
        ? 5
        : isDroppedAtStoreOrProcessing || isWaitingStoreConfirm
          ? 4
          : isAtPickup
            ? 3
            : isEnRoute
              ? 2
              : 1;

  const currentStagePillText = isTripCompleted
    ? t("Order Successfully Completed")
    : isOutForDelivery
      ? t("En Route to Customer Delivery")
      : isAtStoreHandover
        ? t("At Store · Give 4-Digit Dispatch Code")
        : isWaitingStoreConfirm
          ? t("At Store · Waiting for Partner Confirmation")
          : isDroppedAtStoreOrProcessing
            ? t("Store Washing & Steam Ironing (SLA)")
          : isAtPickup
            ? t("At Pickup · Verify Customer OTP")
            : isEnRoute
              ? (isStorePickupForDelivery ? t("Heading to Partner Store") : t("Heading to Customer Pickup"))
              : t("Order Accepted & Ready");

  const progressPercentage = Math.round(((activeStepIndex - 1) / 5) * 100);

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-white overflow-hidden text-slate-900 select-none">
      {/* Top Bar kept ONLY on non-map processing stage; completed/success uses its own clean header */}
      {stage === "store_processing" && (
        <header
          className="shrink-0 z-30 flex items-center justify-between px-4 pb-3 bg-white border-b border-slate-100 text-slate-950"
          style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 14px), 48px)" }}
        >
          <button
            type="button"
            onClick={handleBack}
            className="flex items-center justify-center w-9 h-9 text-slate-900 rounded-full bg-slate-100 hover:bg-slate-200 active:scale-95 transition-all cursor-pointer shrink-0"
            aria-label={t("Back to Trips")}
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.2]" />
          </button>
          <span className="text-sm font-bold text-slate-950">{t("Store Processing")}</span>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              setShowUnableModal(true);
            }}
            className="px-3 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold border border-slate-200 flex items-center cursor-pointer shrink-0"
          >
            {t("Help")}
          </button>
        </header>
      )}

      {/* Non-Intrusive Offline Network Banner */}
      {isNetworkOffline && (
        <div className="shrink-0 z-30 bg-amber-600 text-white px-4 py-1.5 flex items-center justify-between text-xs font-semibold">
          <div className="flex items-center gap-2">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>{t("Offline GPS Active · Turn-by-Turn Navigation Intact")}</span>
          </div>
          <span className="text-xs font-mono">{t("Auto-syncing")}</span>
        </div>
      )}

      {/* Compact Address Card Mode When Rider Dismisses Map ("Rasta Pata Hai · Close Map") */}
      {stage !== "store_processing" && stage !== "completed" && isMapDismissed && (
        <div className="shrink-0 bg-[#F9FAFC] border-b border-slate-200">
          <header
            className="flex items-center justify-between gap-2 px-3.5 pb-2.5 bg-white border-b border-slate-200"
            style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 44px)" }}
          >
            <button
              type="button"
              onClick={handleBack}
              className="flex items-center justify-center w-9 h-9 text-slate-900 rounded-full bg-slate-100 hover:bg-slate-200 active:scale-95 transition-all cursor-pointer shrink-0"
              aria-label={t("Back to Trips")}
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.2]" />
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-slate-950 truncate">
                {activeDestTitle}
              </p>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {distanceMeters > 0 ? `${distanceMeters} m · ` : ""}
                {t("Map hidden · Know Route")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(25);
                setIsMapDismissed(false);
              }}
              className="px-3 h-8 rounded-full bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{t("Show Map")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setShowUnableModal(true);
              }}
              className="px-2.5 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold border border-slate-200 flex items-center cursor-pointer shrink-0"
            >
              {t("Help")}
            </button>
          </header>

          {/* Exact Customer & Partner Store Addresses Card (Zero Mix-Up) */}
          <div className="p-3.5 space-y-2.5">
            <div className="rounded-2xl bg-white border border-slate-200 p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">
                    {currentLeg === "store_to_customer" ? t("Customer Delivery") : t("Customer Pickup")}
                  </span>
                  <p className="text-xs font-bold text-slate-950 truncate">
                    {order.customerName || t("Customer")}
                  </p>
                  <p className="text-[11.5px] font-medium text-slate-600 leading-snug">
                    {customerAddress}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyAddress(customerAddress)}
                  className="size-8 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
                  aria-label={t("Copy Customer Address")}
                >
                  {isAddressCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>

              <div className="border-t border-slate-100 pt-2 flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 block">
                    {t("Partner Store")}
                  </span>
                  <p className="text-xs font-bold text-slate-950 truncate">
                    {partnerStoreName}
                  </p>
                  <p className="text-[11.5px] font-medium text-slate-600 leading-snug">
                    {partnerStoreAddress}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyAddress(partnerStoreAddress)}
                  className="size-8 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
                  aria-label={t("Copy Partner Address")}
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {roadSteps.length > 0 && (
              <button
                type="button"
                onClick={() => setShowVoiceNavModal(true)}
                className="w-full h-10 rounded-xl bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>{t("Open Road-by-Road Navigation")}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Full-Bleed Free-Size Map (Can be closed/hidden by rider who knows the route) */}
      {stage !== "store_processing" && stage !== "completed" && !isMapDismissed && (
        <div
          className={`relative flex-1 w-full overflow-hidden bg-[#eef5f0] flex flex-col ${
            stage === "in_trip" && currentLeg === "store_to_customer" && isCodOrder && !isPaymentConfirmed
              ? "min-h-[180px]"
              : "min-h-[260px]"
          }`}
          style={{ transform: "translateZ(0)", WebkitBackfaceVisibility: "hidden" }}
        >
          <div className="relative w-full h-full overflow-hidden" style={{ isolation: "isolate" }}>
            {hudMapError ? (
              <div className="flex h-full w-full items-center justify-center bg-rose-50 px-4 text-center text-xs font-bold text-rose-700">
                {hudMapError}
              </div>
            ) : (
              <div ref={mapContainerRef} className="w-full h-full z-0" style={{ touchAction: "none" }} />
            )}

            {/* Blinkit-Style Floating Top Turn-by-Turn Navigation Header Over Free Map */}
            <div
              className="absolute inset-x-3.5 z-20 pointer-events-auto flex flex-col gap-2"
              style={{ top: "max(calc(env(safe-area-inset-top, 0px) + 12px), 44px)", transform: "translateZ(0)" }}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={handleBack}
                  className="flex items-center justify-center w-9 h-9 text-slate-900 rounded-full bg-white/95 hover:bg-white shadow-sm border border-slate-200 active:scale-95 transition-all cursor-pointer shrink-0"
                  aria-label={t("Back to Trips")}
                >
                  <ArrowLeft className="w-4 h-4 stroke-[2.2]" />
                </button>

                {(stage === "en_route_pickup" || stage === "in_trip") ? (
                  distanceMeters > 0 && distanceMeters <= 150 ? (
                    <div className="flex-1 flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-slate-950/95 text-white shadow-lg border border-emerald-500/40 min-w-0">
                      <div className="size-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold leading-tight">{t("Arriving nearby")}</p>
                        <p className="text-[11px] text-emerald-300 font-medium truncate">
                          {t("{m} m from destination", { m: distanceMeters })}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div
                      onClick={() => roadSteps.length > 0 && setShowHudTurnsList((p) => !p)}
                      className="flex-1 flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#0c831f] text-white shadow-lg shadow-emerald-900/25 min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="size-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                          {nextTurnManeuver === "turn-right" || nextTurnManeuver === "slight-right" ? (
                            <CornerUpRight className="w-5 h-5 stroke-[2.5]" />
                          ) : nextTurnManeuver === "turn-left" || nextTurnManeuver === "slight-left" ? (
                            <CornerUpLeft className="w-5 h-5 stroke-[2.5]" />
                          ) : (
                            <Navigation className="w-4 h-4 stroke-[2.5]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold font-mono leading-tight">
                            {nextTurnDistanceM > 1000
                              ? `${(nextTurnDistanceM / 1000).toFixed(1)} km`
                              : `${Math.max(10, Math.round(nextTurnDistanceM))} m`}
                          </p>
                          <p className="text-[11.5px] font-medium text-emerald-50 truncate">
                            {nextTurnInstruction ||
                              (currentLeg === "pickup_to_store" && stage === "in_trip"
                                ? partnerStoreName
                                : activeDestTitle)}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setNavVoiceMuted(voiceNavEngine.toggleMute());
                        }}
                        className="size-8 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer"
                        aria-label={navVoiceMuted ? t("Unmute Voice") : t("Mute Voice")}
                      >
                        {navVoiceMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                      </button>
                    </div>
                  )
                ) : (
                  <div className="w-2" />
                )}

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    setIsMapDismissed(true);
                  }}
                  title={t("Know route? Hide Map")}
                  className="px-2.5 h-9 rounded-full bg-white/95 hover:bg-white text-slate-900 text-xs font-bold border border-slate-200 shadow-sm flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{t("Close Map")}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    setShowUnableModal(true);
                  }}
                  className="px-3 h-9 rounded-full bg-white/95 hover:bg-white text-slate-900 text-xs font-semibold border border-slate-200 shadow-sm flex items-center cursor-pointer shrink-0"
                >
                  {t("Help")}
                </button>
              </div>

              {(stage === "en_route_pickup" || stage === "in_trip") && (nextStepText || roadSteps.length > 0) && distanceMeters > 150 && (
                <button
                  type="button"
                  onClick={() => roadSteps.length > 0 && setShowHudTurnsList((p) => !p)}
                  className="self-center inline-flex items-center gap-1.5 rounded-full bg-slate-900/90 text-white px-3 py-1 text-[11px] font-semibold shadow-sm max-w-[290px] cursor-pointer"
                >
                  <span className="text-emerald-300 shrink-0">{t("Then")}</span>
                  <span className="truncate">{nextStepText || roadSteps[0]?.instructionEn}</span>
                  {roadSteps.length > 0 && (
                    <ChevronDown className={`w-3 h-3 shrink-0 transition-transform ${showHudTurnsList ? "rotate-180" : ""}`} />
                  )}
                </button>
              )}

              {showHudTurnsList && roadSteps.length > 0 && (
                <div className="rounded-2xl bg-white border border-slate-200 shadow-xl p-2.5 space-y-1 max-h-44 overflow-y-auto text-slate-900">
                  {roadSteps.map((st, idx) => (
                    <div key={st.id || idx} className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-50 text-[11px] font-semibold">
                      <span className="truncate">
                        {idx + 1}. {language.startsWith("hi") ? st.instructionHi : st.instructionEn || st.instructionHi}
                      </span>
                      <span className="text-slate-500 font-mono shrink-0">
                        {st.distanceMeters >= 1000 ? `${(st.distanceMeters / 1000).toFixed(1)}km` : `${st.distanceMeters}m`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {(stage === "en_route_pickup" || stage === "in_trip") && (
              <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 pointer-events-auto">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    launchTurnByTurnOlaMaps(activeDestCoords, captainCoords, activeDestTitle);
                  }}
                  className="flex items-center gap-1.5 px-4 h-9 bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-bold text-xs rounded-full shadow-md active:scale-95 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Navigation className="w-3.5 h-3.5 stroke-[2.2] shrink-0" />
                  <span>{t("Voice Nav")}</span>
                </button>
              </div>
            )}

            <div className="absolute right-3.5 bottom-3.5 z-20 flex flex-col gap-2 pointer-events-auto">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(25);
                  setNavCameraMode((m) => (m === "follow" ? "overview" : "follow"));
                }}
                className={`flex items-center justify-center w-9 h-9 rounded-full shadow-md border active:scale-90 transition-transform cursor-pointer ${navCameraMode === "overview"
                  ? "bg-[#0c831f] text-white border-[#0c831f]"
                  : "bg-white/95 text-slate-900 border-slate-200"
                  }`}
                aria-label={t("Toggle Full 3-Pin Route Overview")}
                title={navCameraMode === "overview" ? t("Resume Follow-Me") : t("3-Pin Route Overview")}
              >
                <Layers className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(25);
                  setNavMapStyle((s) => (s === "roadmap" ? "satellite" : "roadmap"));
                }}
                className="flex items-center justify-center w-9 h-9 bg-white/95 text-slate-900 rounded-full shadow-md border border-slate-200 active:scale-90 transition-transform cursor-pointer text-[10px] font-bold"
                aria-label={t("Switch Map Layer")}
                title={t("Satellite / Traffic View")}
              >
                {navMapStyle === "satellite" ? "SAT" : "MAP"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  triggerHaptic(50);
                  toast.loading(t("Sending SOS alert to QuickPress Safety Desk..."), { id: "sos-alert" });
                  try {
                    const sosOrderLabel = order.orderCode || order.code || order.orderId || order.id || "";
                    const sosOrderId = order.orderId || order.id || "";
                    await createCaptainSupportTicket({
                      subject: `URGENT SOS — Order #${sosOrderLabel}`,
                      category: "Safety & SOS",
                      description: `Emergency SOS triggered on order #${sosOrderLabel} (stage: ${stage}).`,
                      orderId: sosOrderId,
                      priority: "urgent",
                      callbackRequested: true,
                      ...(captainCoords && (captainCoords.lat || captainCoords.lng)
                        ? { location: { lat: captainCoords.lat, lng: captainCoords.lng } }
                        : {}),
                    });
                    toast.error(t("Emergency SOS logged! Opening helpline dialer (112)..."), { id: "sos-alert" });
                  } catch {
                    toast.error(t("Opening Emergency Helpline (112)..."), { id: "sos-alert" });
                  }
                  try {
                    window.location.href = "tel:112";
                  } catch {}
                }}
                className="flex items-center justify-center w-9 h-9 bg-white/95 text-rose-600 rounded-full shadow-md border border-slate-200 active:scale-90 transition-transform cursor-pointer text-xs font-bold"
                aria-label={t("SOS Emergency")}
                title={t("Emergency SOS")}
              >
                {t("SOS")}
              </button>
              <button
                type="button"
                onClick={handleRecenter}
                className="flex items-center justify-center w-9 h-9 bg-white/95 text-[#0c831f] rounded-full shadow-md border border-emerald-200 active:scale-90 transition-transform cursor-pointer"
                aria-label={t("Recenter Map")}
              >
                <Crosshair className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sleek Bottom Sheet Card Over Free Map (expands when map dismissed) */}
      <div
        style={{ transform: "translateZ(0)", WebkitBackfaceVisibility: "hidden" }}
        className={`relative z-30 bg-white ${stage === "store_processing" || stage === "completed" || isMapDismissed
          ? "flex-1 max-h-none flex flex-col overflow-hidden"
          : isSheetCollapsed
            ? "rounded-t-[24px] mt-0 border-t border-slate-100 shadow-[0_-6px_24px_rgba(15,23,42,0.08)] shrink-0 flex flex-col max-h-20 overflow-hidden"
            : stage === "in_trip" && currentLeg === "store_to_customer" && isCodOrder && !isPaymentConfirmed
              ? "rounded-t-[24px] mt-0 border-t border-slate-100 shadow-[0_-6px_24px_rgba(15,23,42,0.08)] shrink-0 flex flex-col max-h-[68dvh] overflow-hidden"
              : "rounded-t-[24px] mt-0 border-t border-slate-100 shadow-[0_-6px_24px_rgba(15,23,42,0.08)] shrink-0 flex flex-col max-h-[56dvh] overflow-hidden"
          }`}
      >
        {stage !== "store_processing" && stage !== "completed" && (
          <button
            type="button"
            onClick={() => setIsSheetCollapsed((prev) => !prev)}
            className="shrink-0 w-full pt-2.5 pb-1 flex items-center justify-center cursor-pointer bg-white"
            aria-label={isSheetCollapsed ? t("Expand sheet") : t("Peek map")}
          >
            <span className="w-9 h-1 rounded-full bg-slate-200 block" />
          </button>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto">

        {/* Clean Blinkit ETA Strip & Destination Header Row */}
        {stage !== "store_processing" && stage !== "completed" && !(stage === "in_trip" && currentLeg === "store_to_customer" && isCodOrder && !isPaymentConfirmed) && (
          <div className="px-4 py-2.5 space-y-1.5">
            {(stage === "en_route_pickup" || stage === "in_trip") && (
              <div className="flex items-center justify-between text-xs pb-1 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-[#0c831f] font-mono">
                    {routeEtaMins !== null ? `${routeEtaMins} min` : `${Math.max(1, Math.round(distanceRemainingKm * 3))} min`}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-semibold text-slate-700 font-mono">
                    {(routeDistKm ?? distanceRemainingKm).toFixed(1)} km
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className={trafficDelayMins > 2 ? "text-amber-600 font-semibold" : "text-slate-500"}>
                    {trafficDelayMins > 2 ? t("Moderate traffic") : t("Light traffic")}
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-[#0c831f]">
                  {distanceMeters > 0 && distanceMeters <= 150 ? t("Nearby") : t("Live GPS")}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-950 leading-tight truncate">
                    {stage === "in_trip" && currentLeg === "pickup_to_store"
                      ? partnerStoreName
                      : (order.customerName || t("Customer"))}
                  </h2>
                  {order.orderCode && (
                    <span className="text-xs font-medium text-slate-500 font-mono shrink-0">
                      #{order.orderCode.slice(-6).toUpperCase()}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {stage === "in_trip" && currentLeg === "pickup_to_store"
                    ? `${partnerStoreAddress}${bagTagCode ? ` · ${bagTagCode} · ${doorstepPieces} pc` : ""}`
                    : `${activeDestAddress}${distanceRemainingKm !== null ? ` · ${distanceRemainingKm.toFixed(1)} km` : ""}`}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowCallModal(true)}
                  className="flex items-center justify-center w-10 h-10 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 active:scale-95 transition-all cursor-pointer"
                  aria-label={t("Call Customer / Store")}
                >
                  <Phone className="w-4 h-4" />
                </button>
                {(stage === "en_route_pickup" || currentLeg === "store_to_customer") && (
                  <button
                    type="button"
                    onClick={() => setShowChatModal(true)}
                    className="flex items-center justify-center w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-200 active:scale-95 transition-all cursor-pointer"
                    aria-label={t("Open In-App Chat")}
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Bottom Action Controls depending on Stage */}
        <div className={`px-4 pt-1 pb-5 space-y-3 ${stage === "store_processing" || stage === "completed" ? "p-0" : ""}`}>
          {/* STAGE 1: Inside Pickup Zone -> Swipable Yellow Arrived Slider */}
          {stage === "en_route_pickup" && (
            <div className="pt-1">
              <SwipeSlider
                variant="yellow"
                label={t("Swipe to Arrived")}
                doneLabel={t("Arrived")}
                onComplete={() => {
                  triggerHaptic(30);
                  handleMarkArrived();
                }}
              />
            </div>
          )}

          {/* STAGE 2: Arrived at Pickup / Handover Point */}
          {stage === "arrived_pickup" && (
            <div className="space-y-3 animate-in fade-in duration-200">
              {isStorePickupForDelivery || isHandoverRide ? (
                <div className="space-y-3.5">
                  {/* 1. Partner Store Location Card */}
                  <div className="p-3.5 bg-white rounded-3xl border border-slate-200/90 flex items-center justify-between gap-3 shadow-xs">
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                        {t("Partner Store")}
                      </span>
                      <p className="text-xs font-black text-slate-950 truncate">
                        {partnerStoreName}
                      </p>
                      <p className="text-[11px] font-medium text-slate-600 truncate mt-0.5">
                        {partnerStoreAddress}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCallModal(true)}
                      className="size-9 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 hover:bg-slate-100 active:scale-95 flex items-center justify-center shrink-0 shadow-2xs cursor-pointer"
                      aria-label={t("Call Store")}
                      title={t("Call Store")}
                    >
                      <Phone className="size-4 text-slate-800" />
                    </button>
                  </div>

                  {/* 2. Store Dispatch Code Input (Gig) OR One-Tap Store Staff Dispatch */}
                  {isOwnFleetContext ? (
                    <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl text-left space-y-1">
                      <p className="text-xs font-extrabold text-emerald-950">
                        {t("Store Staff Dispatch Ready")}
                      </p>
                      <p className="text-[11px] text-emerald-800">
                        {t("No external Dispatch OTP needed for {storeName} staff. Tap below once bag is in your custody.", {
                          storeName: partnerStoreName,
                        })}
                      </p>
                    </div>
                  ) : (
                    <RiderCustomerOtpInput
                      otpDigits={handoverVerifyOtpDigits}
                      setOtpDigits={setHandoverVerifyOtpDigits}
                      title={t("Enter Store Dispatch Code")}
                      subtitle={t("Ask 4-digit Dispatch Code from Partner Store staff")}
                      hint={t("Enter code to go Out for Delivery")}
                      onAutoSubmit={(code) => {
                        void handleVerifyHandoverTransfer(code);
                      }}
                    />
                  )}

                  {/* 3. Sealed Bag / Garment Check Badge */}
                  <div className="flex items-center justify-between p-2.5 bg-emerald-50 border border-emerald-200 rounded-2xl">
                    <div className="flex items-center gap-2">
                      <Package className="size-4 text-emerald-600 shrink-0" />
                      <span className="text-xs font-bold text-emerald-950">
                        {t("Sealed Bag: {tag} • {count} Cleaned Garments", {
                          tag: bagTagCode || "QP-BAG-4491",
                          count: doorstepPieces || 5,
                        })}
                      </span>
                    </div>
                    <span className="text-[10px] font-black text-emerald-800 bg-white px-2 py-0.5 rounded-full border border-emerald-200">
                      {t("Ready ✓")}
                    </span>
                  </div>

                  {/* 4. Crisp 52px Tactile CTA: Verify Dispatch Code OR Own-Fleet Start Delivery */}
                  {isOwnFleetContext ? (
                    <button
                      type="button"
                      disabled={isVerifyingHandover}
                      onClick={() => void handleOwnFleetStartDelivery()}
                      className="w-full h-13 rounded-2xl bg-[#05AC5F] hover:bg-[#048A4C] disabled:opacity-60 active:scale-[0.98] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                    >
                      <span>
                        {isVerifyingHandover
                          ? t("Starting Delivery...")
                          : t("Start Customer Delivery →")}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isVerifyingHandover}
                      onClick={async () => {
                        triggerHaptic(30);
                        const enteredCode = handoverVerifyOtpDigits.join("");
                        if (enteredCode.length === 4) {
                          await handleVerifyHandoverTransfer(enteredCode);
                          return;
                        }
                        try {
                          const res = await fetchDispatchOtp(order.orderId);
                          if (
                            res?.isVerified ||
                            res?.status === "out_for_delivery" ||
                            res?.status === "OUT_FOR_DELIVERY"
                          ) {
                            unlockAudioContext();
                            playSuccessChime();
                            speakText("डिलीवरी शुरू करें।");
                            toast.success(t("✓ Custody verified! Navigating to customer."));
                            setCurrentLeg("store_to_customer");
                            setStage("in_trip", "store_to_customer");
                            setStartTime(
                              new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                            );
                            setTimeout(() => {
                              launchTurnByTurnOlaMaps(customerCoords, captainCoords, order.customerName);
                            }, 600);
                          } else {
                            toast.error(
                              t("Ask Partner Store for the 4-digit Dispatch Code and enter it above.")
                            );
                          }
                        } catch {
                          toast.error(t("Please enter the 4-digit Dispatch Code from Partner Store."));
                        }
                      }}
                      className="w-full h-13 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 active:scale-[0.98] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                    >
                      <span>
                        {isVerifyingHandover
                          ? t("Verifying Dispatch Code...")
                          : t("Verify Dispatch Code & Start Delivery →")}
                      </span>
                    </button>
                  )}

                  {/* 6. Emergency Support / Issue Button */}
                  <button
                    type="button"
                    onClick={() => setShowUnableModal(true)}
                    className="w-full py-2.5 px-3 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center gap-2 active:scale-98 transition-all shadow-2xs cursor-pointer"
                  >
                    <AlertTriangle className="size-4 text-amber-600" />
                    <span>{t("Need Help / Unable to Collect from Store")}</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Rapido Yellow Theme: Soft Blue Wait Timer Banner (Video Frame 00:33) */}
                  <div className="flex items-center justify-between p-3.5 bg-[#EBF3FF] border border-[#D0E2FF] rounded-2xl shadow-2xs">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-slate-900">{t("Wait Timer")}</span>
                      <span className="text-xs font-black font-mono bg-[#FACC15] text-slate-950 px-2.5 py-0.5 rounded-md border border-yellow-500 shadow-2xs">
                        {formatTimer(waitingSeconds)}
                      </span>
                    </div>
                    <p className="text-[10px] font-semibold text-blue-900 max-w-[190px] leading-tight text-right">
                      {t("ⓘ After 3 minutes, you will get extra charge for waiting")}
                    </p>
                  </div>

                  {/* Doorstep Garment Intake & Security Bag Tag Card with Photo Proof */}
                  <RiderDoorstepPickupCard
                    initialPiecesCount={initialDoorstepPieces}
                    doorstepPieces={doorstepPieces}
                    setDoorstepPieces={setDoorstepPieces}
                    bagTagCode={bagTagCode}
                    setBagTagCode={setBagTagCode}
                    doorstepNotes={doorstepNotes}
                    setDoorstepNotes={setDoorstepNotes}
                    bagPhotoUrl={bagPhotoUrl}
                    setBagPhotoUrl={setBagPhotoUrl}
                  />

                  {/* Optional Keypad Trigger Button (Clean Outline Style) */}
                  <button
                    type="button"
                    onClick={() => {
                      setDedicatedOtpMode("pickup");
                      setDedicatedOtpDigits(["", "", "", ""]);
                      setShowDedicatedOtpScreen(true);
                    }}
                    className="w-full h-11 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs flex items-center justify-center gap-2 shadow-2xs active:scale-95 transition-all cursor-pointer"
                  >
                    <KeyRound className="size-4 text-slate-700" />
                    <span>{t("Enter OTP Manually")}</span>
                  </button>

                  {/* Primary Tactile CTA: Verify Pickup OTP & Start Ride */}
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(30);
                      setDedicatedOtpMode("pickup");
                      setDedicatedOtpDigits(["", "", "", ""]);
                      setShowDedicatedOtpScreen(true);
                    }}
                    className="w-full h-13 rounded-2xl bg-[#FFC107] hover:bg-[#FBBF24] active:scale-[0.98] text-zinc-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                  >
                    <KeyRound className="size-4" />
                    <span>{t("Start Ride")}</span>
                  </button>
                </>
              )}
            </div>
          )}

          {/* STAGE 3: In Trip -> Drop at Store (Leg 1) OR Complete Delivery (Leg 2) */}
          {stage === "in_trip" && (
            <div className="space-y-3 animate-in fade-in duration-200">
              {currentLeg === "pickup_to_store" ? (
                <div className="pt-1">
                  <SwipeSlider
                    variant="blue"
                    label={t("Swipe to Handover")}
                    doneLabel={t("Handover")}
                    onComplete={() => {
                      triggerHaptic(30);
                      setShowHandoverConfirmModal(true);
                    }}
                  />
                </div>
              ) : isCodOrder && !isPaymentConfirmed ? (
                <div className="space-y-3 animate-in fade-in duration-200">
                  {/* Amount Due Header (Real Order Bill, Zero Black Boxes/Badges) */}
                  <div className="flex items-center justify-between px-1">
                    <div>
                      <span className="text-xs text-slate-500 block">
                        {t("Collect From Customer")}
                      </span>
                      <span className="text-2xl font-bold font-mono text-slate-950 tabular-nums">
                        ₹{codPayableAmount.toFixed(2)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-xs font-semibold text-slate-900 block truncate max-w-[140px]">
                        {order.customerName || t("Customer")}
                      </span>
                      {order.orderCode && (
                        <span className="text-xs text-slate-500 font-mono">
                          #{order.orderCode.slice(-6).toUpperCase()}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Razorpay Auto-Generated QR + Animated Auto-Confirmation -> Auto-Redirects to Delivery OTP */}
                  <DoorstepRazorpayQrCard
                    compact
                    orderId={order.orderId}
                    orderCode={order.orderCode}
                    amount={codPayableAmount}
                    onPaymentConfirmed={({ paymentId }) => {
                      setPaymentMethodUsed("razorpay_upi");
                      setIsPaymentConfirmed(true);
                      persistPaymentToStorage("razorpay_qr", false);
                      toast.success(
                        t("Payment Verified: ₹{amount} via Razorpay UPI ({id})", {
                          amount: codPayableAmount.toFixed(2),
                          id: paymentId,
                        })
                      );
                      void handleReachedAtCustomer();
                    }}
                    t={t}
                  />

                  {/* Cash Fallback + Reached at Customer CTA */}
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={isCollectingCash || isPaymentConfirmed}
                      onClick={async () => {
                        if (isActionLockedRef.current || isCollectingCash || isPaymentConfirmed) return;
                        isActionLockedRef.current = true;
                        setIsCollectingCash(true);
                        triggerHaptic(50);
                        try {
                          if (order.orderId && !order.orderId.startsWith("TEST-")) {
                            await collectCashPayment(order.orderId);
                          }
                          setIsCashCollected(true);
                          setIsPaymentConfirmed(true);
                          setPaymentMethodUsed("cash");
                          persistPaymentToStorage("cash", true);
                          unlockAudioContext();
                          playSuccessChime();
                          toast.success(
                            t("Cash collected: ₹{amount} recorded.", {
                              amount: codPayableAmount.toFixed(2),
                            })
                          );
                        } catch (err: any) {
                          if (err?.status === 409) {
                            setPaymentMethodUsed("razorpay_upi");
                            setIsPaymentConfirmed(true);
                            persistPaymentToStorage("razorpay_qr", false);
                            playSuccessChime();
                            toast.success(t("Customer already paid via Razorpay UPI."));
                            void handleReachedAtCustomer();
                          } else {
                            toast.error(
                              err?.message ||
                              t("Could not record cash collection. Check internet and try again.")
                            );
                          }
                        } finally {
                          isActionLockedRef.current = false;
                          setIsCollectingCash(false);
                        }
                      }}
                      className="w-full h-11 rounded-full bg-white border border-zinc-300 hover:bg-slate-50 text-slate-900 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-60"
                    >
                      {isCollectingCash ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin text-slate-700" />
                          <span>{t("Recording Cash...")}</span>
                        </>
                      ) : (
                        <span>
                          {t("Collect ₹{amount} in Cash Instead", {
                            amount: codPayableAmount.toFixed(2),
                          })}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isCheckingArrival}
                      onClick={() => void handleReachedAtCustomer()}
                      className="w-full h-11 rounded-full bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isCheckingArrival ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin text-slate-900" />
                          <span>{t("Checking Customer Location...")}</span>
                        </>
                      ) : (
                        <>
                          <span>{hasArrivedAtCustomer ? t("Reached · Enter OTP / Collect") : t("Reached at Customer")}</span>
                          <ArrowRight className="w-4 h-4 shrink-0" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Clean White & Green Payment Verified Strip (Zero Ticks, Zero Badges) */}
                  <div className="px-3.5 py-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                    <span className="text-xs font-semibold text-emerald-900">
                      {isCodOrder
                        ? `${t("Payment Verified")} · ${paymentMethodUsed === "razorpay_upi" ? t("UPI") : t("Cash")}`
                        : t("Prepaid Order · Paid Online")}
                    </span>
                    <span className="text-xs font-bold font-mono text-emerald-800">
                      ₹{codPayableAmount.toFixed(2)}
                    </span>
                  </div>

                  {/* Clean Garment Count Stepper (Zero Black Button) */}
                  <div className="px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">
                      {t("Delivered Pieces")}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setDoorstepPieces((p) => Math.max(1, p - 1))}
                        className="w-8 h-8 rounded-full bg-white border border-slate-200 text-slate-900 font-bold text-base flex items-center justify-center cursor-pointer"
                        aria-label={t("Decrease cloth count")}
                      >
                        -
                      </button>
                      <span className="w-5 text-center font-bold text-sm font-mono text-slate-950">
                        {doorstepPieces}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDoorstepPieces((p) => p + 1)}
                        className="w-8 h-8 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-700 font-bold text-base flex items-center justify-center cursor-pointer"
                        aria-label={t("Increase cloth count")}
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* 4-Digit Customer Delivery OTP Input */}
                  <RiderCustomerOtpInput
                    otpDigits={customerDeliveryOtpDigits}
                    setOtpDigits={setCustomerDeliveryOtpDigits}
                    title={t("Customer Delivery OTP")}
                    subtitle={t("Ask 4-digit delivery code from customer")}
                    hint={t("Ask customer for 4-digit delivery code")}
                    onAutoSubmit={(code) => {
                      handleCompleteTrip(code);
                    }}
                  />

                  <button
                    type="button"
                    onClick={() => {
                      const code = customerDeliveryOtpDigits.join("");
                      if (code.length === 4) {
                        handleCompleteTrip(code);
                      } else {
                        handleReachedAtCustomer();
                      }
                    }}
                    className="w-full h-12 rounded-full bg-[#16A34A] hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                  >
                    <span>{t("Complete Delivery")}</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* STAGE: Arrived at Store with Clothes for Handover */}
          {stage === "arrived_store" && (
            <div className="space-y-3.5 animate-in fade-in duration-200">
              {/* 1. Partner Store Location Card */}
              <div className="p-3.5 bg-white rounded-3xl border border-slate-200/90 flex items-center justify-between gap-3 shadow-xs">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                    {t("Partner Store Handover")}
                  </span>
                  <p className="text-xs font-black text-slate-950 truncate">
                    {partnerStoreName}
                  </p>
                  <p className="text-[11px] font-medium text-slate-600 truncate mt-0.5">
                    {partnerStoreAddress}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCallModal(true)}
                  className="size-9 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 hover:bg-slate-100 active:scale-95 flex items-center justify-center shrink-0 shadow-2xs cursor-pointer"
                  aria-label={t("Call Store")}
                  title={t("Call Store")}
                >
                  <Phone className="size-4 text-slate-800" />
                </button>
              </div>

              {isWaitingPartnerHandoverConfirm ? (
                <div className="p-4 bg-amber-500/10 dark:bg-amber-500/15 border-2 border-amber-400 rounded-3xl text-center space-y-3 animate-in fade-in">
                  <div className="size-12 rounded-full bg-amber-100 dark:bg-amber-900/40 border border-amber-300 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto shadow-inner">
                    <Clock className="size-6 animate-spin-slow text-amber-600" />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] font-black uppercase tracking-widest text-amber-800 dark:text-amber-300 block">
                      {t("Handover Initiated • Clothes Dropped")}
                    </span>
                    <h4 className="text-sm font-black text-slate-900">
                      {t("Waiting for {storeName} to start processing...", { storeName: partnerStoreName })}
                    </h4>
                    <p className="text-[11px] text-slate-600 font-medium max-w-xs mx-auto leading-relaxed">
                      {t('You have dropped the clothes at the store. Once the partner clicks "Start Washing & Processing" in their console, your pickup payout will be credited and the live turnaround timer will begin.')}
                    </p>
                  </div>

                  {/* Sealed Bag Cross-Check Pill */}
                  <div className="flex items-center justify-between p-2.5 bg-white/80 border border-amber-200 rounded-2xl max-w-xs mx-auto">
                    <div className="flex items-center gap-2">
                      <Package className="size-4 text-amber-600 shrink-0" />
                      <span className="text-xs font-black text-slate-900">
                        {t("Bag: {tag} ({count} pcs)", {
                          tag: bagTagCode || "QP-BAG",
                          count: doorstepPieces,
                        })}
                      </span>
                    </div>
                    <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                      {t("Awaiting Store")}
                    </span>
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        triggerHaptic(20);
                        if (order.orderId && !order.orderId.startsWith("TEST-")) {
                          try {
                            const res = await fetchDispatchOtp(order.orderId);
                            const stat = String(res?.status || "").toLowerCase();
                            const confirmed = Boolean(
                              res?.partnerHandoverConfirmed ||
                              stat === "store_drop_confirmed" ||
                              stat === "processing" ||
                              stat === "processing_started" ||
                              stat === "washing" ||
                              stat === "dry_cleaning" ||
                              stat === "ironing" ||
                              stat === "ready_for_delivery" ||
                              stat === "ready" ||
                              res?.processingStartedAt
                            );
                            if (confirmed) {
                              setIsWaitingPartnerHandoverConfirm(false);
                              unlockAudioContext();
                              playSuccessChime();
                              if (stat === "ready_for_delivery" || stat === "ready") {
                                if (res?.dispatchOtp) setCaptainDispatchOtp(res.dispatchOtp);
                                setStage("ready_pickup_store");
                                setCurrentLeg("store_to_customer");
                                toast.success(t("Order Packed & Ready! Show Dispatch Code to Store Partner."));
                              } else {
                                handleStoreIntakeVerified(true, {
                                  processingStartedAt: res?.processingStartedAt,
                                  estimatedReadyAt: res?.estimatedReadyAt || (res as any)?.expectedReadyAt,
                                  processingEstimateMinutes: res?.processingEstimateMinutes,
                                });
                              }
                            } else {
                              toast(t("Partner store hasn't accepted handover yet. Waiting for Partner..."), {});
                            }
                          } catch { }
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-slate-50 text-slate-900 text-xs font-black border border-slate-200 shadow-2xs active:scale-95 transition-all cursor-pointer"
                    >
                      <RefreshCw className="size-3.5 text-slate-600 animate-spin-slow" />
                      <span>{t("Check Store Status")}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* 2. Direct Handover Summary Card (No OTP needed for drop-off) */}
                  <div className="p-4 bg-slate-50 rounded-3xl border border-slate-200 text-center space-y-2">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      {t("Store Clothes Drop-Off")}
                    </span>
                    <h4 className="text-sm font-black text-slate-900">
                      {t("Hand over clothes bag to {storeName}", { storeName: partnerStoreName })}
                    </h4>
                    <p className="text-[11px] text-slate-600 font-medium max-w-xs mx-auto leading-relaxed">
                      {t('Hand over sealed bag to store staff and tap below. Once partner clicks "Start Processing", handover completes & your full round-trip payout is locked for delivery.')}
                    </p>
                  </div>

                  {/* 3. Sealed Bag & Piece Cross-Check Summary */}
                  <div className="flex items-center justify-between p-3 bg-emerald-50 border border-emerald-200 rounded-2xl">
                    <div className="flex items-center gap-2.5">
                      <Package className="size-4.5 text-emerald-600 shrink-0" />
                      <div className="text-left">
                        <p className="text-xs font-black text-emerald-950">
                          {t("Sealed Bag: {tag}", { tag: bagTagCode || "QP-BAG" })}
                        </p>
                        <span className="text-[10px] font-bold text-emerald-700">
                          {t("{count} Garments Handed Over", { count: doorstepPieces })}
                        </span>
                      </div>
                    </div>
                    <span className="text-[10px] font-black text-emerald-800 bg-white px-2.5 py-1 rounded-full border border-emerald-200 shadow-2xs">
                      {t("Verified ✓")}
                    </span>
                  </div>

                  {/* 4. Action Button: Initiate Handover & Wait for Partner Acceptance */}
                  <button
                    type="button"
                    onClick={() => void handleCompleteTrip()}
                    className="w-full h-13 rounded-full bg-slate-950 hover:bg-slate-900 text-white font-black text-xs flex items-center justify-center gap-2 active:scale-95 transition-all shadow-md cursor-pointer"
                  >
                    <Package className="size-4.5 text-yellow-400" />
                    <span>{t("Handover Clothes to Store Staff")}</span>
                  </button>
                </>
              )}

              {/* Emergency Help */}
              <button
                type="button"
                onClick={() => setShowUnableModal(true)}
                className="w-full py-2.5 px-3 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center gap-2 active:scale-98 transition-all shadow-2xs cursor-pointer"
              >
                <AlertTriangle className="size-4 text-amber-600" />
                <span>{t("Need Help / Store Issue")}</span>
              </button>
            </div>
          )}

          {/* STAGE: Clothes Dropped at Store & In Cleaning (Single Continuous Ride Active) */}
          {stage === "store_processing" && (
            <div className="space-y-3 animate-in fade-in duration-200">
              <div className="p-4 bg-white rounded-3xl border border-slate-200/90 shadow-xs space-y-3.5">
                {/* Header with status pill */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="size-8 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-900 shadow-2xs">
                      <Sparkles className="size-4" />
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-slate-950 tracking-tight leading-tight">
                        {t("Washing & Steam Ironing at Store")}
                      </h3>
                      <p className="text-[10.5px] font-medium text-slate-500">
                        {t("Trip active in background • Siren will ring when ready")}
                      </p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-black text-slate-700">
                    {t("IN CLEANING")}
                  </span>
                </div>

                {/* 1. Round-Trip Locked Status (Express) vs Split-Leg Pickup Unlock (Standard 24-48h) */}
                {order.singleRiderMode !== false && order.payoutStatus !== "SETTLED" ? (
                  <div className="flex items-center justify-between p-2.5 bg-amber-50 border border-amber-200 rounded-2xl">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-4 text-amber-600 shrink-0" />
                      <span className="text-xs font-bold text-amber-950">
                        {t("Express Round-Trip Locked: ₹{amount}", {
                          amount: (
                            order.roundTripTotalFare ||
                            order.roundTripPendingPayout ||
                            safeFare ||
                            40
                          ).toFixed(2),
                        })}
                      </span>
                    </div>
                    <span className="text-[10px] font-black text-amber-900 bg-white px-2 py-0.5 rounded-full border border-amber-200">
                      {t("Pays on Delivery")}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between p-2.5 bg-emerald-50 border border-emerald-200 rounded-2xl">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
                      <span className="text-xs font-bold text-emerald-950">
                        {t("Leg 1 Pickup Credited: ₹{amount}", {
                          amount: (order.pickupLegPayout || Math.round((safeFare || 40) * 0.4)).toFixed(2),
                        })}
                      </span>
                    </div>
                    <span className="text-[10px] font-black text-emerald-800 bg-white px-2 py-0.5 rounded-full border border-emerald-200">
                      {t("60% Unlocks on Drop")}
                    </span>
                  </div>
                )}

                {/* 2. Live Turnaround SLA Countdown Card */}
                <div className="p-3.5 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                      <Timer className="size-4 text-slate-600" />
                      <span>{t("Turnaround Countdown")}</span>
                    </div>
                    <span className="text-[10px] font-black text-slate-600 bg-white px-2 py-0.5 rounded-md border border-slate-200">
                      {t("{mins} min SLA", { mins: Math.round(processingTotalSecs / 60) })}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between py-0.5">
                    <div className="text-3xl font-black font-mono tracking-tight text-slate-950">
                      {formatCountdown(processingRemainingSecs)}
                    </div>
                    <span className="text-xs font-bold text-slate-500">
                      {processingRemainingSecs > 0 ? t("Remaining") : t("Almost Ready")}
                    </span>
                  </div>

                  {/* Clean Minimal Progress Bar */}
                  <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-slate-950 h-full rounded-full transition-all duration-1000"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(
                            5,
                            Math.round(
                              ((processingTotalSecs - processingRemainingSecs) /
                                Math.max(1, processingTotalSecs)) *
                              100
                            )
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                {/* 3. Partner Store Info Card */}
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/90 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      {t("Partner Laundry Store")}
                    </span>
                    <p className="text-xs font-black text-slate-950 truncate">
                      {partnerStoreName}
                    </p>
                    <p className="text-[11px] font-medium text-slate-600 truncate mt-0.5">
                      {partnerStoreAddress}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCallModal(true)}
                    className="size-9 rounded-xl bg-white border border-slate-200 text-slate-800 hover:bg-slate-100 active:scale-95 flex items-center justify-center shrink-0 shadow-2xs cursor-pointer"
                    aria-label={t("Call Store")}
                    title={t("Call Store")}
                  >
                    <Phone className="size-4 text-slate-800" />
                  </button>
                </div>

                {/* 4. Action Buttons */}
                <div className="space-y-2 pt-0.5">
                  {/* Primary: Go to Dashboard */}
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(40);
                      toast.info(t("Trip will stay active! Going to Dashboard"));
                      navigate({ to: "/dashboard" });
                    }}
                    className="w-full h-12 rounded-full bg-slate-950 hover:bg-slate-800 text-white font-black text-xs flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer shadow-xs"
                  >
                    <Home className="size-4 text-white" />
                    <span>{t("Go to Dashboard (Trip Active in Background)")}</span>
                  </button>

                  {/* Secondary: Check If Clothes Are Ready Early */}
                  <button
                    type="button"
                    onClick={async () => {
                      if (order.orderId?.startsWith("TEST-")) {
                        unlockAudioContext();
                        playSuccessChime();
                        speakLaundryReadyForDelivery();
                        toast.success(t("Test Laundry Ready! Collect from Store."));
                        setStage("ready_pickup_store");
                        return;
                      }
                      try {
                        const res = await fetchDispatchOtp(order.orderId);
                        if (
                          res?.status === "ready_for_delivery" ||
                          res?.status === "ready" ||
                          res?.status === "out_for_delivery" ||
                          res?.isVerified
                        ) {
                          unlockAudioContext();
                          playSuccessChime();
                          speakLaundryReadyForDelivery();
                          toast.success(t("Order Ready! Collect from Store."));
                          setStage("ready_pickup_store");
                        } else {
                          toast.info(t("Partner is currently processing clothes."));
                        }
                      } catch {
                        toast.info(t("Checking partner status..."));
                      }
                    }}
                    className="w-full h-11 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs flex items-center justify-center gap-2 active:scale-98 transition-all shadow-2xs cursor-pointer"
                  >
                    <Clock className="size-4 text-slate-600" />
                    <span>{t("Check If Clothes Are Ready Early")}</span>
                  </button>

                  {/* Exit Gate Action: Unable to Deliver / Leave Trip at Store */}
                  <button
                    type="button"
                    onClick={() => setShowUnableModal(true)}
                    className="w-full py-2.5 px-3 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center gap-2 active:scale-98 transition-all shadow-2xs cursor-pointer"
                  >
                    <AlertTriangle className="size-4 text-amber-600" />
                    <span>{t("Unable to Deliver / Leave Trip at Store")}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STAGE: Ready for Store Pickup -> Dispatch Code (Gig) OR One-Tap Start Delivery (Own Fleet) */}
          {stage === "ready_pickup_store" && (
            <div className="space-y-3 animate-in fade-in duration-200">
              {isOwnFleetContext ? (
                <>
                  <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl text-left space-y-1">
                    <p className="text-xs font-extrabold text-emerald-950">
                      {t("Order Packed & Ready at Store")}
                    </p>
                    <p className="text-[11px] text-emerald-800">
                      {t("Collect sealed bag from {storeName} and tap below to start Customer Delivery.", {
                        storeName: partnerStoreName,
                      })}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isVerifyingHandover}
                    onClick={() => void handleOwnFleetStartDelivery()}
                    className="w-full h-12 rounded-2xl bg-[#05AC5F] hover:bg-[#048A4C] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all shadow-sm cursor-pointer"
                  >
                    <span>
                      {isVerifyingHandover
                        ? t("Starting Delivery...")
                        : t("Start Customer Delivery →")}
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <RiderCustomerOtpInput
                    otpDigits={handoverVerifyOtpDigits}
                    setOtpDigits={setHandoverVerifyOtpDigits}
                    title={t("Enter Store Dispatch Code")}
                    subtitle={t("Ask Partner Store for 4-digit Dispatch Code to go Out for Delivery")}
                    hint={t("Ask Store Partner for the 4-digit Dispatch Code")}
                    onAutoSubmit={(code) => {
                      void handleVerifyHandoverTransfer(code);
                    }}
                  />

                  <button
                    type="button"
                    disabled={isVerifyingHandover}
                    onClick={async () => {
                      triggerHaptic(30);
                      const enteredCode = handoverVerifyOtpDigits.join("");
                      if (enteredCode.length === 4) {
                        await handleVerifyHandoverTransfer(enteredCode);
                        return;
                      }
                      if (!order.orderId || order.orderId.startsWith("TEST-")) return;
                      try {
                        const res = await fetchDispatchOtp(order.orderId);
                        if (res?.isVerified || res?.status === "out_for_delivery" || res?.status === "OUT_FOR_DELIVERY") {
                          unlockAudioContext();
                          playSuccessChime();
                          speakDispatchOtpVerified();
                          toast.success(t("Dispatch verified! Navigating to customer."));
                          setCurrentLeg("store_to_customer");
                          setStage("in_trip", "store_to_customer");
                          setIsInAppNavActive(true);
                        } else {
                          toast.info(t("Enter the 4-digit Dispatch Code shared by Store Partner."));
                        }
                      } catch {
                        toast.info(t("Enter the 4-digit Dispatch Code shared by Store Partner."));
                      }
                    }}
                    className="w-full h-12 rounded-2xl bg-[#05AC5F] hover:bg-[#048A4C] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all shadow-sm cursor-pointer"
                  >
                    <span>
                      {isVerifyingHandover
                        ? t("Verifying Dispatch Code...")
                        : t("Verify Dispatch Code & Start Delivery →")}
                    </span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setShowUnableModal(true)}
                className="w-full py-1.5 text-center text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                {t("Unable to Deliver / Reassign")}
              </button>
            </div>
          )}

          {/* STAGE: Handover Waiting Card (Rider 1 awaiting replacement Captain) */}
          {stage === "handover_waiting" && (
            <div className="animate-in fade-in duration-200">
              <RiderHandoverWaitingCard
                orderId={order.orderId}
                orderCode={order.orderCode}
                handoverOtp={handoverData?.handoverOtp}
                pickupPayout={handoverData?.pickupLegPayout}
                onHandoverCompleted={() => {
                  if (onTripCompleted) onTripCompleted();
                }}
              />
            </div>
          )}

          {/* STAGE 4: Trip Completed -> Clean Success Page */}
          {stage === "completed" && !showOrderCompleteRatingScreen && (
            <div className="min-h-[100dvh] flex flex-col bg-white text-slate-900 animate-in fade-in duration-200">
              <div
                className="px-5 pb-3 flex items-center justify-between border-b border-slate-100"
                style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 14px), 48px)" }}
              >
                <div>
                  <h2 className="text-lg font-bold text-slate-950 tracking-tight">{t("Order Complete")}</h2>
                  <span className="text-xs text-slate-500 font-mono">
                    #{order.orderCode || order.orderId?.slice(-6)?.toUpperCase()} · {t("Delivered")}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    setShowUnableModal(true);
                  }}
                  className="px-3 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-900 flex items-center cursor-pointer"
                >
                  {t("Help")}
                </button>
              </div>

              <div className="flex-1 px-5 py-5 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-1.5">
                    {isOwnFleetContext ? (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-600">{t("Store Delivery Staff")}</span>
                          <span className="text-xs font-medium text-emerald-700">{t("Partner Own Fleet")}</span>
                        </div>
                        <div className="text-2xl font-bold text-emerald-800 tracking-tight">
                          {t("Delivered for {storeName}", { storeName: partnerStoreName })}
                        </div>
                        <p className="text-xs text-slate-600">
                          {isCodOrder
                            ? t("Submit collected ₹{amount} cash directly at the store counter.", {
                                amount: codPayableAmount.toFixed(0),
                              })
                            : t("Completed via Store Staff account (salaried by Partner Store).")}
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-600">{t("Trip Earning")}</span>
                          <span className="text-xs font-medium text-emerald-700">{t("0% Commission")}</span>
                        </div>
                        <div className="text-3xl font-bold font-mono text-emerald-700 tracking-tight">
                          ₹{safeFare.toFixed(2)}
                        </div>
                        <p className="text-xs text-slate-600">{t("Credited directly to your Captain Wallet")}</p>
                      </>
                    )}
                  </div>

                  <div className="rounded-2xl bg-slate-50 border border-slate-200 divide-y divide-slate-200 text-xs">
                    <div className="px-4 py-2.5 flex items-center justify-between">
                      <span className="text-slate-500">{t("Customer")}</span>
                      <span className="font-bold text-slate-950">{order.customerName || t("Customer")}</span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between">
                      <span className="text-slate-500">{t("Partner Store")}</span>
                      <span className="font-bold text-slate-950">{partnerStoreName}</span>
                    </div>
                    <div className="px-4 py-2.5 flex items-center justify-between">
                      <span className="text-slate-500">{isCodOrder ? t("Cash Collected") : t("Order Total")}</span>
                      <span className="font-bold font-mono text-slate-950">₹{codPayableAmount.toFixed(2)}</span>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-white border border-slate-200 text-center space-y-3">
                    <h3 className="text-sm font-bold text-slate-950">
                      {t("Rate {name}", { name: order.customerName || t("Customer") })}
                    </h3>
                    <div className="flex justify-center gap-2 py-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => handleRatingChange(star)}
                          className="p-1 active:scale-110 transition-transform cursor-pointer"
                          title={t("{count} Star", { count: star })}
                        >
                          <Star
                            className={`w-7 h-7 ${star <= customerRating
                              ? "fill-amber-400 text-amber-400"
                              : "fill-transparent text-slate-300"
                              }`}
                          />
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap justify-center gap-1.5">
                      {[
                        { value: "Timely", label: t("Timely") },
                        { value: "Polite", label: t("Polite") },
                        { value: "Safe Drop", label: t("Safe Drop") },
                      ].map((tag) => {
                        const isSelected = selectedRatingTags.includes(tag.value);
                        return (
                          <button
                            key={tag.value}
                            type="button"
                            onClick={() => {
                              if (isSelected) {
                                setSelectedRatingTags(selectedRatingTags.filter((x) => x !== tag.value));
                              } else {
                                setSelectedRatingTags([...selectedRatingTags, tag.value]);
                              }
                              triggerHaptic(20);
                            }}
                            className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${isSelected
                              ? "bg-emerald-50 text-emerald-800 border border-emerald-400"
                              : "bg-slate-50 text-slate-700 border border-slate-200"
                              }`}
                          >
                            {tag.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    triggerHaptic(40);
                    try {
                      const targetId = order.orderId || (order as any).id;
                      if (targetId && !String(targetId).startsWith("TEST-")) {
                        await submitRiderOrderReview(targetId, {
                          customerRating,
                          customerFeedback: ratingReaction,
                          customerTags: selectedRatingTags,
                          storeRating: 5,
                          storeFeedback: "Fast handover at laundry store",
                          storeTags: ["Fast Handover", "Ready on Time"],
                        });
                      }
                    } catch { }
                    if (onTripCompleted) {
                      onTripCompleted();
                    } else {
                      navigate({ to: "/orders" });
                    }
                  }}
                  className="w-full h-[52px] rounded-full bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-all cursor-pointer"
                >
                  <span>{t("Done")}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          )}
        </div>
        </div>
      </div>

      {/* 6. Quick Chat Slide-Up Modal */}
      {showChatModal && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-md mx-auto bg-white rounded-t-3xl shadow-2xl flex flex-col max-h-[75vh] overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-neutral-100">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-[#00C853]" />
                <h3 className="text-sm font-black text-neutral-900">
                  {t("Chat with {name}", { name: order.customerName || t("Customer") })}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowChatModal(false)}
                className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-neutral-100"
              >
                <X className="w-5 h-5 text-neutral-500" />
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 p-4 space-y-3 overflow-y-auto min-h-[160px]">
              {chatMessages.map((msg, i) => (
                <div
                  key={i}
                  className={`flex flex-col ${msg.sender === "rider" ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[80%] px-3.5 py-2 rounded-2xl text-xs font-bold ${msg.sender === "rider"
                      ? "bg-[#2563EB] text-white rounded-br-none"
                      : "bg-neutral-100 text-neutral-900 rounded-bl-none"
                      }`}
                  >
                    {msg.text}
                  </div>
                  <span className="text-[9px] text-neutral-400 mt-0.5 px-1">{msg.time}</span>
                </div>
              ))}
            </div>

            {/* Quick Reply Chips */}
            <div className="flex gap-2 p-2 px-3 overflow-x-auto border-t border-neutral-100 bg-neutral-50">
              {[
                t("I am on my way"),
                t("I have arrived at pickup"),
                t("Please come down"),
                t("Traffic delay"),
              ].map((quick, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendChat(quick)}
                  className="px-3 py-1 bg-white border border-neutral-200 rounded-full text-[11px] font-bold text-neutral-700 whitespace-nowrap active:scale-95 shadow-xs cursor-pointer"
                >
                  {quick}
                </button>
              ))}
            </div>

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChat(inputMsg);
              }}
              className="flex items-center gap-2 p-3 border-t border-neutral-100 bg-white"
            >
              <input
                type="text"
                placeholder={t("Type a message...")}
                value={inputMsg}
                onChange={(e) => setInputMsg(e.target.value)}
                className="flex-1 h-10 px-3.5 bg-neutral-100 rounded-xl text-xs font-bold text-neutral-900 focus:outline-none focus:bg-white focus:ring-1 focus:ring-[#2563EB]"
              />
              <button
                type="submit"
                className="w-10 h-10 flex items-center justify-center bg-[#2563EB] text-white rounded-xl active:scale-95 transition-all"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 7. Call Customer Confirmation Modal */}
      {showCallModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl space-y-4 text-center border border-zinc-200">
            <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto shadow-inner">
              <PhoneCall className="w-7 h-7" />
            </div>

            <div>
              <h3 className="text-base font-black text-neutral-900">
                {t("Contact {name}", { name: activeDestTitle || order.customerName || t("Customer") })}
              </h3>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 mt-2 text-[11px] font-bold">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>{t("QuickPress Privacy Shield")}</span>
              </div>
              <p className="text-xs font-mono font-bold text-neutral-700 mt-2">{activeDestPhone || order.customerPhone || "+91 98••• ••210"}</p>
              <p className="text-[11px] text-neutral-400 mt-0.5">{t("Phone number is protected & masked")}</p>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCallModal(false)}
                  className="flex-1 h-11 bg-neutral-100 font-bold text-xs rounded-xl text-neutral-700 hover:bg-neutral-200 transition-colors cursor-pointer"
                >
                  {t("Cancel")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowCallModal(false);
                    const phone = activeDestPhone || order.customerPhone || "";
                    const clean = phone.replace(/[^\d+]/g, "");
                    if (clean && !phone.includes("••") && clean.length >= 10) {
                      window.open(`tel:${clean}`);
                    } else {
                      toast.info(t("Number is privacy-masked — opening WhatsApp / Support channel"));
                      navigate({ to: "/support" });
                    }
                  }}
                  className="flex-1 h-11 bg-[#00C853] hover:bg-[#00B248] text-white font-black text-xs rounded-xl shadow-md shadow-emerald-500/25 flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                >
                  <Phone className="w-4 h-4 fill-white" />
                  <span>{t("Call Securely")}</span>
                </button>
              </div>

              {/* Direct WhatsApp Button */}
              <button
                type="button"
                onClick={() => {
                  setShowCallModal(false);
                  handleOpenWhatsApp(activeDestPhone, activeDestTitle);
                }}
                className="w-full h-11 bg-[#25D366] hover:bg-[#20BA5A] text-white font-black text-xs rounded-xl shadow-md shadow-green-500/25 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 fill-white" />
                <span>{t("Message on WhatsApp")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 8. Full Interactive Order Timeline Slide-Up Sheet */}
      <RiderOrderTimelineModal
        isOpen={showTimelineModal}
        onClose={() => setShowTimelineModal(false)}
        trip={order}
      />
      {/* In-App Turn-by-Turn Voice Navigation Modal */}
      <InAppVoiceNavigationModal
        isOpen={showVoiceNavModal}
        onClose={() => setShowVoiceNavModal(false)}
        riderCoords={captainCoords}
        targetCoords={activeDestCoords}
        targetName={activeDestTitle}
        targetAddress={activeDestAddress}
        targetPhone={activeDestPhone}
        orderNumber={order.orderId}
        phaseLabel={
          currentLeg === "pickup_to_store"
            ? stage === "in_trip"
              ? t("To Partner Store")
              : t("To Customer Pickup")
            : t("To Customer Delivery")
        }
        onArrived={handleNavigationArrived}
      />

      {/* Unable to Complete Delivery Emergency Handover Modal */}
      <RiderUnableToDeliverModal
        isOpen={showUnableModal}
        onClose={() => setShowUnableModal(false)}
        orderId={order.orderId}
        orderCode={order.orderCode}
        currentCoords={captainCoords}
        onSuccess={(data) => {
          setHandoverData(data);
          setStage("handover_waiting");
        }}
      />

      {/* Rider Trip Cancellation & Concentric Re-dispatch Modal */}
      <RiderCancelTripModal
        isOpen={showRiderCancelModal}
        onClose={() => setShowRiderCancelModal(false)}
        orderId={order.orderId}
        orderCode={order.orderCode}
        onSuccess={() => {
          setShowRiderCancelModal(false);
          if (onCancelTrip) {
            onCancelTrip();
          } else if (onTripCompleted) {
            onTripCompleted();
          } else {
            window.location.reload();
          }
        }}
      />

      {/* 360-Degree Mutual Review Modal: Captain rates Customer & Partner Store */}
      <CaptainReviewModal
        isOpen={showCaptainReviewModal}
        onClose={() => setShowCaptainReviewModal(false)}
        orderId={order.orderId}
        orderCode={order.orderCode}
        customerName={order.customerName}
        storeName={partnerStoreName}
        onSuccess={() => {
          setHasRatedTrip(true);
        }}
      />

      {/* Full Trip Route & Itemized Fare Slip Modal */}
      <RiderTripDetailModal
        isOpen={showTripDetailModal}
        onClose={() => setShowTripDetailModal(false)}
        trip={{
          orderId: order.orderId,
          orderCode: order.orderCode,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          pickupAddress: order.pickupAddress,
          pickupTitle: order.pickupTitle,
          dropAddress: order.dropAddress,
          dropTitle: order.dropTitle,
          partnerName: order.partnerName || partnerStoreName,
          partnerAddress: order.partnerAddress || partnerStoreAddress,
          fare: order.fare,
          baseFare: 35,
          distanceKm: (order.pickupDistanceKm || 0.8) + (order.dropDistanceKm || 2.2),
          paymentMode: order.paymentMode,
          amount: order.amount,
          pickupOtp: order.startOtp,
          dispatchOtp: order.dispatchOtp,
          deliveryOtp: order.deliveryOtp,
          bagCount: order.items?.length || 2,
          status: stage === "completed" ? "Completed" : "In Progress",
        }}
      />

      {/* ========================================================================= */}
      {/* 6 VIDEO THEME MODALS & SCREENS (MATCHING REAL-WORLD FULFILLMENT VIDEO)     */}
      {/* ========================================================================= */}

      {/* 0. Arrived Confirmation Modal (Rapido Yellow Theme Video Frame 00:29) */}
      {showArrivedConfirmModal && (
        <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-3 sm:p-4 pb-[max(env(safe-area-inset-bottom,0px),14px)] bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-slate-200 text-center space-y-4 animate-in slide-in-from-bottom-6 duration-300">
            <div className="size-14 rounded-full bg-blue-50 border-2 border-blue-200 flex items-center justify-center mx-auto text-blue-600 shadow-inner">
              <MapPin className="size-7 fill-blue-600 text-white" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-black text-slate-900">{t("Confirmation")}</h3>
              <p className="text-xs text-slate-600 font-medium">
                {t("Have you arrived at the customer's location?")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowArrivedConfirmModal(false)}
                className="w-full h-11 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-full flex items-center justify-center active:scale-95 transition-all cursor-pointer touch-manipulation"
              >
                {t("No")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowArrivedConfirmModal(false);
                  handleMarkArrived();
                }}
                className="w-full h-11 bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-black text-xs rounded-full flex items-center justify-center active:scale-95 transition-all cursor-pointer shadow-md border border-yellow-500 touch-manipulation"
              >
                {t("Yes")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Store Handover Confirmation Bottom Sheet (Screen 5 · Clean Blue Swipe) */}
      {showHandoverConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white rounded-t-[28px] sm:rounded-[28px] shadow-[0_-12px_36px_rgba(15,23,42,0.14)] px-5 pt-3 pb-6 space-y-4 animate-in slide-in-from-bottom-6 duration-300">
            <div className="w-9 h-1 rounded-full bg-slate-200 mx-auto" />

            <div className="space-y-1">
              <h3 className="text-lg font-bold text-slate-950">{t("Store Handover")}</h3>
              <p className="text-xs text-slate-500">
                {t("Hand over sealed bag to {storeName} staff", { storeName: partnerStoreName })}
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 divide-y divide-slate-200 text-xs">
              <div className="px-4 py-3 flex items-center justify-between">
                <span className="text-slate-500">{t("Partner Store")}</span>
                <span className="font-bold text-slate-950">{partnerStoreName}</span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between">
                <span className="text-slate-500">{t("Sealed Bag Tag")}</span>
                <span className="font-bold font-mono text-slate-950">
                  {bagTagCode || t("Sealed Bag")}
                </span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between">
                <span className="text-slate-500">{t("Garments & Payout")}</span>
                <span className="font-bold text-emerald-700 font-mono">
                  {doorstepPieces} pc · ₹{safeFare.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <SwipeSlider
                variant="blue"
                label={t("Swipe to Handover")}
                doneLabel={t("Handed Over")}
                onComplete={() => {
                  setShowHandoverConfirmModal(false);
                  void handleCompleteTrip();
                }}
              />
              <button
                type="button"
                onClick={() => setShowHandoverConfirmModal(false)}
                className="w-full h-11 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-900 font-semibold text-sm flex items-center justify-center cursor-pointer"
              >
                {t("Not Yet")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1. Proximity Warning Modal (Video Frame 00:29) */}
      {showProximityWarningModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-slate-200 text-center space-y-4 animate-in slide-in-from-bottom-6 duration-300">
            <div className="w-16 h-16 rounded-full bg-amber-100 border-2 border-amber-300 flex items-center justify-center mx-auto text-amber-600 shadow-inner">
              <MapPin className="w-8 h-8 fill-amber-500 text-white" />
            </div>

            <div className="space-y-1">
              <h3 className="text-lg font-black text-slate-900">{t("Move to Pickup Zone")}</h3>
              <p className="text-xs text-slate-600 font-medium">
                {t("You are")} <span className="font-black text-amber-700">{t("{m} m away", { m: distanceMeters })}</span> {t("from the customer's pickup point.")}
              </p>
              <p className="text-[11px] text-slate-500">
                {t("Please move closer (within 50 meters) to confirm arrival.")}
              </p>
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowProximityWarningModal(false);
                  handleStartInAppNavigation();
                }}
                className="w-full h-12 bg-[#00C853] hover:bg-[#00E676] text-slate-950 font-black text-sm rounded-2xl shadow-md flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
              >
                <Navigation className="w-4 h-4 fill-slate-950 stroke-none" />
                <span>{t("Go to pickup (GPS Navigation)")}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowProximityWarningModal(false);
                  setDedicatedOtpMode("pickup");
                  setDedicatedOtpDigits(["", "", "", ""]);
                  setShowDedicatedOtpScreen(true);
                }}
                className="w-full h-11 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-2xl flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{t("Enter OTP to start ride (Manual bypass)")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated 4-Digit OTP Screen (Screen 3 · Clean White, Zero Black Boxes) */}
      {showDedicatedOtpScreen && (
        <div className="fixed inset-0 z-[100] flex flex-col bg-white text-slate-900 animate-in fade-in duration-200">
          <div
            className="flex items-center justify-between px-4 pb-3 border-b border-slate-100 bg-white"
            style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 14px), 48px)" }}
          >
            <button
              type="button"
              onClick={handleBack}
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-900 cursor-pointer"
              aria-label={t("Back to Trips")}
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.2]" />
            </button>

            <span className="text-sm font-bold text-slate-950">
              {dedicatedOtpMode === "pickup" ? t("Start Ride") : t("Complete Ride")}
            </span>

            <button
              type="button"
              onClick={() => setShowCallModal(true)}
              className="flex items-center justify-center w-9 h-9 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 active:scale-95 transition-all cursor-pointer"
              aria-label={t("Call Customer")}
              title={t("Call Customer")}
            >
              <Phone className="w-4 h-4" />
            </button>
          </div>

          {isOtpUpdatingStatus ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 space-y-4">
              <div className="relative">
                <div className="w-16 h-16 rounded-full border-4 border-emerald-200 border-t-emerald-600 animate-spin" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <KeyRound className="w-6 h-6 text-emerald-700" />
                </div>
              </div>
              <div className="text-center space-y-1">
                <h3 className="text-lg font-bold text-slate-950">{t("Updating Status...")}</h3>
                <p className="text-xs text-slate-500">
                  {t("Verifying OTP and securing custody with cloud ledger")}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between p-5 overflow-y-auto">
              <div className="space-y-6 pt-2">
                {/* Clean White/Slate Summary Card (Zero Black Bar / Zero [Auto] Badge) */}
                <div className="px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-medium text-slate-500 font-mono">
                      #{order.orderCode || (order.orderId ? order.orderId.slice(-6).toUpperCase() : "")}
                    </div>
                    <div className="text-sm font-bold text-slate-950 mt-0.5">
                      {order.customerName || t("Customer")}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500">
                      {dedicatedOtpMode === "pickup" ? t("Pickup") : t("Delivery")}
                    </div>
                    <div className="text-sm font-bold font-mono text-emerald-700">
                      ₹{safeFare.toFixed(2)}
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5 text-center pt-2">
                  <h2 className="text-2xl font-bold text-slate-950 tracking-tight">
                    {dedicatedOtpMode === "pickup" ? t("Enter Pickup OTP") : t("Enter Delivery OTP")}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {dedicatedOtpMode === "pickup"
                      ? t("Ask the customer for their 4-digit code")
                      : t("Please ask customer for Delivery OTP")}
                  </p>
                </div>

                {/* 4 Clean White OTP Boxes */}
                <div className="flex justify-center gap-3 pt-1">
                  {[0, 1, 2, 3].map((idx) => (
                    <input
                      key={idx}
                      id={`dedicated-otp-${idx}`}
                      type="tel"
                      inputMode="numeric"
                      maxLength={1}
                      value={dedicatedOtpDigits[idx]}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, "");
                        const next = [...dedicatedOtpDigits];
                        next[idx] = val;
                        setDedicatedOtpDigits(next);
                        if (val && idx < 3) {
                          const nextInput = document.getElementById(`dedicated-otp-${idx + 1}`);
                          nextInput?.focus();
                        } else if (val && idx === 3 && next.every((d) => d.length === 1)) {
                          handleVerifyDedicatedOtp(next.join(""));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Backspace" && !dedicatedOtpDigits[idx] && idx > 0) {
                          const prevInput = document.getElementById(`dedicated-otp-${idx - 1}`);
                          prevInput?.focus();
                        }
                      }}
                      className={`w-14 h-[60px] shrink-0 text-center font-bold text-2xl font-mono tabular-nums rounded-2xl border-2 focus:outline-none transition-all ${dedicatedOtpDigits[idx]
                        ? "border-emerald-500 bg-white text-slate-950"
                        : "border-slate-300 bg-slate-50 text-slate-950 focus:border-emerald-600 focus:bg-white"
                        }`}
                      autoFocus={idx === 0}
                    />
                  ))}
                </div>

                <p className="text-center text-xs text-slate-400 max-w-[240px] mx-auto leading-relaxed">
                  {t("Ride continues automatically once all 4 digits are verified")}
                </p>
              </div>

              <div className="pt-6 pb-4">
                <button
                  type="button"
                  onClick={() => {
                    const code = dedicatedOtpDigits.join("");
                    if (code.length === 4) {
                      handleVerifyDedicatedOtp(code);
                    } else {
                      toast.error(t("Please enter complete 4 digits"));
                    }
                  }}
                  disabled={dedicatedOtpDigits.some((d) => !d)}
                  className="w-full h-[52px] rounded-full bg-[#FACC15] hover:bg-yellow-400 disabled:bg-slate-200 disabled:text-slate-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all cursor-pointer"
                >
                  <span>{t("Submit OTP")}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. Use QuickPress Maps Modal (Video Frame 00:56) */}
      {showQuickPressMapsModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-slate-200 text-center space-y-4 animate-in slide-in-from-bottom-6 duration-300">
            <div className="size-14 rounded-full bg-[#FACC15]/20 border-2 border-yellow-400 flex items-center justify-center mx-auto text-slate-900 shadow-inner">
              <Navigation className="size-7 fill-slate-900 stroke-none" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-black text-slate-900">{t("Use QuickPress Maps?")}</h3>
              <p className="text-xs text-slate-600 font-medium">
                {t("Get accurate turn-by-turn navigation and Hindi/English voice guidance.")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowQuickPressMapsModal(false);
                  launchExternalGeoApp(activeDestCoords, captainCoords, activeDestTitle);
                }}
                className="w-full h-11 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-full flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              >
                {t("No, thanks")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowQuickPressMapsModal(false);
                  handleStartInAppNavigation();
                }}
                className="w-full h-11 bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-black text-xs rounded-full flex items-center justify-center active:scale-95 transition-all cursor-pointer shadow-md border border-yellow-500"
              >
                {t("Go To Maps")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Complete Ride Confirmation Modal (Video Frame 01:15) */}
      {showCompleteRideConfirmation && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-slate-200 text-center space-y-4 animate-in slide-in-from-bottom-6 duration-300">
            <div className="size-14 rounded-full bg-rose-50 border-2 border-rose-200 flex items-center justify-center mx-auto text-rose-600 shadow-inner">
              <CheckCircle2 className="size-7 text-rose-600" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-black text-slate-900">{t("Confirmation")}</h3>
              <p className="text-xs text-slate-600 font-medium">
                {t("Are you sure you want to complete the trip?")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowCompleteRideConfirmation(false)}
                className="w-full h-11 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-full flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              >
                {t("No")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowCompleteRideConfirmation(false);
                  if (currentLeg === "pickup_to_store") {
                    handleCompleteTrip();
                  } else {
                    setDedicatedOtpMode("delivery");
                    setDedicatedOtpDigits(["", "", "", ""]);
                    setShowDedicatedOtpScreen(true);
                  }
                }}
                className="w-full h-11 bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-black text-xs rounded-full flex items-center justify-center active:scale-95 transition-all cursor-pointer shadow-md border border-yellow-500"
              >
                {t("Yes")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Post-Delivery-OTP Payment Screen -> Clean Payments Modal */}
      {showPaymentScreen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-white text-slate-900 animate-in fade-in duration-200">
          <div
            className="flex items-center justify-between px-4 pb-3 border-b border-slate-100"
            style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 14px), 48px)" }}
          >
            <div className="w-9" />
            <h2 className="text-base font-bold text-slate-950">
              {isPaymentSuccessStep ? t("Payment Settled") : t("Collect From Customer")}
            </h2>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setShowUnableModal(true);
              }}
              className="px-3 h-8 rounded-full bg-slate-100 text-xs font-semibold text-slate-900 cursor-pointer"
            >
              {t("Help")}
            </button>
          </div>

          {isPaymentSuccessStep ? (
            <div className="flex-1 flex flex-col justify-center items-center p-6 text-center space-y-5">
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-emerald-700 block">
                  {paymentMethodUsed === "razorpay_upi" ? t("Razorpay UPI") : t("Cash Collected")}
                </span>
                <h3 className="text-2xl font-bold text-slate-950 pt-1">
                  ₹{codPayableAmount.toFixed(2)}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  #{order.orderCode || order.orderId?.slice(-6)?.toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowPaymentScreen(false);
                  setIsPaymentSuccessStep(false);
                  speakCustomerDeliveryOtpPrompt();
                  setDedicatedOtpMode("delivery");
                  setDedicatedOtpDigits(["", "", "", ""]);
                  setShowDedicatedOtpScreen(true);
                }}
                className="w-full max-w-sm h-[52px] rounded-full bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-all cursor-pointer"
              >
                <span>{t("Continue to Delivery OTP")}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between p-5 overflow-y-auto">
              <div className="space-y-4">
                <div className="flex items-center justify-between px-1">
                  <div>
                    <span className="text-xs text-slate-500 block">{t("Collect From Customer")}</span>
                    <span className="text-3xl font-bold font-mono text-slate-950 tabular-nums">
                      ₹{codPayableAmount.toFixed(2)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-semibold text-slate-900 block">{order.customerName || t("Customer")}</span>
                    <span className="text-xs text-slate-500 font-mono">
                      #{order.orderCode || order.orderId?.slice(-6)?.toUpperCase()}
                    </span>
                  </div>
                </div>

                <DoorstepRazorpayQrCard
                  orderId={order.orderId}
                  orderCode={order.orderCode}
                  amount={codPayableAmount}
                  onPaymentConfirmed={() => {
                    setPaymentMethodUsed("razorpay_upi");
                    setIsPaymentConfirmed(true);
                    setIsPaymentSuccessStep(false);
                    setShowPaymentScreen(false);
                    try {
                      const saved = localStorage.getItem("qp_active_rider_order");
                      if (saved) {
                        const parsed = JSON.parse(saved);
                        parsed.isPaid = true;
                        parsed.paymentStatus = "paid";
                        localStorage.setItem("qp_active_rider_order", JSON.stringify(parsed));
                      }
                    } catch { }
                    playSuccessChime();
                    speakCustomerDeliveryOtpPrompt();
                    toast.success(t("Payment Verified! Now ask Customer for 4-Digit Delivery OTP."));
                    setDedicatedOtpMode("delivery");
                    setDedicatedOtpDigits(["", "", "", ""]);
                    setShowDedicatedOtpScreen(true);
                  }}
                  t={t}
                />
              </div>

              <div className="pt-4 pb-2">
                <button
                  type="button"
                  onClick={async () => {
                    triggerHaptic(40);
                    try {
                      if (order.orderId && !order.orderId.startsWith("TEST-")) {
                        await collectCashPayment(order.orderId);
                      }
                      setIsCashCollected(true);
                      setPaymentMethodUsed("cash");
                      setIsPaymentConfirmed(true);
                      setIsPaymentSuccessStep(true);
                      persistPaymentToStorage("cash", true);
                      playSuccessChime();
                      toast.success(t("Cash collected successfully!"));
                    } catch (err: any) {
                      if (err?.status === 409) {
                        setPaymentMethodUsed("razorpay_upi");
                        setIsPaymentConfirmed(true);
                        setIsPaymentSuccessStep(true);
                        persistPaymentToStorage("razorpay_qr", false);
                        playSuccessChime();
                        toast.success(t("Customer already paid via Razorpay UPI."));
                      } else {
                        toast.error(
                          err?.message ||
                          t("Could not record cash collection. Check internet and try again.")
                        );
                      }
                    }
                  }}
                  className="w-full h-12 rounded-full bg-white border border-zinc-300 hover:bg-slate-50 text-slate-900 font-bold text-sm flex items-center justify-center transition-all cursor-pointer"
                >
                  <span>{t("Collect ₹{amount} in Cash Instead", { amount: codPayableAmount.toFixed(2) })}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. Order Complete Success Screen -> Clean Expert Design */}
      {showOrderCompleteRatingScreen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-white text-slate-900 animate-in fade-in duration-200">
          <div
            className="px-5 pb-3 flex items-center justify-between bg-white border-b border-slate-100"
            style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 14px), 48px)" }}
          >
            <div>
              <h2 className="text-lg font-bold text-slate-950 tracking-tight">{t("Order Complete")}</h2>
              <span className="text-xs text-slate-500 font-mono">
                #{order.orderCode || order.orderId?.slice(-6)?.toUpperCase()} · {t("Delivered")}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(20);
                setShowUnableModal(true);
              }}
              className="px-3 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold flex items-center cursor-pointer"
            >
              {t("Help")}
            </button>
          </div>

          <div className="flex-1 flex flex-col justify-between p-5 overflow-y-auto space-y-4">
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-1.5">
                {isOwnFleetContext ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-600">{t("Store Delivery Staff")}</span>
                      <span className="text-xs font-medium text-emerald-700">{t("Partner Own Fleet")}</span>
                    </div>
                    <div className="text-2xl font-bold text-emerald-800 tracking-tight">
                      {t("Delivered for {storeName}", { storeName: partnerStoreName })}
                    </div>
                    <p className="text-xs text-slate-600">
                      {isCodOrder
                        ? t("Submit collected ₹{amount} cash directly at the store counter.", {
                            amount: codPayableAmount.toFixed(0),
                          })
                        : t("Completed via Store Staff account (salaried by Partner Store).")}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-600">{t("Trip Earning")}</span>
                      <span className="text-xs font-medium text-emerald-700">{t("0% Commission")}</span>
                    </div>
                    <div className="text-3xl font-bold font-mono text-emerald-700 tracking-tight">
                      ₹{safeFare.toFixed(2)}
                    </div>
                    <p className="text-xs text-slate-600">{t("Credited directly to your Captain Wallet")}</p>
                  </>
                )}
              </div>

              <div className="rounded-2xl bg-slate-50 border border-slate-200 divide-y divide-slate-200 text-xs">
                <div className="px-4 py-2.5 flex items-center justify-between">
                  <span className="text-slate-500">{t("Customer")}</span>
                  <span className="font-bold text-slate-950">{order.customerName || t("Customer")}</span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between">
                  <span className="text-slate-500">{t("Partner Store")}</span>
                  <span className="font-bold text-slate-950">{partnerStoreName}</span>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between">
                  <span className="text-slate-500">{isCodOrder ? t("Cash Collected") : t("Order Total")}</span>
                  <span className="font-bold font-mono text-slate-950">₹{codPayableAmount.toFixed(2)}</span>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white border border-slate-200 text-center space-y-3">
                <h3 className="text-sm font-bold text-slate-950">
                  {t("Rate {name}", { name: order.customerName || t("Customer") })}
                </h3>

                <div className="flex justify-center gap-2 py-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => handleRatingChange(star)}
                      className="p-1 active:scale-110 transition-transform cursor-pointer"
                      title={t("{count} Star", { count: star })}
                    >
                      <Star
                        className={`w-7 h-7 ${star <= customerRating
                          ? "fill-amber-400 text-amber-400"
                          : "fill-transparent text-slate-300"
                          }`}
                      />
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap justify-center gap-1.5">
                  {[
                    { value: "Timely", label: t("Timely") },
                    { value: "Polite", label: t("Polite") },
                    { value: "Safe Drop", label: t("Safe Drop") },
                  ].map((tag) => {
                    const isSelected = selectedRatingTags.includes(tag.value);
                    return (
                      <button
                        key={tag.value}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            setSelectedRatingTags(selectedRatingTags.filter((x) => x !== tag.value));
                          } else {
                            setSelectedRatingTags([...selectedRatingTags, tag.value]);
                          }
                          triggerHaptic(20);
                        }}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${isSelected
                          ? "bg-emerald-50 text-emerald-800 border border-emerald-400"
                          : "bg-slate-50 text-slate-700 border border-slate-200"
                          }`}
                      >
                        {tag.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-2 pb-2 space-y-2">
              <button
                type="button"
                onClick={async () => {
                  triggerHaptic(40);
                  try {
                    const targetId = order.orderId || (order as any).id;
                    if (targetId && !String(targetId).startsWith("TEST-")) {
                      await submitRiderOrderReview(targetId, {
                        customerRating,
                        customerFeedback: ratingReaction,
                        customerTags: selectedRatingTags,
                        storeRating: 5,
                        storeFeedback: "Fast handover at laundry store",
                        storeTags: ["Fast Handover", "Ready on Time"],
                      });
                      toast.success(t("Ratings submitted!"));
                    }
                  } catch { }
                  setShowOrderCompleteRatingScreen(false);
                  if (onTripCompleted) {
                    onTripCompleted();
                  } else {
                    navigate({ to: "/orders" });
                  }
                }}
                className="w-full h-[52px] rounded-full bg-[#FACC15] hover:bg-yellow-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-all cursor-pointer"
              >
                <span>{t("Done")}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Option 5: Sequenced Multi-Stop Batch & Bike Inventory Modal */}
      <SmartRouteBatchModal
        isOpen={showRouteBatchModal}
        onClose={() => setShowRouteBatchModal(false)}
        currentCoords={captainCoords}
      />
    </div>
  );
};


