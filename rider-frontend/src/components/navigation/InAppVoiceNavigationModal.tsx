import { useState, useEffect, useRef, useCallback } from "react";
import {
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
  Sun,
  Moon,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  voiceNavEngine,
  fetchStreetRoute,
  calculateBearing,
  distancePointToPolylineMeters,
  getDistanceKm,
  type ManeuverType,
  type NavigationStep,
  type VoiceLanguage,
} from "../../lib/voice-navigation-engine";
import { riderLocationEngine } from "../../lib/rider-location-service";
import { isGoogleMapsConfigured, loadGoogleMaps } from "../../shared/lib/google-maps-loader";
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
  return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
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
  const mapBackendRef = useRef<"google" | "leaflet" | null>(null);
  const googleMapRef = useRef<any>(null);
  const googleRiderMarkerRef = useRef<any>(null);
  const googleDestMarkerRef = useRef<any>(null);
  const googleRoutePolylineRef = useRef<any>(null);
  const googleTrafficLayerRef = useRef<any>(null);

  const leafletMapRef = useRef<any>(null);
  const leafletRiderMarkerRef = useRef<any>(null);
  const leafletDestMarkerRef = useRef<any>(null);
  const leafletCasingRef = useRef<any>(null);
  const leafletPolylineRef = useRef<any>(null);
  const leafletTileRef = useRef<any>(null);

  const prevRiderPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastRerouteAtRef = useRef<number>(0);
  const routeStatsRef = useRef<{
    totalDistanceKm: number;
    totalDurationMins: number;
    trafficDelayMinutes: number;
  } | null>(null);

  const [bearing, setBearing] = useState<number>(0);
  const [mapTheme, setMapTheme] = useState<"light" | "dark">("light");
  const [trafficOn, setTrafficOn] = useState<boolean>(true);
  const [isRerouting, setIsRerouting] = useState<boolean>(false);

  const [isMuted, setIsMuted] = useState(voiceNavEngine.getMuted());
  const [language, setLanguage] = useState<VoiceLanguage>(voiceNavEngine.getLanguage());
  const [currentManeuver, setCurrentManeuver] = useState<ManeuverType>("straight");
  const [currentInstruction, setCurrentInstruction] = useState<string>("");
  const [nextTurnText, setNextTurnText] = useState<string>("");
  const [currentStreet, setCurrentStreet] = useState<string>("");
  const [distanceKm, setDistanceKm] = useState<number>(0);
  const [distanceMeters, setDistanceMeters] = useState<number>(0);
  const [etaMinutes, setEtaMinutes] = useState<number>(2);
  const [trafficDelayMins, setTrafficDelayMins] = useState<number>(0);
  const [isArrived, setIsArrived] = useState<boolean>(false);
  const [speedKmh, setSpeedKmh] = useState<number>(0);

  const [routeSteps, setRouteSteps] = useState<NavigationStep[]>([]);
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>([]);

  const currentRiderPos = riderCoords || { lat: targetCoords.lat, lng: targetCoords.lng };

  // Smooth marker interpolation state
  const animatedPosRef = useRef<{ lat: number; lng: number }>(currentRiderPos);
  const animatedHeadingRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);

  const updateCameraAndMarker = useCallback(
    (pos: { lat: number; lng: number }, heading: number) => {
      if (mapBackendRef.current === "google" && googleMapRef.current) {
        if (googleRiderMarkerRef.current) {
          googleRiderMarkerRef.current.setPosition({ lat: pos.lat, lng: pos.lng });
          const icon = googleRiderMarkerRef.current.getIcon?.();
          if (icon && typeof icon === "object") {
            googleRiderMarkerRef.current.setIcon({ ...icon, rotation: heading });
          }
        }
        return;
      }

      if (leafletRiderMarkerRef.current) {
        leafletRiderMarkerRef.current.setLatLng([pos.lat, pos.lng]);
        const iconEl = leafletRiderMarkerRef.current.getElement?.();
        if (iconEl) {
          const bikeInner = iconEl.querySelector(".nav-captain-bike-inner");
          if (bikeInner) {
            bikeInner.style.transform = `rotate(${heading}deg)`;
          }
        }
      }
    },
    []
  );

  const smoothlyMoveMarker = useCallback(
    (targetPos: { lat: number; lng: number }, targetHeading: number, durationMs = 700) => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      const startPos = { ...animatedPosRef.current };
      const startHeading = animatedHeadingRef.current;
      const startTime = performance.now();

      let diffAngle = (targetHeading - startHeading) % 360;
      if (diffAngle > 180) diffAngle -= 360;
      if (diffAngle < -180) diffAngle += 360;

      const step = (now: number) => {
        const progress = Math.min(1, (now - startTime) / durationMs);
        const ease = 1 - Math.pow(1 - progress, 3);
        const lat = startPos.lat + (targetPos.lat - startPos.lat) * ease;
        const lng = startPos.lng + (targetPos.lng - startPos.lng) * ease;
        const heading = startHeading + diffAngle * ease;

        animatedPosRef.current = { lat, lng };
        animatedHeadingRef.current = heading;
        updateCameraAndMarker({ lat, lng }, heading);

        if (progress < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
        }
      };
      animFrameRef.current = requestAnimationFrame(step);
    },
    [updateCameraAndMarker]
  );

  // Sync live speed & heading from RiderLocationEngine
  useEffect(() => {
    if (!isOpen) return;
    return riderLocationEngine.subscribe((loc) => {
      if (typeof loc.speed === "number" && loc.speed >= 0) {
        setSpeedKmh(Math.round(loc.speed * 3.6));
      } else {
        setSpeedKmh(0);
      }
      if (typeof loc.heading === "number" && loc.heading > 0) {
        setBearing(Math.round(loc.heading));
      }
    });
  }, [isOpen]);

  const drawRouteOnMap = useCallback((coords: [number, number][]) => {
    if (coords.length < 2) return;

    if (mapBackendRef.current === "google" && googleMapRef.current) {
      const g = (window as any).google;
      if (!g?.maps) return;
      if (googleRoutePolylineRef.current) {
        googleRoutePolylineRef.current.setMap(null);
      }
      const path = coords.map(([lat, lng]) => ({ lat, lng }));
      googleRoutePolylineRef.current = new g.maps.Polyline({
        path,
        geodesic: true,
        strokeColor: "#3B82F6",
        strokeOpacity: 1.0,
        strokeWeight: 7,
        map: googleMapRef.current,
      });
      const bounds = new g.maps.LatLngBounds();
      path.forEach((pt) => bounds.extend(pt));
      googleMapRef.current.fitBounds(bounds, { top: 140, bottom: 190, left: 32, right: 32 });
      return;
    }

    if (leafletMapRef.current) {
      import("leaflet").then(({ default: L }) => {
        if (!leafletMapRef.current) return;
        if (leafletCasingRef.current) leafletMapRef.current.removeLayer(leafletCasingRef.current);
        if (leafletPolylineRef.current) leafletMapRef.current.removeLayer(leafletPolylineRef.current);

        leafletCasingRef.current = L.polyline(coords, {
          color: "#1E40AF",
          weight: 10,
          opacity: 0.95,
          lineCap: "round",
          lineJoin: "round",
        }).addTo(leafletMapRef.current);

        leafletPolylineRef.current = L.polyline(coords, {
          color: "#3B82F6",
          weight: 6,
          opacity: 1,
          lineCap: "round",
          lineJoin: "round",
        }).addTo(leafletMapRef.current);

        const bounds = L.latLngBounds(coords);
        leafletMapRef.current.fitBounds(bounds, {
          paddingTopLeft: [30, 150],
          paddingBottomRight: [30, 190],
          maxZoom: 18,
        });
      });
    }
  }, []);

  const loadStreetRoute = useCallback(
    async (origin: { lat: number; lng: number }, announceStart: boolean) => {
      const routeData = await fetchStreetRoute(origin, targetCoords, targetName);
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
          : `Navigation started to ${targetName}. ${routeData.totalDurationMins} minutes via fastest route.`;
        voiceNavEngine.speak(startPrompt, true);
      }

      const progress = voiceNavEngine.evaluateProgress(
        origin,
        targetCoords,
        targetName,
        routeData.steps
      );
      setCurrentManeuver(progress.currentManeuver);
      setCurrentInstruction(progress.instruction);
      setNextTurnText(progress.nextTurnText || "");
      setCurrentStreet(progress.streetName || targetAddress);
      setIsArrived(progress.isArrived);
      drawRouteOnMap(routeData.coordinates);
    },
    [targetCoords, targetName, targetAddress, language, drawRouteOnMap]
  );

  // Initialize Map (Google Maps JS SDK + TrafficLayer priority -> Leaflet fallback)
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;

    async function initMap() {
      if (typeof window === "undefined" || !mapContainerRef.current) return;

      if (isGoogleMapsConfigured()) {
        try {
          const loaded = await loadGoogleMaps();
          const g = (window as any).google;
          if (isMounted && loaded && g?.maps?.Map && mapContainerRef.current) {
            const gMap = new g.maps.Map(mapContainerRef.current, {
              center: { lat: currentRiderPos.lat, lng: currentRiderPos.lng },
              zoom: 17.5,
              tilt: 48,
              heading: bearing,
              disableDefaultUI: true,
              gestureHandling: "greedy",
              clickableIcons: false,
            });
            googleMapRef.current = gMap;
            mapBackendRef.current = "google";

            if (trafficOn) {
              googleTrafficLayerRef.current = new g.maps.TrafficLayer();
              googleTrafficLayerRef.current.setMap(gMap);
            }

            googleRiderMarkerRef.current = new g.maps.Marker({
              map: gMap,
              position: { lat: currentRiderPos.lat, lng: currentRiderPos.lng },
              zIndex: 1000,
              icon: {
                path: g.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                scale: 6.5,
                fillColor: "#10B981",
                fillOpacity: 1,
                strokeColor: "#09090B",
                strokeWeight: 2,
                rotation: bearing,
              },
            });

            googleDestMarkerRef.current = new g.maps.Marker({
              map: gMap,
              position: { lat: targetCoords.lat, lng: targetCoords.lng },
              title: targetName,
              zIndex: 900,
            });

            await loadStreetRoute(currentRiderPos, true);
            return;
          }
        } catch {
          // Fallback to Leaflet below
        }
      }

      const L = (await import("leaflet")).default;
      await import("leaflet/dist/leaflet.css");
      if (!isMounted || !mapContainerRef.current) return;

      if (!leafletMapRef.current) {
        const map = L.map(mapContainerRef.current, {
          center: [currentRiderPos.lat, currentRiderPos.lng],
          zoom: 17,
          zoomControl: false,
          attributionControl: false,
        });
        const tileUrl =
          mapTheme === "dark"
            ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
            : trafficOn
              ? "https://mt1.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}"
              : "https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}";

        const tileOpts: any = tileUrl.includes("mt1.google.com")
          ? { maxZoom: 20, subdomains: ["mt0", "mt1", "mt2", "mt3"] }
          : { maxZoom: 20, subdomains: "abcd" };

        leafletTileRef.current = L.tileLayer(tileUrl, tileOpts).addTo(map);
        leafletMapRef.current = map;
        mapBackendRef.current = "leaflet";

        const riderIcon = L.divIcon({
          className: "custom-qp-nav-rider",
          html: `
            <div style="position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:44px;">
              <div class="nav-captain-bike-inner" style="width:32px;height:32px;border-radius:9999px;background:#09090B;border:2.5px solid #FFFFFF;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,0.35);transform:rotate(${bearing}deg)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="#34D399"><polygon points="12 2 19 21 12 17 5 21 12 2"/></svg>
              </div>
            </div>
          `,
          iconSize: [44, 44],
          iconAnchor: [22, 22],
        });

        const destIcon = L.divIcon({
          className: "custom-qp-nav-dest",
          html: `
            <div style="display:flex;flex-direction:column;align-items:center;">
              <div style="width:28px;height:28px;border-radius:9999px;background:#2563EB;border:3px solid #FFFFFF;box-shadow:0 4px 12px rgba(37,99,235,0.45);"></div>
            </div>
          `,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });

        leafletRiderMarkerRef.current = L.marker([currentRiderPos.lat, currentRiderPos.lng], {
          icon: riderIcon,
          zIndexOffset: 1000,
        }).addTo(map);
        leafletDestMarkerRef.current = L.marker([targetCoords.lat, targetCoords.lng], {
          icon: destIcon,
          zIndexOffset: 900,
        }).addTo(map);

        await loadStreetRoute(currentRiderPos, true);
      }
    }

    void initMap();

    return () => {
      isMounted = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }
      googleMapRef.current = null;
      mapBackendRef.current = null;
    };
  }, [isOpen, targetCoords.lat, targetCoords.lng]);

  // Move marker, evaluate turns, keep traffic-scaled ETA synced, and auto re-route if >40m off polyline
  useEffect(() => {
    if (!isOpen || !riderCoords) return;

    const prevPos = prevRiderPosRef.current;
    let nextHeading = bearing;
    if (prevPos && (prevPos.lat !== riderCoords.lat || prevPos.lng !== riderCoords.lng)) {
      const movedMeters = getDistanceKm(prevPos.lat, prevPos.lng, riderCoords.lat, riderCoords.lng) * 1000;
      if (movedMeters >= 3) {
        const calcB = calculateBearing(prevPos.lat, prevPos.lng, riderCoords.lat, riderCoords.lng);
        if (calcB !== 0) {
          nextHeading = calcB;
          setBearing(calcB);
        }
      }
    }
    prevRiderPosRef.current = riderCoords;
    smoothlyMoveMarker(riderCoords, nextHeading);

    const progress = voiceNavEngine.evaluateProgress(
      riderCoords,
      targetCoords,
      targetName,
      routeSteps
    );

    // Compute traffic-adjusted ETA using real Google Route ratio when available
    let effectiveEta = progress.etaMinutes;
    let effectiveDistKm = progress.distanceKm;
    const stats = routeStatsRef.current;
    if (stats && stats.totalDistanceKm > 0 && progress.distanceMeters > 35) {
      const directInitial = Math.max(0.1, stats.totalDistanceKm);
      const ratio = Math.min(1.15, progress.distanceKm / directInitial);
      effectiveEta = Math.max(1, Math.round(stats.totalDurationMins * ratio));
      effectiveDistKm = Number(Math.max(progress.distanceKm, stats.totalDistanceKm * ratio).toFixed(1));
    }

    setDistanceKm(effectiveDistKm);
    setDistanceMeters(progress.distanceMeters);
    setEtaMinutes(effectiveEta);
    setCurrentManeuver(progress.currentManeuver);
    setCurrentInstruction(progress.instruction);
    setNextTurnText(progress.nextTurnText || "");
    setCurrentStreet(progress.streetName || targetAddress);
    setIsArrived(progress.isArrived);
    riderLocationEngine.reportNavEta(effectiveEta, effectiveDistKm);

    // Off-Route Detection (> 40 meters from active route polyline, throttled to every 10s)
    if (routeCoordinates.length >= 2 && !progress.isArrived) {
      const offRouteMeters = distancePointToPolylineMeters(riderCoords, routeCoordinates);
      const now = Date.now();
      if (offRouteMeters > 40 && now - lastRerouteAtRef.current > 10000) {
        lastRerouteAtRef.current = now;
        setIsRerouting(true);
        const rerouteMsg = language.startsWith("hi")
          ? "Naya route nikala ja raha hai"
          : "Re-calculating fastest route";
        voiceNavEngine.speak(rerouteMsg, true);
        void loadStreetRoute(riderCoords, false).finally(() => {
          setTimeout(() => setIsRerouting(false), 1800);
        });
      }
    }
  }, [
    riderCoords,
    isOpen,
    targetCoords,
    targetName,
    targetAddress,
    routeSteps,
    routeCoordinates,
    bearing,
    language,
    smoothlyMoveMarker,
    loadStreetRoute,
  ]);

  const handleToggleTraffic = async () => {
    triggerHaptic(30);
    const nextTraffic = !trafficOn;
    setTrafficOn(nextTraffic);

    if (mapBackendRef.current === "google" && googleMapRef.current) {
      const g = (window as any).google;
      if (nextTraffic) {
        if (!googleTrafficLayerRef.current && g?.maps) {
          googleTrafficLayerRef.current = new g.maps.TrafficLayer();
        }
        googleTrafficLayerRef.current?.setMap(googleMapRef.current);
      } else {
        googleTrafficLayerRef.current?.setMap(null);
      }
      return;
    }

    if (leafletMapRef.current && leafletTileRef.current) {
      const L = (await import("leaflet")).default;
      leafletMapRef.current.removeLayer(leafletTileRef.current);
      const tileUrl =
        mapTheme === "dark"
          ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          : nextTraffic
            ? "https://mt1.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}"
            : "https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}";
      const opts: any = tileUrl.includes("mt1.google.com")
        ? { maxZoom: 20, subdomains: ["mt0", "mt1", "mt2", "mt3"] }
        : { maxZoom: 20, subdomains: "abcd" };
      leafletTileRef.current = L.tileLayer(tileUrl, opts).addTo(leafletMapRef.current);
      leafletTileRef.current.bringToBack();
    }
  };

  const handleToggleTheme = async () => {
    triggerHaptic(30);
    const nextTheme = mapTheme === "dark" ? "light" : "dark";
    setMapTheme(nextTheme);
    if (mapBackendRef.current === "leaflet" && leafletMapRef.current && leafletTileRef.current) {
      const L = (await import("leaflet")).default;
      leafletMapRef.current.removeLayer(leafletTileRef.current);
      const tileUrl =
        nextTheme === "dark"
          ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          : trafficOn
            ? "https://mt1.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}"
            : "https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}";
      const opts: any = tileUrl.includes("mt1.google.com")
        ? { maxZoom: 20, subdomains: ["mt0", "mt1", "mt2", "mt3"] }
        : { maxZoom: 20, subdomains: "abcd" };
      leafletTileRef.current = L.tileLayer(tileUrl, opts).addTo(leafletMapRef.current);
      leafletTileRef.current.bringToBack();
    }
  };

  const handleRecenter = () => {
    triggerHaptic(35);
    if (mapBackendRef.current === "google" && googleMapRef.current) {
      googleMapRef.current.panTo({ lat: currentRiderPos.lat, lng: currentRiderPos.lng });
      googleMapRef.current.setZoom(17);
      return;
    }
    leafletMapRef.current?.setView([currentRiderPos.lat, currentRiderPos.lng], 18, { animate: true });
  };

  const handleFitOverview = () => {
    triggerHaptic(30);
    if (routeCoordinates.length >= 2) {
      drawRouteOnMap(routeCoordinates);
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

  const handleOpenExternalGoogleMaps = () => {
    triggerHaptic(35);
    const origin = `${currentRiderPos.lat},${currentRiderPos.lng}`;
    const dest = `${targetCoords.lat},${targetCoords.lng}`;
    window.open(
      `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}&travelmode=two_wheeler`,
      "_blank"
    );
  };

  const renderManeuverIcon = (maneuver: ManeuverType = currentManeuver) => {
    const cls = "size-6 text-white stroke-[2.6]";
    switch (maneuver) {
      case "turn-right":
        return <CornerUpRight className={cls} />;
      case "turn-left":
        return <CornerUpLeft className={cls} />;
      case "slight-right":
        return <CornerDownRight className={cls} />;
      case "slight-left":
        return <CornerDownLeft className={cls} />;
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
      {/* 1. BLINKIT FULL-BLEED MAP CANVAS WITH FLOATING DEEP GREEN TURN BANNER */}
      <div className="flex-1 relative overflow-hidden">
        <div ref={mapContainerRef} className="w-full h-full z-0" />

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
                  {distanceMeters > 1000 ? `${distanceKm} km` : `${distanceMeters} m`}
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
              aria-label={t("Close")}
              className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white cursor-pointer shrink-0"
            >
              <X className="size-4.5" />
            </button>
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#086217] text-white text-[11px] font-extrabold shadow-md max-w-full">
            <span className="opacity-80 shrink-0">{t("Then")}</span>
            <span className="truncate">{nextTurnText || targetAddress}</span>
          </div>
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
            className="w-11 h-11 rounded-full bg-white shadow-lg border border-zinc-200 flex items-center justify-center text-blue-600 cursor-pointer"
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
                {isArrived ? t("Arrived") : `${etaMinutes} min`}
              </span>
              <span className="text-sm font-extrabold text-zinc-500 tabular-nums">
                ({distanceKm} km) · {formatArrivalClock(etaMinutes)}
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
            <button
              type="button"
              onClick={() => {
                triggerHaptic([80, 40, 80]);
                onArrived();
                onClose();
              }}
              className="w-full h-12 rounded-2xl bg-[#0C831F] hover:bg-[#096918] text-white text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-emerald-600/20"
            >
              <span>{t("Reached Location")}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="w-full h-12 rounded-2xl bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-extrabold cursor-pointer"
            >
              {t("Close Navigation")}
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenExternalGoogleMaps}
            className="text-[11px] font-bold text-zinc-400 hover:text-zinc-600 flex items-center justify-center gap-1 cursor-pointer"
          >
            <span>{t("Open in Google Maps")}</span>
            <ExternalLink className="size-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
