import { useState, useEffect, useRef, useCallback } from "react";
import {
  ArrowLeft,
  Compass,
  CornerDownLeft,
  CornerDownRight,
  CornerUpLeft,
  CornerUpRight,
  ExternalLink,
  Locate,
  MapPin,
  Navigation,
  PhoneCall,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Sun,
  Moon,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  voiceNavEngine,
  fetchStreetRoute,
  createNavigationTrackerState,
  smoothNavHeading,
  getDistanceKm,
  type ManeuverType,
  type NavigationStep,
  type NavigationTrackerState,
  type VoiceLanguage,
} from "../../lib/voice-navigation-engine";
import { riderLocationEngine } from "../../lib/rider-location-service";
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
import { triggerHaptic } from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";

export type InAppVoiceNavProps = {
  isOpen: boolean;
  onClose: () => void;
  riderCoords?: { lat: number; lng: number } | null | undefined;
  targetCoords: { lat: number; lng: number };
  targetName: string;
  targetAddress: string;
  targetPhone?: string | undefined;
  orderNumber?: string | undefined;
  phaseLabel: string;
  onArrived?: (() => void) | undefined;
};

function formatArrivalClock(etaMinutes: number): string {
  if (etaMinutes <= 0) return "Now";
  const dt = new Date(Date.now() + etaMinutes * 60000);
  return dt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
}

function isValidCoord(pt?: { lat?: number | null; lng?: number | null } | null): pt is { lat: number; lng: number } {
  return Boolean(
    pt &&
      typeof pt.lat === "number" &&
      typeof pt.lng === "number" &&
      Number.isFinite(pt.lat) &&
      Number.isFinite(pt.lng) &&
      (Math.abs(pt.lat) > 0.001 || Math.abs(pt.lng) > 0.001)
  );
}

export function InAppVoiceNavigationModal({
  isOpen,
  onClose,
  riderCoords,
  targetCoords,
  targetName,
  targetAddress,
  targetPhone,
  orderNumber,
  phaseLabel,
  onArrived,
}: InAppVoiceNavProps) {
  const { t } = useLanguage();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapCtrlRef = useRef<OlaMapController | null>(null);
  const riderMarkerRef = useRef<OlaHtmlMarkerHandle | null>(null);
  const destMarkerRef = useRef<OlaHtmlMarkerHandle | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);

  const prevRiderPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastRerouteAtRef = useRef<number>(0);
  const trackerRef = useRef<NavigationTrackerState>(createNavigationTrackerState());
  const speedKmhRef = useRef<number>(0);
  const gpsHeadingRef = useRef<number | null>(null);
  const routeStatsRef = useRef<{
    totalDistanceKm: number;
    totalDurationMins: number;
    trafficDelayMinutes: number;
  } | null>(null);

  const [bearing, setBearing] = useState<number>(0);
  const bearingRef = useRef<number>(0);
  bearingRef.current = bearing;
  const [liveEngineCoords, setLiveEngineCoords] = useState<{ lat: number; lng: number } | null>(() => {
    const snap = riderLocationEngine.getCurrentLocation();
    return snap && isValidCoord(snap) ? { lat: snap.lat, lng: snap.lng } : null;
  });
  const hasLoadedInitialRouteRef = useRef<boolean>(false);
  const [mapTheme, setMapTheme] = useState<"light" | "dark">("light");
  const [isCameraLocked, setIsCameraLocked] = useState<boolean>(true);
  const isCameraLockedRef = useRef<boolean>(true);
  isCameraLockedRef.current = isCameraLocked;
  const [isRerouting, setIsRerouting] = useState<boolean>(false);

  const [isMuted, setIsMuted] = useState(voiceNavEngine.getMuted());
  const [language, setLanguage] = useState<VoiceLanguage>(voiceNavEngine.getLanguage());
  const [currentManeuver, setCurrentManeuver] = useState<ManeuverType>("straight");
  const [currentInstruction, setCurrentInstruction] = useState<string>("");
  const [nextTurnText, setNextTurnText] = useState<string>("");
  const [currentStreet, setCurrentStreet] = useState<string>("");
  const [distanceKm, setDistanceKm] = useState<number>(0);
  const [distanceMeters, setDistanceMeters] = useState<number>(0);
  const [turnDistanceMeters, setTurnDistanceMeters] = useState<number>(0);
  const [upcomingTurns, setUpcomingTurns] = useState<NavigationStep[]>([]);
  const [showTurnsList, setShowTurnsList] = useState<boolean>(false);
  const [etaMinutes, setEtaMinutes] = useState<number>(2);
  const [trafficDelayMins, setTrafficDelayMins] = useState<number>(0);
  const [isArrived, setIsArrived] = useState<boolean>(false);
  const [speedKmh, setSpeedKmh] = useState<number>(0);

  const [routeSteps, setRouteSteps] = useState<NavigationStep[]>([]);
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>([]);

  const effectiveRiderCoords = isValidCoord(riderCoords)
    ? { lat: riderCoords.lat, lng: riderCoords.lng }
    : isValidCoord(liveEngineCoords)
      ? liveEngineCoords
      : null;
  const hasValidRiderGps = Boolean(effectiveRiderCoords);
  const currentRiderPos = effectiveRiderCoords || { lat: targetCoords.lat, lng: targetCoords.lng };

  // Smooth 60FPS marker + 3D lockstep camera interpolation state
  const animatedPosRef = useRef<{ lat: number; lng: number }>(currentRiderPos);
  const animatedHeadingRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);
  const lastRouteDrawPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const NAV_CAM_PADDING = { top: 145, bottom: 215, left: 0, right: 0 };

  const syncCameraAndMarkerFrame = useCallback((pos: { lat: number; lng: number }, heading: number) => {
    if (riderMarkerRef.current) {
      riderMarkerRef.current.setPosition(pos, heading);
    }
    if (isCameraLockedRef.current && mapCtrlRef.current) {
      try {
        const directM = getDistanceKm(pos.lat, pos.lng, targetCoords.lat, targetCoords.lng) * 1000;
        const nearDest = directM <= 95;
        const speedZoom = speedKmhRef.current > 35 ? 17.0 : 17.6;
        const zoomVal = nearDest ? 18.4 : speedZoom;
        // Synchronous 0ms camera sync inside rAF avoids easeTo() cancellation stutter
        mapCtrlRef.current.jumpCamera({
          center: pos,
          zoom: zoomVal,
          tilt: nearDest ? 54 : 48,
          heading,
          padding: NAV_CAM_PADDING,
        });
      } catch { }
    }
  }, [targetCoords.lat, targetCoords.lng]);

  const smoothlyMoveMarker = useCallback(
    (targetPos: { lat: number; lng: number }, targetHeading: number, durationMs = 880) => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      const startPos = { ...animatedPosRef.current };
      const startHeading = animatedHeadingRef.current;
      const walk = buildInterpolationWalk(startPos, targetPos, routeCoordinates);
      const startTime = performance.now();

      const step = (now: number) => {
        const progress = Math.min(1, (now - startTime) / durationMs);
        // Smooth sine ease-in-out blends continuous GPS ticks without hard stops
        const ease = -(Math.cos(Math.PI * progress) - 1) / 2;
        const sampled = sampleInterpolationWalk(walk, ease);
        const goalHeading =
          walk.points.length > 2 && typeof sampled.tangentBearing === "number"
            ? lerpAngle(targetHeading, sampled.tangentBearing, 0.55)
            : targetHeading;
        const heading = lerpAngle(startHeading, goalHeading, ease);

        animatedPosRef.current = { lat: sampled.lat, lng: sampled.lng };
        animatedHeadingRef.current = heading;
        syncCameraAndMarkerFrame({ lat: sampled.lat, lng: sampled.lng }, heading);

        if (progress < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
        }
      };
      animFrameRef.current = requestAnimationFrame(step);
    },
    [routeCoordinates, syncCameraAndMarkerFrame]
  );

  // Sync live GPS, speed & heading from RiderLocationEngine
  useEffect(() => {
    if (!isOpen) return;
    return riderLocationEngine.subscribe((loc) => {
      if (isValidCoord(loc)) {
        setLiveEngineCoords({ lat: loc.lat, lng: loc.lng });
      }
      if (typeof loc.speed === "number" && loc.speed >= 0) {
        const kmh = Math.round(loc.speed * 3.6);
        speedKmhRef.current = kmh;
        setSpeedKmh(kmh);
      } else {
        speedKmhRef.current = 0;
        setSpeedKmh(0);
      }
      if (typeof loc.heading === "number" && loc.heading > 0) {
        gpsHeadingRef.current = Math.round(loc.heading);
      }
    });
  }, [isOpen]);

  const drawRouteOnMap = useCallback(
    (
      coords: [number, number][],
      fitOverview = false,
      completedCoords?: [number, number][],
      turnHighlight?: { lat: number; lng: number } | null
    ) => {
      const ctrl = mapCtrlRef.current;
      if (!ctrl || coords.length < 2) return;

      ctrl.setRoutes({
        coords,
        completedCoords,
        turnHighlight,
        lineColor: "#05AC5F",
        casingColor: "#FFFFFF",
        showDirectionArrows: true,
      });

      if (fitOverview) {
        try {
          ctrl.fitLatLngBounds(
            coords.map(([lat, lng]) => ({ lat, lng })),
            88
          );
        } catch { }
      }
    },
    []
  );

  const loadStreetRoute = useCallback(
    async (origin: { lat: number; lng: number }, announceStart: boolean) => {
      const routeData = await fetchStreetRoute(origin, targetCoords, targetName);
      trackerRef.current = createNavigationTrackerState();
      setRouteCoordinates(routeData.coordinates);
      setRouteSteps(routeData.steps);
      setDistanceKm(routeData.totalDistanceKm);
      setDistanceMeters(routeData.totalDistanceMeters);
      setEtaMinutes(routeData.totalDurationMins);
      setTrafficDelayMins(routeData.trafficDelayMinutes || 0);
      routeStatsRef.current = {
        totalDistanceKm: routeData.totalDistanceKm,
        totalDurationMins: routeData.totalDurationMins,
        trafficDelayMinutes: routeData.trafficDelayMinutes || 0,
      };
      riderLocationEngine.reportNavEta(routeData.totalDurationMins, routeData.totalDistanceKm);

      const isHi = language.startsWith("hi");
      if (announceStart) {
        const startPrompt = isHi
          ? `नेविगेशन शुरू हुआ। ${targetName} की तरफ चलें। ${routeData.totalDurationMins} मिनट।`
          : `Navigation started to ${targetName}. ${routeData.totalDurationMins} minutes via Ola Maps.`;
        voiceNavEngine.speak(startPrompt, true);
      }

      const progress = voiceNavEngine.evaluateRouteProgress(
        origin,
        targetCoords,
        targetName,
        routeData.coordinates,
        routeData.steps,
        trackerRef.current,
        speedKmhRef.current || 24,
        { speak: false }
      );
      setCurrentManeuver(progress.currentManeuver);
      setCurrentInstruction(progress.instruction);
      setNextTurnText(progress.nextTurnText || "");
      setTurnDistanceMeters(progress.turnDistanceMeters);
      setUpcomingTurns(progress.upcomingSteps);
      setCurrentStreet(progress.streetName || targetAddress);
      setIsArrived(progress.isArrived);
      drawRouteOnMap(
        progress.remainingCoords.length >= 2 ? progress.remainingCoords : routeData.coordinates,
        false,
        progress.completedCoords,
        progress.turnHighlight
      );
    },
    [targetCoords, targetName, targetAddress, language, drawRouteOnMap]
  );

  useEffect(() => {
    return subscribeOlaMapsError((reason) => setMapError(reason));
  }, []);

  // Initialize Ola Maps Turn-by-Turn Viewport
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    setIsCameraLocked(true);
    setMapError(null);
    hasLoadedInitialRouteRef.current = false;

    async function initMap() {
      if (typeof window === "undefined" || !mapContainerRef.current) return;

      try {
        const ctrl = await createQuickPressOlaMap(mapContainerRef.current, {
          center: currentRiderPos,
          zoom: hasValidRiderGps ? 17.6 : 15.6,
          tilt: hasValidRiderGps ? 50 : 0,
          heading: bearingRef.current,
          layer: mapTheme === "dark" ? "night" : "roadmap",
          onUserDrag: () => setIsCameraLocked(false),
        });

        if (!isMounted) {
          ctrl.destroy();
          return;
        }

        mapCtrlRef.current = ctrl;
        const { map, maplibregl } = ctrl;

        riderMarkerRef.current = createOlaHtmlMarker({
          map,
          maplibregl,
          position: currentRiderPos,
          element: createCaptainPuckElement("nav", "scooter"),
          anchor: "center",
          rotation: bearingRef.current,
          zIndex: 120,
        });

        destMarkerRef.current = createOlaHtmlMarker({
          map,
          maplibregl,
          position: targetCoords,
          element: createDestinationPinElement("target", targetName),
          anchor: "bottom",
          zIndex: 100,
        });

        if (hasValidRiderGps) {
          hasLoadedInitialRouteRef.current = true;
          await loadStreetRoute(currentRiderPos, true);
        }
      } catch (err: unknown) {
        if (isMounted) {
          setMapError(err instanceof Error ? err.message : "Ola Maps could not initialize.");
        }
      }
    }

    void initMap();

    return () => {
      isMounted = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      riderMarkerRef.current?.remove();
      riderMarkerRef.current = null;
      destMarkerRef.current?.remove();
      destMarkerRef.current = null;
      mapCtrlRef.current?.destroy();
      mapCtrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, targetCoords.lat, targetCoords.lng]);

  const handleCloseMapRef = useRef(onClose);
  handleCloseMapRef.current = onClose;

  // Support Android/Browser Back gesture & Escape key to close Map cleanly without leaving the trip
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    let pushedHistory = false;
    try {
      window.history.pushState({ qpVoiceNavModal: true }, "");
      pushedHistory = true;
    } catch { }

    const handlePopState = () => {
      pushedHistory = false;
      handleCloseMapRef.current();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleCloseMapRef.current();
      }
    };
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("keydown", handleKeyDown);
      if (pushedHistory && window.history.state?.qpVoiceNavModal) {
        try {
          window.history.back();
        } catch { }
      }
    };
  }, [isOpen]);

  // Move marker cleanly along snapped road, evaluate monotonic turns, trim route, and reroute if >45m off polyline
  useEffect(() => {
    if (!isOpen || !effectiveRiderCoords) return;

    if (!hasLoadedInitialRouteRef.current && mapCtrlRef.current) {
      hasLoadedInitialRouteRef.current = true;
      void loadStreetRoute(effectiveRiderCoords, true);
      return;
    }

    const nextHeading = smoothNavHeading(
      prevRiderPosRef.current,
      effectiveRiderCoords,
      bearingRef.current,
      speedKmhRef.current,
      gpsHeadingRef.current
    );
    if (nextHeading !== bearingRef.current) {
      bearingRef.current = nextHeading;
      setBearing(nextHeading);
    }
    prevRiderPosRef.current = effectiveRiderCoords;

    const progress = voiceNavEngine.evaluateRouteProgress(
      effectiveRiderCoords,
      targetCoords,
      targetName,
      routeCoordinates,
      routeSteps,
      trackerRef.current,
      speedKmhRef.current || 24,
      { speak: true }
    );

    const displayPos = progress.offRouteMeters <= 32 ? progress.snappedPos : effectiveRiderCoords;
    smoothlyMoveMarker(displayPos, nextHeading);

    if (progress.arrivedJustNow) {
      triggerHaptic([80, 40, 80]);
    }

    let effectiveEta = progress.etaMinutes;
    let effectiveDistKm = progress.distanceKm;
    const stats = routeStatsRef.current;
    if (stats && stats.totalDistanceKm > 0 && progress.distanceMeters > 45 && routeCoordinates.length < 2) {
      const directInitial = Math.max(0.1, stats.totalDistanceKm);
      const ratio = Math.min(1.15, progress.distanceKm / directInitial);
      effectiveEta = Math.max(1, Math.round(stats.totalDurationMins * ratio));
      effectiveDistKm = Number(Math.max(progress.distanceKm, stats.totalDistanceKm * ratio).toFixed(1));
    }

    setDistanceKm(effectiveDistKm);
    setDistanceMeters(progress.distanceMeters);
    setTurnDistanceMeters(progress.turnDistanceMeters);
    setEtaMinutes(effectiveEta);
    setCurrentManeuver(progress.currentManeuver);
    setCurrentInstruction(progress.instruction);
    setNextTurnText(progress.nextTurnText || "");
    setUpcomingTurns(progress.upcomingSteps);
    setCurrentStreet(progress.streetName || targetAddress);
    setIsArrived(progress.isArrived);
    riderLocationEngine.reportNavEta(effectiveEta, effectiveDistKm);

    const movedSinceRouteDrawM = lastRouteDrawPosRef.current
      ? getDistanceKm(
          lastRouteDrawPosRef.current.lat,
          lastRouteDrawPosRef.current.lng,
          effectiveRiderCoords.lat,
          effectiveRiderCoords.lng
        ) * 1000
      : 999;
    if (routeCoordinates.length >= 2 && movedSinceRouteDrawM >= 3) {
      lastRouteDrawPosRef.current = effectiveRiderCoords;
      drawRouteOnMap(
        progress.remainingCoords.length >= 2 ? progress.remainingCoords : routeCoordinates,
        false,
        progress.completedCoords,
        progress.turnHighlight
      );
    }

    if (routeCoordinates.length >= 2 && !progress.isArrived) {
      const now = Date.now();
      if (progress.offRouteMeters > 45 && now - lastRerouteAtRef.current > 8500) {
        lastRerouteAtRef.current = now;
        setIsRerouting(true);
        const rerouteMsg = language.startsWith("hi")
          ? "नया तेज़ रूट निकाला जा रहा है"
          : "Re-calculating fastest route";
        voiceNavEngine.speak(rerouteMsg, true);
        void loadStreetRoute(effectiveRiderCoords, false).finally(() => {
          setTimeout(() => setIsRerouting(false), 1800);
        });
      }
    }
  }, [
    effectiveRiderCoords?.lat,
    effectiveRiderCoords?.lng,
    isOpen,
    targetCoords,
    targetName,
    targetAddress,
    routeSteps,
    routeCoordinates,
    language,
    smoothlyMoveMarker,
    loadStreetRoute,
    drawRouteOnMap,
  ]);

  const handleToggleTheme = () => {
    triggerHaptic(30);
    const nextTheme = mapTheme === "dark" ? "light" : "dark";
    setMapTheme(nextTheme);
    mapCtrlRef.current?.setLayer(nextTheme === "dark" ? "night" : "roadmap");
  };

  const handleRecenter = () => {
    triggerHaptic(35);
    setIsCameraLocked(true);
    const ctrl = mapCtrlRef.current;
    if (!ctrl) return;
    ctrl.moveCamera({
      center: animatedPosRef.current || currentRiderPos,
      zoom: 17.6,
      tilt: 48,
      heading: bearingRef.current,
      durationMs: 480,
      padding: NAV_CAM_PADDING,
    });
  };

  const handleFitOverview = () => {
    triggerHaptic(30);
    setIsCameraLocked(false);
    if (routeCoordinates.length >= 2) {
      drawRouteOnMap(routeCoordinates, true);
    }
  };

  const handleToggleMute = () => {
    triggerHaptic(25);
    setIsMuted(voiceNavEngine.toggleMute());
  };

  const handleToggleLanguage = () => {
    triggerHaptic(25);
    const nextLang: VoiceLanguage = language.startsWith("hi") ? "en-IN" : "hi-IN";
    setLanguage(nextLang);
    voiceNavEngine.setLanguage(nextLang);
  };

  const handleOpenExternalGeoMap = () => {
    triggerHaptic(35);
    const dest = `${targetCoords.lat},${targetCoords.lng}`;
    const q = encodeURIComponent(targetName || dest);
    window.open(`geo:${dest}?q=${dest}(${q})`, "_blank");
  };

  const renderManeuverIcon = (
    maneuver: ManeuverType = currentManeuver,
    cls: string = "size-6 text-white stroke-[2.6]"
  ) => {
    switch (maneuver) {
      case "turn-right":
        return <CornerUpRight className={cls} />;
      case "turn-left":
        return <CornerUpLeft className={cls} />;
      case "slight-right":
        return <CornerDownRight className={cls} />;
      case "slight-left":
        return <CornerDownLeft className={cls} />;
      case "roundabout":
        return <RotateCw className={cls} />;
      case "u-turn":
        return <RotateCcw className={cls} />;
      case "arrived":
        return <MapPin className={cls} />;
      default:
        return <Navigation className={`${cls} -rotate-45`} />;
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9999] bg-[#F3F5F8] flex flex-col overflow-hidden select-none font-sans">
      {/* 1. BLINKIT FULL-BLEED GOOGLE MAPS CANVAS WITH DEEP GREEN TURN BANNER */}
      <div className="flex-1 relative overflow-hidden">
        {mapError ? (
          <div className="flex h-full w-full items-center justify-center bg-rose-50 px-6 text-center text-xs font-bold text-rose-700">
            {mapError}
          </div>
        ) : (
          <div ref={mapContainerRef} className="w-full h-full z-0" />
        )}

        {/* BLINKIT FLOATING DEEP GREEN (#0C831F) TURN CARD */}
        <div
          className="absolute top-0 inset-x-3 z-20 space-y-1.5 pointer-events-none"
          style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 10px), 40px)" }}
        >
          <div className="pointer-events-auto rounded-2xl bg-[#0C831F] text-white shadow-xl p-3.5 flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              {renderManeuverIcon(currentManeuver)}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-xl font-extrabold tabular-nums">
                  {!hasValidRiderGps
                    ? t("Locating GPS...")
                    : isArrived
                      ? t("Arrived")
                      : turnDistanceMeters >= 1000
                        ? `${(turnDistanceMeters / 1000).toFixed(1)} km`
                        : `${turnDistanceMeters || distanceMeters} m`}
                </span>
                {isRerouting && (
                  <span className="px-2 py-0.5 rounded-full bg-[#F8CB46] text-zinc-950 text-[10px] font-extrabold uppercase">
                    {t("Re-routing")}
                  </span>
                )}
              </div>
              <p className="text-[13px] font-bold text-emerald-50 truncate">
                {currentInstruction || t("Head towards {target}", { target: currentStreet || targetName })}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={t("Back / Close Map")}
              title={t("Know route? Back / Close Map")}
              className="h-9 px-2.5 rounded-full bg-white/15 hover:bg-white/25 flex items-center gap-1 text-white text-xs font-extrabold cursor-pointer shrink-0"
            >
              <ArrowLeft className="size-3.5" />
              <span>{t("Close")}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => upcomingTurns.length > 0 && setShowTurnsList((p) => !p)}
              className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#086217] text-white text-[11px] font-extrabold shadow-md max-w-full cursor-pointer"
            >
              <span className="opacity-80 shrink-0">{t("Then")}</span>
              <span className="truncate">{nextTurnText || targetAddress}</span>
              {upcomingTurns.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 rounded bg-white/20 text-[10px]">
                  {showTurnsList ? t("Hide Steps") : `${upcomingTurns.length} ${t("Turns")}`}
                </span>
              )}
            </button>
          </div>

          {showTurnsList && upcomingTurns.length > 0 && (
            <div className="pointer-events-auto rounded-2xl bg-white/95 backdrop-blur-md border border-zinc-200 shadow-xl p-2.5 space-y-1.5 text-zinc-900 max-h-56 overflow-y-auto">
              {upcomingTurns.map((st, idx) => (
                <div
                  key={st.id || idx}
                  className={`flex items-center justify-between gap-2 text-[11.5px] font-bold px-2.5 py-1.5 rounded-lg ${
                    idx === 0 ? "bg-emerald-50 border border-emerald-200 text-emerald-950" : "bg-zinc-50 text-zinc-900"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-emerald-100/70">
                      {renderManeuverIcon(st.maneuver, "size-3.5 text-[#086217] stroke-[2.4]")}
                    </span>
                    <span className="text-[10px] font-mono font-extrabold text-emerald-700 shrink-0">
                      {idx + 1}.
                    </span>
                    <span className="truncate">
                      {language.startsWith("hi") ? st.instructionHi : st.instructionEn}
                    </span>
                  </div>
                  <span className="text-zinc-500 font-mono shrink-0 tabular-nums">
                    {st.distanceMeters >= 1000 ? `${(st.distanceMeters / 1000).toFixed(1)}km` : `${st.distanceMeters}m`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Left Bottom Speedometer Circle */}
        <div className="absolute left-3.5 bottom-4 z-10 w-14 h-14 rounded-full bg-white border-[3px] border-zinc-900 shadow-lg flex flex-col items-center justify-center pointer-events-none">
          <span className="text-base font-extrabold text-zinc-950 leading-none tabular-nums">
            {speedKmh}
          </span>
          <span className="text-[9px] font-extrabold text-zinc-500 uppercase mt-0.5">
            {t("km/h")}
          </span>
        </div>

        {/* Right Floating Map Controls */}
        <div className="absolute right-3.5 bottom-4 flex flex-col gap-2 z-10">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={isMuted ? t("Unmute Voice") : t("Mute Voice")}
            className="w-11 h-11 rounded-full bg-white shadow-lg border border-zinc-200 flex items-center justify-center text-zinc-900 cursor-pointer"
          >
            {isMuted ? (
              <VolumeX className="size-4.5 text-rose-600" />
            ) : (
              <Volume2 className="size-4.5 text-[#0C831F]" />
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleLanguage}
            className="w-11 h-11 rounded-full bg-white shadow-lg border border-zinc-200 text-xs font-extrabold text-[#0C831F] flex items-center justify-center cursor-pointer"
          >
            {language.startsWith("hi") ? "EN" : "HI"}
          </button>

          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={t("Toggle Map Theme")}
            className="w-11 h-11 rounded-full bg-white shadow-lg border border-zinc-200 flex items-center justify-center text-zinc-800 cursor-pointer"
          >
            {mapTheme === "dark" ? <Sun className="size-4.5" /> : <Moon className="size-4.5" />}
          </button>

          <button
            type="button"
            onClick={handleFitOverview}
            aria-label={t("Overview Route")}
            className="w-11 h-11 rounded-full bg-white shadow-lg border border-zinc-200 flex items-center justify-center text-zinc-900 cursor-pointer"
          >
            <Compass className="size-4.5" />
          </button>

          <button
            type="button"
            onClick={handleRecenter}
            aria-label={t("Recenter")}
            className={`w-11 h-11 rounded-full shadow-lg border flex items-center justify-center cursor-pointer transition-colors ${isCameraLocked
              ? "bg-white border-zinc-200 text-blue-600"
              : "bg-blue-600 border-blue-700 text-white"
              }`}
          >
            <Locate className="size-4.5" />
          </button>
        </div>
      </div>

      {/* 2. BLINKIT WHITE BOTTOM ETA & ACTION SHEET */}
      <div
        className="bg-white rounded-t-[26px] shadow-[0_-6px_28px_rgba(0,0,0,0.08)] p-4 space-y-3 shrink-0 z-30 text-zinc-900"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 14px, 18px)" }}
      >
        <div className="w-10 h-1 rounded-full bg-zinc-200 mx-auto" />

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl font-extrabold text-[#0C831F] tabular-nums">
                {!hasValidRiderGps
                  ? t("GPS...")
                  : isArrived
                    ? t("Arrived")
                    : `${etaMinutes} min`}
              </span>
              <span className="text-sm font-extrabold text-zinc-500 tabular-nums">
                ({distanceMeters > 0 && distanceMeters < 1000 ? `${distanceMeters} m` : `${distanceKm} km`}) ·{" "}
                {formatArrivalClock(etaMinutes)}
              </span>
              {trafficDelayMins > 0 && (
                <span className="text-[11px] font-extrabold text-amber-700 tabular-nums">
                  +{trafficDelayMins}m {t("traffic")}
                </span>
              )}
            </div>
            <p className="text-xs font-extrabold text-zinc-950 truncate mt-0.5">
              {orderNumber ? `${phaseLabel} · ${targetName} (#${orderNumber})` : `${phaseLabel} · ${targetName}`}
            </p>
            <p className="text-[11px] font-semibold text-zinc-500 truncate">
              {targetAddress}
            </p>
            {onArrived && hasValidRiderGps && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] font-bold bg-[#F8F9FB] border-[#DDE5ED] text-[#475467]">
                <ShieldCheck
                  className={`size-3.5 shrink-0 ${distanceMeters <= 150 ? "text-[#05AC5F]" : "text-[#667085]"}`}
                />
                <span className={distanceMeters <= 150 ? "text-[#048A4C]" : ""}>
                  {distanceMeters <= 150
                    ? t("Within 150m geofence · Ready to confirm")
                    : t("{dist} to 150m arrival zone", {
                        dist: distanceMeters >= 1000 ? `${distanceKm} km` : `${distanceMeters} m`,
                      })}
                </span>
              </div>
            )}
          </div>

          {targetPhone && (
            <a
              href={`tel:${targetPhone.replace(/\D/g, "")}`}
              onClick={() => triggerHaptic(35)}
              aria-label={t("Call")}
              className="w-11 h-11 rounded-full bg-[#E8F0FE] text-blue-700 flex items-center justify-center shrink-0"
            >
              <PhoneCall className="size-4.5" />
            </a>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2">
          {onArrived ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-12 px-4 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 text-xs font-extrabold cursor-pointer shrink-0 flex items-center gap-1.5 border border-zinc-200"
              >
                <ArrowLeft className="size-3.5" />
                <span>{t("Close Map")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic([80, 40, 80]);
                  onArrived();
                  onClose();
                }}
                className="flex-1 h-12 rounded-2xl bg-[#0C831F] hover:bg-[#096918] text-white text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-emerald-600/20"
              >
                <span>{t("Reached Location")}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="w-full h-12 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-extrabold cursor-pointer"
            >
              {t("Back / Close Map")}
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenExternalGeoMap}
            className="text-[11px] font-bold text-zinc-400 hover:text-zinc-600 flex items-center justify-center gap-1 cursor-pointer"
          >
            <span>{t("Open in External Map App")}</span>
            <ExternalLink className="size-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
