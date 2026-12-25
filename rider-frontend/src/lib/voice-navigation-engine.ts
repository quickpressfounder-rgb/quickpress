/**
 * QuickPress Zero-Confusion In-App Turn-by-Turn Voice Navigation Engine
 *
 * - Exact backend step coordinates (`startLat`/`startLng`) matched monotonically onto route topology
 * - Route-snapped progress & cumulative road distance tracking (never jumps back to passed turns)
 * - 3-stage milestone voice prompts (Prepare 250m -> Approaching 100m -> Execute Now 40m) with street names
 * - Speed-filtered smoothed bearing (prevents wild spinning at red lights / slow turns)
 * - Multi-layer street routing: Backend Google Routes Proxy -> Public OSRM -> Orthogonal fallback
 */

import { computeRoute, decodePolyline } from "../api/core/maps-api";
import { lerpAngle, snapAndSplitPolyline } from "./maplibre-engine";

export type ManeuverType =
  | "depart"
  | "straight"
  | "turn-left"
  | "turn-right"
  | "slight-left"
  | "slight-right"
  | "u-turn"
  | "roundabout"
  | "arrived";

export type NavigationStep = {
  id: string;
  maneuver: ManeuverType;
  instructionEn: string;
  instructionHi: string;
  distanceMeters: number;
  streetName?: string | undefined;
  coordinate: { lat: number; lng: number };
  /** Matched vertex index along routeCoordinates */
  routePointIdx?: number;
  /** Cumulative road distance (meters) from start of route to this maneuver */
  cumulativeMeters?: number;
};

export type VoiceLanguage = "hi-IN" | "en-IN" | "en-US";

export interface RouteNavigationResult {
  coordinates: [number, number][]; // [lat, lng][]
  steps: NavigationStep[];
  totalDistanceKm: number;
  totalDistanceMeters: number;
  totalDurationMins: number;
  trafficDelayMinutes?: number;
  source: "google" | "osrm" | "synthesized";
}

export type NavigationTrackerState = {
  lastSegIdx: number;
  activeStepIdx: number;
  announced: Record<string, { prepare?: boolean; near?: boolean; execute?: boolean }>;
  arrivedAnnounced: boolean;
};

export function createNavigationTrackerState(): NavigationTrackerState {
  return {
    lastSegIdx: 0,
    activeStepIdx: 0,
    announced: {},
    arrivedAnnounced: false,
  };
}

export type NavigationProgressResult = {
  /** Road-aligned remaining distance to final destination (meters) */
  distanceMeters: number;
  distanceKm: number;
  etaMinutes: number;
  /** Distance along road to the NEXT unpassed turn maneuver (meters) */
  turnDistanceMeters: number;
  currentManeuver: ManeuverType;
  instruction: string;
  instructionHi: string;
  instructionEn: string;
  nextTurnText?: string | undefined;
  nextTurnManeuver?: ManeuverType | undefined;
  isArrived: boolean;
  streetName?: string | undefined;
  turnHighlight: { lat: number; lng: number } | null;
  upcomingSteps: NavigationStep[];
  snappedPos: { lat: number; lng: number };
  completedCoords: [number, number][];
  remainingCoords: [number, number][];
  offRouteMeters: number;
  arrivedJustNow: boolean;
};

class VoiceNavigationEngine {
  private isMuted: boolean = false;
  private currentLanguage: VoiceLanguage = "hi-IN";
  private lastSpokenText: string = "";
  private lastSpokenTime: number = 0;
  private synth: SpeechSynthesis | null = null;
  private chosenVoice: SpeechSynthesisVoice | null = null;

  constructor() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      this.synth = window.speechSynthesis;
      this.initVoices();
      if (this.synth.onvoiceschanged !== undefined) {
        this.synth.onvoiceschanged = () => this.initVoices();
      }
    }
  }

  private initVoices() {
    if (!this.synth) return;
    const voices = this.synth.getVoices();
    if (!voices || voices.length === 0) return;

    if (this.currentLanguage.startsWith("hi")) {
      const hindiVoice = voices.find(
        (v) => v.lang === "hi-IN" || v.name.toLowerCase().includes("hindi") || v.lang.startsWith("hi")
      );
      if (hindiVoice) this.chosenVoice = hindiVoice;
    } else {
      const engVoice = voices.find(
        (v) => v.lang === "en-IN" || v.lang === "en-US" || v.lang.startsWith("en")
      );
      if (engVoice) this.chosenVoice = engVoice;
    }
  }

  public setLanguage(lang: VoiceLanguage) {
    this.currentLanguage = lang;
    this.initVoices();
    const prompt = lang.startsWith("hi") ? "ध्वनि नेविगेशन सक्रिय है" : "Voice navigation active";
    this.speak(prompt, true);
  }

  public getLanguage(): VoiceLanguage {
    return this.currentLanguage;
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (muted) {
      try {
        (window as any)?.QuickPressRiderBridge?.stopNavigationSpeech?.();
      } catch { }
      if (this.synth) {
        this.synth.cancel();
      }
    }
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public toggleMute(): boolean {
    this.setMuted(!this.isMuted);
    return this.isMuted;
  }

  public speak(text: string, force: boolean = false) {
    if (this.isMuted || !text) return;

    const now = Date.now();
    if (!force && text === this.lastSpokenText && now - this.lastSpokenTime < 6500) {
      return;
    }

    this.lastSpokenText = text;
    this.lastSpokenTime = now;

    try {
      const bridge = typeof window !== "undefined" ? (window as any).QuickPressRiderBridge : null;
      if (bridge && typeof bridge.speakNavigation === "function") {
        bridge.speakNavigation(text, this.currentLanguage);
        return;
      }
    } catch { }

    if (!this.synth) return;
    try {
      this.synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.04;
      utterance.pitch = 1.0;
      utterance.lang = this.currentLanguage;
      if (this.chosenVoice) utterance.voice = this.chosenVoice;
      this.synth.speak(utterance);
    } catch { }
  }

  /**
   * Zero-Confusion Route-Snapped Monotonic Progress Tracker
   */
  public evaluateRouteProgress(
    riderPos: { lat: number; lng: number },
    targetPos: { lat: number; lng: number },
    targetName: string,
    routeCoordinates: [number, number][],
    steps: NavigationStep[] = [],
    tracker: NavigationTrackerState = createNavigationTrackerState(),
    avgSpeedKmh: number = 24,
    options?: { speak?: boolean }
  ): NavigationProgressResult {
    const shouldSpeak = options?.speak !== false;
    const straightKm = getDistanceKm(riderPos.lat, riderPos.lng, targetPos.lat, targetPos.lng);
    const straightMeters = Math.round(straightKm * 1000);

    const hasPolyline = routeCoordinates && routeCoordinates.length >= 2;
    const split = hasPolyline
      ? snapAndSplitPolyline(riderPos, routeCoordinates, tracker.lastSegIdx)
      : {
          snapped: { ...riderPos },
          segmentIndex: 0,
          offRouteMeters: 0,
          remainingMeters: straightMeters,
          completedCoords: [[riderPos.lat, riderPos.lng]] as [number, number][],
          remainingCoords: [
            [riderPos.lat, riderPos.lng],
            [targetPos.lat, targetPos.lng],
          ] as [number, number][],
        };

    // Only advance segment index when locked close to route
    if (split.offRouteMeters <= 45 && split.segmentIndex >= tracker.lastSegIdx) {
      tracker.lastSegIdx = split.segmentIndex;
    }

    const distMeters = hasPolyline && split.remainingMeters > 0 ? Math.min(split.remainingMeters, straightMeters * 2.5) : straightMeters;
    const distKm = Number((distMeters / 1000).toFixed(2));
    const etaMinutes = distMeters <= 45 ? 0 : Math.max(1, Math.round((distKm / Math.max(12, avgSpeedKmh)) * 60));

    const totalPolyMeters = hasPolyline ? computePolylineTotalMeters(routeCoordinates) : straightMeters;
    const riderCumMeters = Math.max(0, totalPolyMeters - split.remainingMeters);

    const isHi = this.currentLanguage.startsWith("hi");

    // 1. Arrival detection (< 42 meters direct OR < 35m remaining along final segment)
    if (straightMeters <= 42 || (hasPolyline && split.remainingMeters <= 35 && straightMeters <= 75)) {
      const arrivedJustNow = !tracker.arrivedAnnounced;
      tracker.arrivedAnnounced = true;
      const instructionHi = `आप ${targetName} पर पहुँच गए हैं!`;
      const instructionEn = `You have arrived at ${targetName}!`;
      if (arrivedJustNow && shouldSpeak) {
        this.speak(isHi ? instructionHi : instructionEn, true);
      }
      return {
        distanceMeters: straightMeters,
        distanceKm: distKm,
        etaMinutes: 0,
        turnDistanceMeters: straightMeters,
        currentManeuver: "arrived",
        instruction: isHi ? instructionHi : instructionEn,
        instructionHi,
        instructionEn,
        isArrived: true,
        streetName: targetName,
        turnHighlight: { lat: targetPos.lat, lng: targetPos.lng },
        upcomingSteps: [],
        snappedPos: split.snapped,
        completedCoords: split.completedCoords,
        remainingCoords: split.remainingCoords,
        offRouteMeters: split.offRouteMeters,
        arrivedJustNow,
      };
    }

    // 2. Monotonic Next-Turn Selection along route topology
    let activeIdx = Math.max(0, tracker.activeStepIdx);
    while (activeIdx < steps.length - 1) {
      const st = steps[activeIdx];
      if (!st) break;
      const stPointIdx = st.routePointIdx ?? 0;
      const stCumMeters = st.cumulativeMeters ?? 0;
      const distToStepPt = Math.round(
        getDistanceKm(split.snapped.lat, split.snapped.lng, st.coordinate.lat, st.coordinate.lng) * 1000
      );

      // Advance past initial depart step right away or once rider crosses turn vertex (+14m buffer)
      if (
        (st.maneuver === "depart" && riderCumMeters > 20) ||
        split.segmentIndex > stPointIdx + 1 ||
        riderCumMeters > stCumMeters + 14 ||
        (distToStepPt <= 18 && riderCumMeters >= stCumMeters - 10)
      ) {
        activeIdx++;
      } else {
        break;
      }
    }
    tracker.activeStepIdx = activeIdx;

    const nextStep = steps[activeIdx];
    const followingStep = activeIdx + 1 < steps.length ? steps[activeIdx + 1] : undefined;

    if (nextStep) {
      const cumM = nextStep.cumulativeMeters;
      const directStepM = Math.round(
        getDistanceKm(split.snapped.lat, split.snapped.lng, nextStep.coordinate.lat, nextStep.coordinate.lng) * 1000
      );
      const turnDistM =
        cumM !== undefined && hasPolyline
          ? Math.max(5, Math.round(Math.max(0, cumM - riderCumMeters)))
          : directStepM;

      const street = (nextStep.streetName || targetName).trim();
      const maneuver = nextStep.maneuver;
      const turnHi = getTurnWord(maneuver, true);
      const turnEn = getTurnWord(maneuver, false);

      let instructionHi: string;
      let instructionEn: string;

      const roundedDist = turnDistM >= 200 ? Math.round(turnDistM / 10) * 10 : turnDistM;
      const distLabelHi =
        roundedDist >= 1000 ? `${(roundedDist / 1000).toFixed(1)} कि.मी.` : `${roundedDist} मीटर`;
      const distLabelEn =
        roundedDist >= 1000 ? `${(roundedDist / 1000).toFixed(1)} km` : `${roundedDist} m`;

      if (turnDistM <= 45) {
        instructionHi = nextStep.streetName
          ? `अब ${street} पर ${turnHi}`
          : `अब ${turnHi}`;
        instructionEn = nextStep.streetName
          ? `Turn now: ${turnEn} onto ${street}`
          : `${turnEn} now`;
      } else if (turnDistM <= 150) {
        instructionHi = nextStep.streetName
          ? `${turnDistM} मीटर आगे ${street} पर ${turnHi}`
          : `${turnDistM} मीटर आगे ${turnHi}`;
        instructionEn = nextStep.streetName
          ? `In ${turnDistM}m, ${turnEn} onto ${street}`
          : `In ${turnDistM}m, ${turnEn}`;
      } else {
        instructionHi = nextStep.streetName
          ? `${distLabelHi} सीधे चलें · फिर ${street} पर ${turnHi}`
          : `${distLabelHi} सीधे चलें · फिर ${turnHi}`;
        instructionEn = nextStep.streetName
          ? `Continue ${distLabelEn} · Then ${turnEn} onto ${street}`
          : `Continue ${distLabelEn} · Then ${turnEn}`;
      }

      // Multi-stage audio announcements tracked per step ID (never repeats, never misses a turn)
      const flags = (tracker.announced[nextStep.id] = tracker.announced[nextStep.id] || {});
      if (turnDistM <= 45 && !flags.execute) {
        flags.execute = true;
        flags.near = true;
        flags.prepare = true;
        if (shouldSpeak) this.speak(isHi ? instructionHi : instructionEn, true);
      } else if (turnDistM > 55 && turnDistM <= 140 && !flags.near) {
        flags.near = true;
        flags.prepare = true;
        if (shouldSpeak) this.speak(isHi ? instructionHi : instructionEn, false);
      } else if (turnDistM > 160 && turnDistM <= 340 && !flags.prepare) {
        flags.prepare = true;
        const prepHi = nextStep.streetName
          ? `300 मीटर आगे ${street} पर ${turnHi}`
          : `300 मीटर आगे ${turnHi}`;
        const prepEn = nextStep.streetName
          ? `In 300 meters, ${turnEn} onto ${street}`
          : `In 300 meters, ${turnEn}`;
        if (shouldSpeak) this.speak(isHi ? prepHi : prepEn, false);
      }

      const nextTurnDistDelta =
        followingStep && followingStep.cumulativeMeters !== undefined && cumM !== undefined
          ? Math.max(20, Math.round(followingStep.cumulativeMeters - cumM))
          : followingStep?.distanceMeters;

      const nextTurnText = followingStep
        ? isHi
          ? `${followingStep.instructionHi}${nextTurnDistDelta ? ` (${nextTurnDistDelta}m)` : ""}`
          : `${followingStep.instructionEn}${nextTurnDistDelta ? ` (${nextTurnDistDelta}m)` : ""}`
        : undefined;

      return {
        distanceMeters: distMeters,
        distanceKm: distKm,
        etaMinutes,
        turnDistanceMeters: turnDistM,
        currentManeuver: turnDistM > 220 ? "straight" : maneuver,
        instruction: isHi ? instructionHi : instructionEn,
        instructionHi,
        instructionEn,
        nextTurnText,
        nextTurnManeuver: followingStep?.maneuver,
        isArrived: false,
        streetName: nextStep.streetName || targetName,
        turnHighlight: nextStep.coordinate,
        upcomingSteps: steps.slice(activeIdx, activeIdx + 4),
        snappedPos: split.snapped,
        completedCoords: split.completedCoords,
        remainingCoords: split.remainingCoords,
        offRouteMeters: split.offRouteMeters,
        arrivedJustNow: false,
      };
    }

    // Fallback straight final leg
    const fallbackHi = `${targetName} की तरफ ${distMeters > 1000 ? `${distKm} कि.मी.` : `${distMeters} मीटर`} सीधे चलें`;
    const fallbackEn = `Continue ${distMeters > 1000 ? `${distKm} km` : `${distMeters} m`} toward ${targetName}`;
    return {
      distanceMeters: distMeters,
      distanceKm: distKm,
      etaMinutes,
      turnDistanceMeters: distMeters,
      currentManeuver: "straight",
      instruction: isHi ? fallbackHi : fallbackEn,
      instructionHi: fallbackHi,
      instructionEn: fallbackEn,
      isArrived: false,
      streetName: targetName,
      turnHighlight: { lat: targetPos.lat, lng: targetPos.lng },
      upcomingSteps: [],
      snappedPos: split.snapped,
      completedCoords: split.completedCoords,
      remainingCoords: split.remainingCoords,
      offRouteMeters: split.offRouteMeters,
      arrivedJustNow: false,
    };
  }

  /** Backward-compatible helper wrapper */
  public evaluateProgress(
    riderPos: { lat: number; lng: number },
    targetPos: { lat: number; lng: number },
    targetName: string,
    steps: NavigationStep[] = []
  ) {
    return this.evaluateRouteProgress(riderPos, targetPos, targetName, [], steps);
  }
}

function getTurnWord(maneuver: ManeuverType, isHindi: boolean): string {
  switch (maneuver) {
    case "turn-left":
      return isHindi ? "बाएँ मुड़ें" : "Turn Left";
    case "turn-right":
      return isHindi ? "दाएँ मुड़ें" : "Turn Right";
    case "slight-left":
      return isHindi ? "हल्का बाएँ रहें" : "Keep Left";
    case "slight-right":
      return isHindi ? "हल्का दाएँ रहें" : "Keep Right";
    case "u-turn":
      return isHindi ? "यू-टर्न लें" : "Make a U-Turn";
    case "roundabout":
      return isHindi ? "गोल चक्कर से निकलें" : "Take roundabout exit";
    case "arrived":
      return isHindi ? "गंतव्य पर पहुँच गए" : "Arrived";
    case "depart":
    case "straight":
    default:
      return isHindi ? "सीधे चलें" : "Continue straight";
  }
}

function computePolylineTotalMeters(coords: [number, number][]): number {
  let total = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i]!;
    const b = coords[i + 1]!;
    total += getDistanceKm(a[0], a[1], b[0], b[1]) * 1000;
  }
  return Math.round(total);
}

/**
 * Snap steps monotonically onto decoded polyline vertices and assign cumulative road distances.
 */
function attachRouteTopology(
  coordinates: [number, number][],
  steps: NavigationStep[]
): NavigationStep[] {
  if (!coordinates || coordinates.length < 2 || steps.length === 0) return steps;

  const cumDist: number[] = [0];
  for (let i = 1; i < coordinates.length; i++) {
    const prev = coordinates[i - 1]!;
    const curr = coordinates[i]!;
    const segM = getDistanceKm(prev[0], prev[1], curr[0], curr[1]) * 1000;
    cumDist.push(cumDist[i - 1]! + segM);
  }

  let searchMinIdx = 0;
  return steps
    .map((st) => {
      let bestIdx = searchMinIdx;
      let bestDist = Infinity;
      for (let i = searchMinIdx; i < coordinates.length; i++) {
        const pt = coordinates[i]!;
        const d = getDistanceKm(st.coordinate.lat, st.coordinate.lng, pt[0], pt[1]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      searchMinIdx = bestIdx;
      return {
        ...st,
        routePointIdx: bestIdx,
        cumulativeMeters: Math.round(cumDist[bestIdx] ?? 0),
      };
    })
    .filter((st, idx, arr) => st.maneuver === "arrived" || idx === arr.length - 1 || st.distanceMeters > 6);
}

/**
 * Speed-filtered compass smoothing so stationary bikes never spin the 3D map wildly.
 */
export function smoothNavHeading(
  prevPos: { lat: number; lng: number } | null,
  nextPos: { lat: number; lng: number },
  currentHeading: number,
  speedKmh?: number | null,
  gpsHeading?: number | null
): number {
  const spd = typeof speedKmh === "number" && Number.isFinite(speedKmh) ? speedKmh : null;
  if (spd !== null && spd < 3.0) {
    return currentHeading;
  }
  if (typeof gpsHeading === "number" && Number.isFinite(gpsHeading) && gpsHeading > 0 && (spd === null || spd >= 4.0)) {
    return Math.round(lerpAngle(currentHeading, gpsHeading, 0.45));
  }
  if (!prevPos) return currentHeading;
  const movedMeters = getDistanceKm(prevPos.lat, prevPos.lng, nextPos.lat, nextPos.lng) * 1000;
  if (movedMeters < 5) return currentHeading;
  const rawBearing = calculateBearing(prevPos.lat, prevPos.lng, nextPos.lat, nextPos.lng);
  return Math.round(lerpAngle(currentHeading, rawBearing, 0.48));
}

export async function fetchStreetRoute(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  targetName: string = "Destination"
): Promise<RouteNavigationResult> {
  const straightDistKm = getDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng);
  const straightDistM = Math.round(straightDistKm * 1000);

  // 1. Backend Google Routes Proxy (now returns exact turn startLat/startLng & streetName)
  try {
    const googleRes = await computeRoute(
      { latitude: origin.lat, longitude: origin.lng },
      { latitude: destination.lat, longitude: destination.lng },
      "TWO_WHEELER"
    );

    if (googleRes && googleRes.polyline) {
      const decoded = decodePolyline(googleRes.polyline);
      if (decoded && decoded.length > 2) {
        const coords: [number, number][] = decoded.map((p) => [p.latitude, p.longitude]);
        const stepsRaw: NavigationStep[] = (googleRes.steps || []).map((st, idx) => {
          const maneuver = parseManeuver(st.maneuver);
          const hasExactCoord =
            typeof st.startLat === "number" &&
            typeof st.startLng === "number" &&
            Number.isFinite(st.startLat) &&
            Number.isFinite(st.startLng);
          const fallbackPt =
            coords[Math.min(coords.length - 1, Math.round((idx / Math.max(1, googleRes.steps.length)) * coords.length))] ?? [
              origin.lat,
              origin.lng,
            ];
          const streetName = st.streetName || extractStreetFromInstruction(st.instruction);
          return {
            id: `google_step_${idx}`,
            maneuver,
            instructionEn: st.instruction || "Proceed along route",
            instructionHi: translateInstructionToHindi(st.instruction || "", maneuver, streetName),
            distanceMeters: st.distanceMeters || 80,
            streetName,
            coordinate: hasExactCoord
              ? { lat: st.startLat as number, lng: st.startLng as number }
              : { lat: fallbackPt[0], lng: fallbackPt[1] },
          };
        });

        const baseSteps = stepsRaw.length > 0 ? stepsRaw : generateFallbackSteps(origin, destination, targetName, coords);
        return {
          coordinates: coords,
          steps: attachRouteTopology(coords, baseSteps),
          totalDistanceKm: googleRes.distanceKm || straightDistKm,
          totalDistanceMeters: googleRes.distanceMeters || straightDistM,
          totalDurationMins: googleRes.etaMinutes || Math.max(1, Math.round((straightDistKm / 24) * 60)),
          trafficDelayMinutes: googleRes.trafficDelayMinutes || 0,
          source: "google",
        };
      }
    }
  } catch {
    // Fallback cleanly to OSRM
  }

  // 2. Public OSRM Street Routing
  try {
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson&steps=true`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4500);

    const osrmRes = await fetch(osrmUrl, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (osrmRes.ok) {
      const data = await osrmRes.json();
      if (data.code === "Ok" && data.routes && data.routes.length > 0) {
        const r = data.routes[0];
        const rawCoords: [number, number][] = r.geometry.coordinates;
        const coords: [number, number][] = rawCoords.map(([lng, lat]) => [lat, lng]);

        const steps: NavigationStep[] = [];
        const leg = r.legs?.[0];
        if (leg && leg.steps) {
          leg.steps.forEach((st: any, idx: number) => {
            const mType = parseOsrmManeuver(st.maneuver?.type, st.maneuver?.modifier);
            const street = String(st.name || "").trim();
            const stepLoc = st.maneuver?.location;
            const fallbackCoord = coords[0] ?? [origin.lat, origin.lng];
            steps.push({
              id: `osrm_step_${idx}`,
              maneuver: mType,
              instructionEn: buildEnglishStep(mType, street || "road", Math.round(st.distance)),
              instructionHi: buildHindiStep(mType, street || "road", Math.round(st.distance)),
              distanceMeters: Math.round(st.distance),
              streetName: street || undefined,
              coordinate: stepLoc ? { lat: stepLoc[1], lng: stepLoc[0] } : { lat: fallbackCoord[0], lng: fallbackCoord[1] },
            });
          });
        }

        const baseSteps = steps.length > 0 ? steps : generateFallbackSteps(origin, destination, targetName, coords);
        return {
          coordinates: coords,
          steps: attachRouteTopology(coords, baseSteps),
          totalDistanceKm: Number((r.distance / 1000).toFixed(2)),
          totalDistanceMeters: Math.round(r.distance),
          totalDurationMins: Math.max(1, Math.round(r.duration / 60)),
          source: "osrm",
        };
      }
    }
  } catch { }

  // 3. Offline Fallback Grid
  const synthCoords = synthesizeStreetGeometry(origin, destination);
  const synthSteps = attachRouteTopology(synthCoords, generateFallbackSteps(origin, destination, targetName, synthCoords));

  return {
    coordinates: synthCoords,
    steps: synthSteps,
    totalDistanceKm: Number((straightDistKm * 1.25).toFixed(2)),
    totalDistanceMeters: Math.round(straightDistM * 1.25),
    totalDurationMins: Math.max(2, Math.round(((straightDistKm * 1.25) / 22) * 60)),
    source: "synthesized",
  };
}

function extractStreetFromInstruction(instruction: string = ""): string {
  const clean = instruction.trim();
  for (const sep of [" onto ", " on ", " toward ", " towards "]) {
    const idx = clean.toLowerCase().indexOf(sep);
    if (idx !== -1) {
      return clean.slice(idx + sep.length).split("\n")[0]?.trim() || "";
    }
  }
  return "";
}

function synthesizeStreetGeometry(
  start: { lat: number; lng: number },
  end: { lat: number; lng: number }
): [number, number][] {
  const points: [number, number][] = [[start.lat, start.lng]];
  const dLat = end.lat - start.lat;
  const dLng = end.lng - start.lng;
  points.push([start.lat + dLat * 0.28, start.lng + dLng * 0.05]);
  points.push([start.lat + dLat * 0.35, start.lng + dLng * 0.42]);
  points.push([start.lat + dLat * 0.68, start.lng + dLng * 0.48]);
  points.push([start.lat + dLat * 0.72, start.lng + dLng * 0.82]);
  points.push([start.lat + dLat * 0.92, start.lng + dLng * 0.94]);
  points.push([end.lat, end.lng]);
  return points;
}

function generateFallbackSteps(
  start: { lat: number; lng: number },
  end: { lat: number; lng: number },
  targetName: string,
  coords: [number, number][]
): NavigationStep[] {
  const totalM = Math.round(getDistanceKm(start.lat, start.lng, end.lat, end.lng) * 1000);
  const midPt = coords[Math.floor(coords.length / 2)] || [
    (start.lat + end.lat) / 2,
    (start.lng + end.lng) / 2,
  ];
  return [
    {
      id: "step_start",
      maneuver: "depart",
      instructionEn: `Head towards ${targetName}`,
      instructionHi: `${targetName} की तरफ चलें`,
      distanceMeters: Math.min(250, Math.round(totalM * 0.3)),
      streetName: "Main Road",
      coordinate: { lat: start.lat, lng: start.lng },
    },
    {
      id: "step_turn",
      maneuver: "turn-right",
      instructionEn: `Turn towards ${targetName}`,
      instructionHi: `${targetName} की तरफ मुड़ें`,
      distanceMeters: Math.round(totalM * 0.5),
      streetName: targetName,
      coordinate: { lat: midPt[0], lng: midPt[1] },
    },
    {
      id: "step_dest",
      maneuver: "arrived",
      instructionEn: `Arriving at ${targetName}`,
      instructionHi: `आप ${targetName} पर पहुँचने वाले हैं`,
      distanceMeters: 40,
      streetName: targetName,
      coordinate: { lat: end.lat, lng: end.lng },
    },
  ];
}

function parseManeuver(raw: string = ""): ManeuverType {
  const m = raw.toLowerCase();
  if (m.includes("u-turn") || m.includes("uturn")) return "u-turn";
  if (m.includes("roundabout") || m.includes("rotary")) return "roundabout";
  if (m.includes("left")) return m.includes("slight") || m.includes("keep") ? "slight-left" : "turn-left";
  if (m.includes("right")) return m.includes("slight") || m.includes("keep") ? "slight-right" : "turn-right";
  if (m.includes("arrive")) return "arrived";
  if (m.includes("depart")) return "depart";
  return "straight";
}

function parseOsrmManeuver(type: string = "", modifier: string = ""): ManeuverType {
  const t = (type || "").toLowerCase();
  const m = (modifier || "").toLowerCase();
  if (t === "arrive") return "arrived";
  if (t === "depart") return "depart";
  if (t === "roundabout" || t === "rotary") return "roundabout";
  if (m.includes("u-turn") || m.includes("uturn")) return "u-turn";
  if (m.includes("left")) return m.includes("slight") ? "slight-left" : "turn-left";
  if (m.includes("right")) return m.includes("slight") ? "slight-right" : "turn-right";
  return "straight";
}

function buildEnglishStep(mType: ManeuverType, street: string, dist: number): string {
  switch (mType) {
    case "turn-left":
      return `Turn left onto ${street}`;
    case "turn-right":
      return `Turn right onto ${street}`;
    case "slight-left":
      return `Keep left onto ${street}`;
    case "slight-right":
      return `Keep right onto ${street}`;
    case "roundabout":
      return `Enter roundabout and exit onto ${street}`;
    case "arrived":
      return `Arrive at ${street}`;
    default:
      return `Continue on ${street} (${dist} m)`;
  }
}

function buildHindiStep(mType: ManeuverType, street: string, dist: number): string {
  switch (mType) {
    case "turn-left":
      return `${street} पर बाएँ मुड़ें`;
    case "turn-right":
      return `${street} पर दाएँ मुड़ें`;
    case "slight-left":
      return `${street} पर हल्का बाएँ रहें`;
    case "slight-right":
      return `${street} पर हल्का दाएँ रहें`;
    case "roundabout":
      return `गोल चक्कर से ${street} पर निकलें`;
    case "arrived":
      return `${street} पर पहुँच गए हैं`;
    default:
      return `${street} पर ${dist} मीटर सीधे चलें`;
  }
}

function translateInstructionToHindi(en: string, mType: ManeuverType, streetName?: string): string {
  const street = (streetName || "").trim();
  const suffix = street ? `${street} पर ` : "";
  if (mType === "turn-left") return `${suffix}बाएँ मुड़ें`;
  if (mType === "turn-right") return `${suffix}दाएँ मुड़ें`;
  if (mType === "slight-left") return `${suffix}हल्का बाएँ रहें`;
  if (mType === "slight-right") return `${suffix}हल्का दाएँ रहें`;
  if (mType === "u-turn") return `${suffix}यू-टर्न लें`;
  if (mType === "roundabout") return `गोल चक्कर से ${street || "आगे"} निकलें`;
  if (mType === "arrived") return "गंतव्य पर पहुँच गए हैं";
  return street ? `${street} पर सीधे चलें` : (en || "सीधे चलते रहें");
}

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
  return Number((R * c).toFixed(2));
}

export function calculateBearing(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);
}

export function distancePointToPolylineMeters(
  point: { lat: number; lng: number },
  polyline: [number, number][]
): number {
  if (!polyline || polyline.length === 0) return 0;
  return snapAndSplitPolyline(point, polyline, 0).offRouteMeters;
}

export const voiceNavEngine = new VoiceNavigationEngine();
