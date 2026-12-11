import { useEffect, useRef, useState } from "react";
import { Crosshair, ExternalLink, Layers, Moon, Navigation, Sun, ZoomIn, ZoomOut } from "lucide-react";
import { triggerHaptic } from "../../lib/captain-audio";
import { riderLocationEngine } from "../../lib/rider-location-service";
import { useLanguage } from "../../lib/i18n";
import { fetchStreetRoute } from "../../lib/voice-navigation-engine";
import { isGoogleMapsConfigured, loadGoogleMaps } from "../../shared/lib/google-maps-loader";

export type MapCoordinate = {
  lat: number;
  lng: number;
  label?: string;
  sublabel?: string;
};

export type SurgeHotspot = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  bonus: number;
  multiplier: string;
  label: string;
  radiusMeters?: number;
  color?: string;
  demandLevel?: string;
  tag?: string;
  description?: string;
  ordersWaiting?: number;
  ridersOnline?: number;
  distanceKm?: number;
  distanceMeters?: number;
  etaMinutes?: number;
  isCurrentRiderInside?: boolean;
};

export const KASGANJ_SURGE_HOTSPOTS: SurgeHotspot[] = [];

export type LiveDeliveryMapProps = {
  riderLocation?: MapCoordinate | null;
  destinationLocation?: MapCoordinate | null;
  storeLocation?: MapCoordinate | null;
  targetAddressName?: string;
  phase?: "pickup" | "delivery" | "online" | "idle";
  heightClassName?: string;
  showControls?: boolean;
  showSurgePins?: boolean;
  surgeHotspots?: SurgeHotspot[];
  isRapidoTheme?: boolean;
  onOpenNavigation?: () => void;
  onSurgeClick?: (surge: SurgeHotspot) => void;
  activeLayerOverride?: GoogleMapLayerType;
  onLayerChange?: (layer: GoogleMapLayerType) => void;
};

export type GoogleMapLayerType = "roadmap" | "satellite" | "traffic" | "night";

const MAP_TILE_CONFIGS: Record<GoogleMapLayerType, { url: string; subdomains: string[] }> = {
  roadmap: {
    url: "https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}",
    subdomains: ["mt0", "mt1", "mt2", "mt3"],
  },
  night: {
    url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    subdomains: ["a", "b", "c", "d"],
  },
  satellite: {
    url: "https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}",
    subdomains: ["mt0", "mt1", "mt2", "mt3"],
  },
  traffic: {
    url: "https://mt1.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}",
    subdomains: ["mt0", "mt1", "mt2", "mt3"],
  },
};

// Calculate Haversine distance in Kilometres
export function getDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

export function LiveDeliveryMap({
  riderLocation,
  destinationLocation,
  storeLocation,
  targetAddressName,
  phase = "pickup",
  heightClassName = "h-72",
  showControls = true,
  showSurgePins = false,
  surgeHotspots,
  isRapidoTheme = true,
  onOpenNavigation,
  onSurgeClick,
  activeLayerOverride,
  onLayerChange,
}: LiveDeliveryMapProps) {
  const { t } = useLanguage();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapBackendRef = useRef<"google" | "leaflet" | null>(null);
  const googleMapRef = useRef<any>(null);
  const googleTrafficRef = useRef<any>(null);
  const googleOverlaysRef = useRef<any[]>([]);
  const googleRiderMarkerRef = useRef<any>(null);
  const mapInstanceRef = useRef<any>(null);
  const tileLayerRef = useRef<any>(null);
  const markersRef = useRef<{ [key: string]: any }>({});
  const surgeMarkersRef = useRef<{ [key: string]: any }>({});
  const surgeCirclesRef = useRef<{ [key: string]: any }>({});
  const polylineRef = useRef<any>(null);
  const lastRouteCoordsRef = useRef<{ rLat: number; rLng: number; tLat: number; tLng: number } | null>(null);
  const lastFittedPhaseRef = useRef<string | null>(null);
  const hasRealRouteEtaRef = useRef<boolean>(false);

  const [mapReady, setMapReady] = useState(false);
  const [distanceKm, setDistanceKm] = useState<number | null>(null);
  const [etaMins, setEtaMins] = useState<number | null>(null);
  const [internalLayer, setInternalLayer] = useState<GoogleMapLayerType>("traffic");

  const activeLayer = activeLayerOverride || internalLayer;

  // Fallback coordinate only if GPS is completely unavailable before first fix
  const defaultCenter = riderLocation || destinationLocation || storeLocation || { lat: 27.813, lng: 78.647 };

  // Fallback straight-line ETA only until street route ETA arrives
  useEffect(() => {
    const dest = destinationLocation || storeLocation;
    if (riderLocation && dest) {
      if (!hasRealRouteEtaRef.current) {
        const dist = getDistanceKm(
          riderLocation.lat,
          riderLocation.lng,
          dest.lat,
          dest.lng
        );
        setDistanceKm(dist);
        const eta = dist <= 0.05 ? 0 : Math.max(1, Math.round((dist / 24) * 60));
        setEtaMins(eta);
      }
    } else {
      hasRealRouteEtaRef.current = false;
      setDistanceKm(null);
      setEtaMins(null);
    }
  }, [riderLocation, destinationLocation, storeLocation]);

  // Initialize Official Google Maps JS SDK primarily (with automatic Leaflet fallback if offline)
  useEffect(() => {
    let isMounted = true;

    async function initMap() {
      if (typeof window === "undefined" || !mapContainerRef.current) return;

      if (isGoogleMapsConfigured()) {
        try {
          const ok = await loadGoogleMaps();
          const google = (window as any).google;
          if (isMounted && ok && google?.maps?.Map && mapContainerRef.current) {
            const initialCenter = riderLocation || destinationLocation || storeLocation || defaultCenter;
            const gMap = new google.maps.Map(mapContainerRef.current, {
              center: { lat: initialCenter.lat, lng: initialCenter.lng },
              zoom: 15,
              disableDefaultUI: true,
              gestureHandling: "greedy",
              clickableIcons: false,
              streetViewControl: false,
              mapTypeControl: false,
              fullscreenControl: false,
              zoomControl: false,
              styles: [
                { featureType: "poi.business", stylers: [{ visibility: "off" }] },
                { featureType: "transit", elementType: "labels.icon", stylers: [{ visibility: "off" }] },
              ],
            });
            try {
              const tLayer = new google.maps.TrafficLayer();
              tLayer.setMap(gMap);
              googleTrafficRef.current = tLayer;
            } catch {}

            googleMapRef.current = gMap;
            mapBackendRef.current = "google";
            setMapReady(true);

            setTimeout(() => {
              if (isMounted && gMap) google.maps.event.trigger(gMap, "resize");
            }, 150);
            if (typeof ResizeObserver !== "undefined" && mapContainerRef.current) {
              const ro = new ResizeObserver(() => {
                if (isMounted && gMap) google.maps.event.trigger(gMap, "resize");
              });
              ro.observe(mapContainerRef.current);
            }
            return;
          }
        } catch (err) {
          console.warn("[LiveDeliveryMap] Google Maps load fallback:", err);
        }
      }

      const L = (await import("leaflet")).default;
      await import("leaflet/dist/leaflet.css");

      if (!isMounted || !mapContainerRef.current) return;

      if (!mapInstanceRef.current) {
        const initialCenter = riderLocation || destinationLocation || storeLocation || defaultCenter;

        const map = L.map(mapContainerRef.current, {
          center: [initialCenter.lat, initialCenter.lng],
          zoom: 15,
          zoomControl: false,
          attributionControl: false,
        });

        const cfg = MAP_TILE_CONFIGS[activeLayer];
        const tile = L.tileLayer(cfg.url, {
          maxZoom: 20,
          subdomains: cfg.subdomains,
        }).addTo(map);

        tileLayerRef.current = tile;
        mapInstanceRef.current = map;
        mapBackendRef.current = "leaflet";
        setMapReady(true);

        setTimeout(() => {
          if (isMounted && map) map.invalidateSize();
        }, 150);
        setTimeout(() => {
          if (isMounted && map) map.invalidateSize();
        }, 500);

        if (typeof ResizeObserver !== "undefined" && mapContainerRef.current) {
          const ro = new ResizeObserver(() => {
            if (isMounted && map) map.invalidateSize();
          });
          ro.observe(mapContainerRef.current);
        }
      }
    }

    void initMap();

    return () => {
      isMounted = false;
      for (const ov of googleOverlaysRef.current) ov?.setMap?.(null);
      googleOverlaysRef.current = [];
      googleTrafficRef.current?.setMap?.(null);
      googleTrafficRef.current = null;
      googleRiderMarkerRef.current?.setMap?.(null);
      googleRiderMarkerRef.current = null;
      googleMapRef.current = null;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // Update Layer (Google Maps mapTypeId/Traffic OR Leaflet Tile Layer)
  useEffect(() => {
    if (mapBackendRef.current === "google" && googleMapRef.current) {
      const gMap = googleMapRef.current;
      const google = (window as any).google;
      if (activeLayer === "satellite") {
        gMap.setMapTypeId("hybrid");
        googleTrafficRef.current?.setMap?.(null);
      } else {
        gMap.setMapTypeId("roadmap");
        if (google?.maps?.TrafficLayer) {
          if (!googleTrafficRef.current) googleTrafficRef.current = new google.maps.TrafficLayer();
          googleTrafficRef.current.setMap(activeLayer === "traffic" ? gMap : null);
        }
      }
      return;
    }

    if (!mapInstanceRef.current) return;
    void (async () => {
      const L = (await import("leaflet")).default;
      if (tileLayerRef.current) {
        mapInstanceRef.current.removeLayer(tileLayerRef.current);
      }
      const cfg = MAP_TILE_CONFIGS[activeLayer];
      const newTile = L.tileLayer(cfg.url, {
        maxZoom: 20,
        subdomains: cfg.subdomains,
      }).addTo(mapInstanceRef.current);
      tileLayerRef.current = newTile;
    })();
  }, [activeLayer]);

  // Handle Recenter Event from Captain Crosshair Button
  useEffect(() => {
    const handleRecenter = () => {
      if (mapBackendRef.current === "google" && googleMapRef.current && riderLocation?.lat && riderLocation?.lng) {
        googleMapRef.current.panTo({ lat: riderLocation.lat, lng: riderLocation.lng });
        googleMapRef.current.setZoom(17);
        return;
      }
      if (mapInstanceRef.current && riderLocation?.lat && riderLocation?.lng) {
        mapInstanceRef.current.flyTo([riderLocation.lat, riderLocation.lng], 17, {
          animate: true,
          duration: 1.2,
        });
      }
    };
    window.addEventListener("qp:recenter_rider_map", handleRecenter);
    return () => {
      window.removeEventListener("qp:recenter_rider_map", handleRecenter);
    };
  }, [riderLocation?.lat, riderLocation?.lng]);

  // Update Markers, Polyline, and Surge Pins (supports BOTH Official Google Maps SDK & Leaflet)
  useEffect(() => {
    if (!mapReady) return;

    if (mapBackendRef.current === "google" && googleMapRef.current) {
      void (async () => {
        try {
          const google = (window as any).google;
          const gMap = googleMapRef.current;
          if (!google?.maps || !gMap) return;

          for (const ov of googleOverlaysRef.current) ov?.setMap?.(null);
          googleOverlaysRef.current = [];
          const bounds = new google.maps.LatLngBounds();
          let bounded = false;

          if (riderLocation?.lat && riderLocation?.lng) {
            const pos = { lat: riderLocation.lat, lng: riderLocation.lng };
            bounds.extend(pos);
            bounded = true;
            if (googleRiderMarkerRef.current) {
              googleRiderMarkerRef.current.setPosition(pos);
            } else {
              googleRiderMarkerRef.current = new google.maps.Marker({
                map: gMap,
                position: pos,
                title: riderLocation.label || t("You (Captain)"),
                zIndex: 1000,
                icon: {
                  url: `data:image/svg+xml;utf-8,${encodeURIComponent(
                    `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">
                      <circle cx="22" cy="22" r="20" fill="#2563EB" fill-opacity="0.18"/>
                      <circle cx="22" cy="22" r="11" fill="#2563EB" stroke="#FFFFFF" stroke-width="3"/>
                    </svg>`
                  )}`,
                  scaledSize: new google.maps.Size(44, 44),
                  anchor: new google.maps.Point(22, 22),
                },
              });
            }
          }

          if (destinationLocation?.lat && destinationLocation?.lng) {
            const pos = { lat: destinationLocation.lat, lng: destinationLocation.lng };
            bounds.extend(pos);
            bounded = true;
            googleOverlaysRef.current.push(
              new google.maps.Marker({
                map: gMap,
                position: pos,
                title: destinationLocation.label || t("Customer"),
                zIndex: 900,
                icon: {
                  path: google.maps.SymbolPath.CIRCLE,
                  scale: 10,
                  fillColor: "#E11D48",
                  fillOpacity: 1,
                  strokeColor: "#FFFFFF",
                  strokeWeight: 3,
                },
              })
            );
          }

          if (storeLocation?.lat && storeLocation?.lng) {
            const pos = { lat: storeLocation.lat, lng: storeLocation.lng };
            bounds.extend(pos);
            bounded = true;
            googleOverlaysRef.current.push(
              new google.maps.Marker({
                map: gMap,
                position: pos,
                title: storeLocation.label || t("Partner Store"),
                zIndex: 890,
                icon: {
                  path: google.maps.SymbolPath.CIRCLE,
                  scale: 10,
                  fillColor: "#0c831f",
                  fillOpacity: 1,
                  strokeColor: "#FFFFFF",
                  strokeWeight: 3,
                },
              })
            );
          }

          const targetPoint = destinationLocation || storeLocation;
          if (riderLocation && targetPoint) {
            const routeData = await fetchStreetRoute(
              { lat: riderLocation.lat, lng: riderLocation.lng },
              { lat: targetPoint.lat, lng: targetPoint.lng },
              targetAddressName || "Target"
            );
            hasRealRouteEtaRef.current = true;
            setDistanceKm(Number(routeData.totalDistanceKm.toFixed(1)));
            setEtaMins(routeData.totalDurationMins);
            riderLocationEngine.reportNavEta(routeData.totalDurationMins, routeData.totalDistanceKm);
            const pathLatLngs =
              routeData.coordinates.length >= 2
                ? routeData.coordinates.map(([lat, lng]) => ({ lat, lng }))
                : [
                    { lat: riderLocation.lat, lng: riderLocation.lng },
                    { lat: targetPoint.lat, lng: targetPoint.lng },
                  ];
            googleOverlaysRef.current.push(
              new google.maps.Polyline({
                map: gMap,
                path: pathLatLngs,
                geodesic: true,
                strokeColor: "#065F46",
                strokeOpacity: 0.9,
                strokeWeight: 9,
              }),
              new google.maps.Polyline({
                map: gMap,
                path: pathLatLngs,
                geodesic: true,
                strokeColor: "#10B981",
                strokeOpacity: 1,
                strokeWeight: 5.5,
              })
            );
          }

          if (bounded && lastFittedPhaseRef.current !== phase) {
            lastFittedPhaseRef.current = phase;
            if ((destinationLocation || storeLocation) && riderLocation) {
              gMap.fitBounds(bounds, { top: 40, right: 40, bottom: 40, left: 40 });
            } else if (riderLocation) {
              gMap.panTo({ lat: riderLocation.lat, lng: riderLocation.lng });
              gMap.setZoom(15);
            }
          }
        } catch {}
      })();
      return;
    }

    if (!mapInstanceRef.current) return;

    void (async () => {
      try {
        const L = (await import("leaflet")).default;
        const map = mapInstanceRef.current;
        if (!map) return;
        const bounds: [number, number][] = [];

          // 1. Rider Marker: Clean Native Blue GPS Navigation Dot (Matching Rapido / Google Maps reference video)
        if (riderLocation && riderLocation.lat && riderLocation.lng) {
          bounds.push([riderLocation.lat, riderLocation.lng]);

          const riderHtml = `
            <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 52px; height: 52px; pointer-events: none;">
              <!-- Outer Soft Translucent Blue Accuracy Radius Ring -->
              <span style="position: absolute; width: 50px; height: 50px; border-radius: 9999px; background-color: rgba(37, 99, 235, 0.18); border: 1px solid rgba(37, 99, 235, 0.35);"></span>
              <!-- Subtle Accuracy Pulse Ring -->
              <span style="position: absolute; width: 34px; height: 34px; border-radius: 9999px; background-color: rgba(37, 99, 235, 0.24); animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;"></span>
              <!-- Crisp Solid Blue GPS Center Dot with White Halo Border -->
              <div style="position: relative; width: 18px; height: 18px; border-radius: 9999px; background: #2563EB; border: 3px solid #FFFFFF; box-shadow: 0 2px 6px rgba(0,0,0,0.32);"></div>
            </div>
          `;

          const riderIcon = L.divIcon({
            className: "captain-gps-marker",
            html: riderHtml,
            iconSize: [52, 52],
            iconAnchor: [26, 26],
          });

          if (markersRef.current["rider"]) {
            markersRef.current["rider"].setLatLng([riderLocation.lat, riderLocation.lng]);
            markersRef.current["rider"].setIcon(riderIcon);
          } else {
            markersRef.current["rider"] = L.marker([riderLocation.lat, riderLocation.lng], {
              icon: riderIcon,
              zIndexOffset: 1000,
            }).addTo(map);
            markersRef.current["rider"].bindPopup(
              `<b>${riderLocation.label || t("QuickPress Captain")}</b><br/>${t("Live GPS Telemetry Active")}`
            );
          }
        }

        // 2. Destination Marker (Customer Home / Drop)
        if (destinationLocation && destinationLocation.lat && destinationLocation.lng) {
          bounds.push([destinationLocation.lat, destinationLocation.lng]);

          const destIcon = L.divIcon({
            className: "custom-dest-icon",
            html: `
              <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 42px; height: 42px;">
                <div style="position: relative; display: flex; width: 34px; height: 34px; align-items: center; justify-content: center; border-radius: 9999px; background-color: #d97706; color: white; box-shadow: 0 4px 10px rgba(217, 119, 6, 0.4); border: 2.5px solid white; font-size: 16px;">
                 
                </div>
              </div>
            `,
            iconSize: [42, 42],
            iconAnchor: [21, 21],
          });

          if (markersRef.current["dest"]) {
            markersRef.current["dest"].setLatLng([destinationLocation.lat, destinationLocation.lng]);
          } else {
            markersRef.current["dest"] = L.marker([destinationLocation.lat, destinationLocation.lng], {
              icon: destIcon,
            }).addTo(map);
            markersRef.current["dest"].bindPopup(
              `<b>${destinationLocation.label || t("Customer Destination")}</b><br/>${destinationLocation.sublabel || targetAddressName || ""}`
            );
          }
        }

        // 3. Store / Pickup Location Marker
        if (storeLocation && storeLocation.lat && storeLocation.lng) {
          bounds.push([storeLocation.lat, storeLocation.lng]);

          const storeIcon = L.divIcon({
            className: "custom-store-icon",
            html: `
              <div style="position: relative; display: flex; align-items: center; justify-content: center; width: 42px; height: 42px;">
                <div style="position: relative; display: flex; width: 34px; height: 34px; align-items: center; justify-content: center; border-radius: 9999px; background-color: #2563eb; color: white; box-shadow: 0 4px 10px rgba(37, 99, 235, 0.4); border: 2.5px solid white; font-size: 16px;">
                 
                </div>
              </div>
            `,
            iconSize: [42, 42],
            iconAnchor: [21, 21],
          });

          if (markersRef.current["store"]) {
            markersRef.current["store"].setLatLng([storeLocation.lat, storeLocation.lng]);
          } else {
            markersRef.current["store"] = L.marker([storeLocation.lat, storeLocation.lng], {
              icon: storeIcon,
            }).addTo(map);
            markersRef.current["store"].bindPopup(
              `<b>${storeLocation.label || t("Pickup Partner Store")}</b><br/>${storeLocation.sublabel || ""}`
            );
          }
        }

        // 4. Interactive Dynamic Surge Heat Circles & Hotspot Badges
        const activeSurgeList =
          surgeHotspots && surgeHotspots.length > 0 ? surgeHotspots : KASGANJ_SURGE_HOTSPOTS;

        // Clean up stale markers/circles when hotspots update
        const currentActiveIds = new Set(activeSurgeList.map((s) => s.id));
        Object.keys(surgeMarkersRef.current).forEach((k) => {
          if (!currentActiveIds.has(k)) {
            try {
              map.removeLayer(surgeMarkersRef.current[k]);
            } catch {}
            delete surgeMarkersRef.current[k];
          }
        });
        // Clean up any surge circles completely (removes big radius circles)
        Object.keys(surgeCirclesRef.current).forEach((k) => {
          try {
            map.removeLayer(surgeCirclesRef.current[k]);
          } catch {}
          delete surgeCirclesRef.current[k];
        });

        if (!showSurgePins) {
          Object.keys(surgeMarkersRef.current).forEach((k) => {
            try {
              map.removeLayer(surgeMarkersRef.current[k]);
            } catch {}
            delete surgeMarkersRef.current[k];
          });
        }

        if (showSurgePins && phase === "online") {
          activeSurgeList.forEach((surge) => {
            const circleColor =
              surge.color ||
              (surge.bonus >= 25 ? "#EF4444" : surge.bonus >= 20 ? "#F59E0B" : "#10B981");

            // Dynamic Surge Pin Badge with Pulse (Clean hotspot badge without big radius circle)
            if (!surgeMarkersRef.current[surge.id]) {
              const surgeIcon = L.divIcon({
                className: "rapido-surge-badge",
                html: `
                  <div style="position: relative; display: flex; flex-direction: column; align-items: center; cursor: pointer;">
                    <div style="display: flex; align-items: center; gap: 4px; padding: 4px 9px; border-radius: 9999px; background: #FFFFFF; color: ${circleColor}; font-weight: 900; font-size: 11px; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16); border: 2px solid ${circleColor}; white-space: nowrap;">
                      <span>${surge.label}</span>
                    </div>
                    <div style="width: 0; height: 0; border-left: 5px solid transparent; border-right: 5px solid transparent; border-top: 6px solid ${circleColor};"></div>
                    <span style="position: absolute; bottom: -4px; width: 10px; height: 10px; border-radius: 9999px; background: ${circleColor}; opacity: 0.55; animation: ping 1.8s cubic-bezier(0, 0, 0.2, 1) infinite;"></span>
                  </div>
                `,
                iconSize: [110, 36],
                iconAnchor: [55, 36],
              });

              const marker = L.marker([surge.lat, surge.lng], { icon: surgeIcon }).addTo(map);
              marker.on("click", () => {
                triggerHaptic(40);
                if (onSurgeClick) onSurgeClick(surge);
                map.flyTo([surge.lat, surge.lng], 16, { animate: true, duration: 0.8 });
              });
              marker.bindPopup(`
                <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; min-width: 190px; padding: 2px;">
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom: 4px;">
                    <strong style="font-size:12px; color:#09090b;">${surge.name}</strong>
                    <span style="background:${circleColor}; color:#ffffff; font-size:9px; font-weight:800; padding:1px 6px; border-radius:9999px;">${surge.demandLevel || t("HOT")}</span>
                  </div>
                  <div style="font-size:11px; color:#00873D; font-weight:700; margin-bottom:4px;">
                    ${t("{multiplier} Surge Active · +₹{bonus} Extra per Ride", { multiplier: surge.multiplier, bonus: surge.bonus })}
                  </div>
                  <div style="font-size:10px; color:#71717a; border-top:1px solid #f4f4f5; padding-top:4px; display:flex; justify-content:space-between;">
                    <span>${surge.ordersWaiting !== undefined ? t("{count} Orders", { count: surge.ordersWaiting }) : t("High Orders")}</span>
                    <span>${surge.distanceKm !== undefined ? t("{distance} km away", { distance: surge.distanceKm }) : ""}</span>
                  </div>
                </div>
              `);
              surgeMarkersRef.current[surge.id] = marker;
            } else {
              surgeMarkersRef.current[surge.id].setLatLng([surge.lat, surge.lng]);
            }
          });
        }

        // 5. Draw Polyline Route with Real Street Geometry (Throttled & Cached)
        const targetPoint = destinationLocation || storeLocation;
        if (riderLocation && targetPoint) {
          const lastR = lastRouteCoordsRef.current;
          const shouldRefetchRoute =
            !lastR ||
            !polylineRef.current ||
            Math.abs(lastR.rLat - riderLocation.lat) > 0.0008 ||
            Math.abs(lastR.rLng - riderLocation.lng) > 0.0008 ||
            Math.abs(lastR.tLat - targetPoint.lat) > 0.0001 ||
            Math.abs(lastR.tLng - targetPoint.lng) > 0.0001;

          if (shouldRefetchRoute) {
            lastRouteCoordsRef.current = {
              rLat: riderLocation.lat,
              rLng: riderLocation.lng,
              tLat: targetPoint.lat,
              tLng: targetPoint.lng,
            };
            const routeData = await fetchStreetRoute(
              { lat: riderLocation.lat, lng: riderLocation.lng },
              { lat: targetPoint.lat, lng: targetPoint.lng },
              targetAddressName || "Target"
            );
            hasRealRouteEtaRef.current = true;
            setDistanceKm(Number(routeData.totalDistanceKm.toFixed(1)));
            setEtaMins(routeData.totalDurationMins);
            riderLocationEngine.reportNavEta(routeData.totalDurationMins, routeData.totalDistanceKm);
            const polylineCoords: [number, number][] =
              routeData.coordinates.length >= 2
                ? routeData.coordinates
                : [
                    [riderLocation.lat, riderLocation.lng],
                    [targetPoint.lat, targetPoint.lng],
                  ];

            if (polylineRef.current) {
              polylineRef.current.setLatLngs(polylineCoords);
            } else {
              polylineRef.current = L.polyline(polylineCoords, {
                color: "#00C853",
                weight: 5.5,
                opacity: 1,
                lineJoin: "round",
                lineCap: "round",
              }).addTo(map);
            }
          }
        } else if (polylineRef.current) {
          map.removeLayer(polylineRef.current);
          polylineRef.current = null;
          lastRouteCoordsRef.current = null;
        }

        // Auto-Fit Bounds ONLY on phase change or initial load (Zero camera jitter while driving!)
        if (lastFittedPhaseRef.current !== (phase || "default")) {
          lastFittedPhaseRef.current = phase || "default";
          if (bounds.length > 1) {
            map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
          } else if (bounds.length === 1 && !markersRef.current["hasCentered"]) {
            map.setView(bounds[0], 15);
            markersRef.current["hasCentered"] = true;
          }
        }
      } catch (err) {
        // Suppress unmounted map transitions
      }
    })();
  }, [mapReady, riderLocation?.lat, riderLocation?.lng, destinationLocation?.lat, destinationLocation?.lng, storeLocation?.lat, storeLocation?.lng, isRapidoTheme, showSurgePins, surgeHotspots, phase]);

  // Recenter on Rider
  const handleRecenter = () => {
    triggerHaptic(40);
    const focus = riderLocation || destinationLocation || storeLocation || defaultCenter;
    if (mapBackendRef.current === "google" && googleMapRef.current) {
      googleMapRef.current.panTo({ lat: focus.lat, lng: focus.lng });
      googleMapRef.current.setZoom(16);
      return;
    }
    if (!mapInstanceRef.current) return;
    mapInstanceRef.current.flyTo([focus.lat, focus.lng], 16, { animate: true, duration: 1 });
  };

  // Toggle Layer (Roadmap -> Night -> Satellite -> Traffic -> Roadmap)
  const handleToggleLayer = () => {
    triggerHaptic(40);
    const order: GoogleMapLayerType[] = ["roadmap", "night", "satellite", "traffic"];
    const currIdx = order.indexOf(activeLayer);
    const nextLayer = order[(currIdx + 1) % order.length] ?? "roadmap";
    setInternalLayer(nextLayer);
    if (onLayerChange) onLayerChange(nextLayer);
  };

  // Zoom In / Out
  const handleZoomIn = () => {
    triggerHaptic(30);
    if (mapBackendRef.current === "google" && googleMapRef.current) {
      googleMapRef.current.setZoom((googleMapRef.current.getZoom() || 15) + 1);
      return;
    }
    mapInstanceRef.current?.zoomIn();
  };
  const handleZoomOut = () => {
    triggerHaptic(30);
    if (mapBackendRef.current === "google" && googleMapRef.current) {
      googleMapRef.current.setZoom(Math.max(3, (googleMapRef.current.getZoom() || 15) - 1));
      return;
    }
    mapInstanceRef.current?.zoomOut();
  };

  // Trigger In-App GPS Navigation Mode (100% In-App, Zero External App Redirect)
  // Open Turn-by-Turn Road Navigation in Google Maps (Bike/Two-Wheeler Mode)
  const handleOpenGoogleMaps = () => {
    triggerHaptic(40);
    const target = destinationLocation || storeLocation;
    if (!target) return;
    const origin = riderLocation ? `${riderLocation.lat},${riderLocation.lng}` : "";
    const dest = `${target.lat},${target.lng}`;
    const url = origin
      ? `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}&travelmode=two_wheeler`
      : `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=two_wheeler`;
    window.open(url, "_blank");
  };

  const handleStartNavigation = () => {
    triggerHaptic(50);
    if (onOpenNavigation) {
      onOpenNavigation();
    } else {
      handleRecenter();
    }
  };

  return (
    <div className={`relative w-full overflow-hidden bg-slate-100 select-none ${heightClassName}`}>
      {/* Actual Leaflet Container */}
      <div ref={mapContainerRef} className="absolute inset-0 size-full z-0" />

      {/* Floating Telemetry Badge (Top Left - In Trip Phase) */}
      {(phase === "pickup" || phase === "delivery") && (
        <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-2 rounded-2xl bg-white/95 backdrop-blur-md px-3 py-1.5 shadow-lg border border-emerald-200 text-xs text-zinc-900">
            <span className="flex size-2 rounded-full bg-[#00C853] animate-pulse" />
            <span className="font-black text-black">
              {phase === "pickup" ? t("To Pickup") : t("To Customer")}
            </span>
            {distanceKm !== null ? (
              <>
                <span className="text-zinc-400">·</span>
                <span className="font-mono font-black text-black">{t("{distance} km", { distance: distanceKm })}</span>
              </>
            ) : null}
            {etaMins !== null ? (
              <>
                <span className="text-zinc-400">·</span>
                <span className="font-bold text-black">{t("~{mins} mins", { mins: etaMins })}</span>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Floating Map Controls (Right Side - White & Emerald Green) */}
      {showControls ? (
        <div className="absolute top-16 right-3 z-20 flex flex-col gap-2">
          {/* Recenter on Captain */}
          <button
            type="button"
            onClick={handleRecenter}
            className="flex size-10 items-center justify-center rounded-2xl bg-white/95 backdrop-blur-md text-[#00C853] shadow-md border border-emerald-200 hover:bg-emerald-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Recenter on Captain (GPS)")}
          >
            <Crosshair className="size-5" />
          </button>

          {/* Layer Switcher (Roadmap / Night / Satellite / Traffic) */}
          <button
            type="button"
            onClick={handleToggleLayer}
            className="flex size-10 items-center justify-center rounded-2xl bg-white/95 backdrop-blur-md text-zinc-700 shadow-md border border-zinc-200 hover:bg-zinc-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Map View: {layer} (Tap to switch)", { layer: activeLayer })}
          >
            {activeLayer === "night" ? (
              <Moon className="size-4.5 text-indigo-500" />
            ) : activeLayer === "satellite" ? (
              <Layers className="size-4.5 text-[#00C853]" />
            ) : (
              <Sun className="size-4.5 text-amber-500" />
            )}
          </button>

          {/* Zoom controls */}
          <button
            type="button"
            onClick={handleZoomIn}
            className="flex size-10 items-center justify-center rounded-2xl bg-white/95 backdrop-blur-md text-zinc-700 shadow-md border border-zinc-200 hover:bg-zinc-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Zoom in")}
          >
            <ZoomIn className="size-4.5" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            className="flex size-10 items-center justify-center rounded-2xl bg-white/95 backdrop-blur-md text-zinc-700 shadow-md border border-zinc-200 hover:bg-zinc-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Zoom out")}
          >
            <ZoomOut className="size-4.5" />
          </button>
        </div>
      ) : null}

      {/* Action Buttons: Direct Google Maps & In-App Navigation */}
      <div className="absolute bottom-3 right-3 z-10 flex items-center gap-2">
        {destinationLocation || storeLocation ? (
          <button
            type="button"
            onClick={handleOpenGoogleMaps}
            className="flex items-center gap-1.5 rounded-2xl bg-white/95 backdrop-blur-md px-3.5 py-2.5 text-xs font-black text-zinc-900 shadow-xl border border-zinc-300 hover:bg-zinc-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Open Turn-by-Turn Road Navigation in Google Maps")}
          >
            <ExternalLink className="size-4 text-blue-600" />
            <span>{t("Google Maps")}</span>
          </button>
        ) : null}

        {onOpenNavigation ? (
          <button
            type="button"
            onClick={handleStartNavigation}
            className="flex items-center gap-2 rounded-2xl bg-[#00C853] px-4 py-2.5 text-xs font-black text-white shadow-xl shadow-emerald-500/25 hover:bg-[#00B248] active:scale-95 transition-transform cursor-pointer border border-emerald-400"
            title={t("Start In-App Voice Turn-by-Turn GPS Navigation")}
          >
            <Navigation className="size-4 fill-white stroke-none" />
            <span>{t("Turn-by-Turn GPS")}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
