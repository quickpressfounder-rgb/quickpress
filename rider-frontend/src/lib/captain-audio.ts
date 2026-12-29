/**
 * Web Audio API synthesized sounds, speech alerts & haptic feedback for Delivery Captains.
 * 100% offline & client-synthesized — zero audio file latency or external network dependencies!
 */

let activeAudioCtx: AudioContext | null = null;
let activeSirenOsc1: OscillatorNode | null = null;
let activeSirenOsc2: OscillatorNode | null = null;
let activeSirenInterval: any = null;

const AUDIO_MUTED_KEY = "qp_captain_audio_muted";
const AUDIO_LANG_KEY = "qp_captain_audio_lang";

/** Check if audio alerts are muted by user */
export function isAudioMuted(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(AUDIO_MUTED_KEY) === "1";
}

/** Set audio mute state */
export function setAudioMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(AUDIO_MUTED_KEY, muted ? "1" : "0");
  if (muted) {
    stopOrderAlertSound();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }
}

/** Toggle audio mute state and return new state */
export function toggleAudioMuted(): boolean {
  const current = isAudioMuted();
  const next = !current;
  setAudioMuted(next);
  triggerHaptic(next ? [80] : [80, 40, 100]);
  if (!next) {
    speakText("ऑडियो सक्रिय है", true);
  }
  return next;
}

/** Get preferred audio language */
export function getAudioLanguage(): "hi-IN" | "en-IN" {
  if (typeof window === "undefined") return "hi-IN";
  const stored = window.localStorage.getItem(AUDIO_LANG_KEY);
  return stored === "en-IN" ? "en-IN" : "hi-IN";
}

/** Set preferred audio language */
export function setAudioLanguage(lang: "hi-IN" | "en-IN"): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(AUDIO_LANG_KEY, lang);
}

// Cached Blob URL for synthesized on-the-road radar siren WAV
let cachedBellWavUrl: string | null = null;

function sampleRiderBlinkitSiren(t: number): number {
  let val = 0;
  // Dual-pulse alternating urgent dispatch horn: 0.00-0.19s (F#5/C#6), 0.22-0.41s (A#5/F6)
  const pulses: ReadonlyArray<[number, number, number, number]> = [
    [0.0, 0.19, 739.99, 1108.73],
    [0.22, 0.41, 932.33, 1396.91],
  ];
  for (const [s, e, f1, f2] of pulses) {
    if (t >= s && t < e) {
      const dt = t - s;
      const dur = e - s;
      const fade = Math.min(1.0, dt / 0.006) * Math.min(1.0, (dur - dt) / 0.012);
      const w1 =
        Math.sin(2 * Math.PI * f1 * dt) * 0.55 +
        Math.sin(2 * Math.PI * f1 * 2.0 * dt) * 0.28 +
        Math.sin(2 * Math.PI * f1 * 3.0 * dt) * 0.15;
      const w2 =
        Math.sin(2 * Math.PI * f2 * dt) * 0.5 +
        Math.sin(2 * Math.PI * f2 * 2.0 * dt) * 0.24;
      val += (w1 + w2) * fade;
    }
  }
  // Rapid double radar chirp (1480 -> 2637 Hz)
  for (const [s, e] of [
    [0.5, 0.62],
    [0.66, 0.8],
  ] as const) {
    if (t >= s && t < e) {
      const dt = t - s;
      const dur = e - s;
      const fade = Math.min(1.0, dt / 0.004) * Math.min(1.0, (dur - dt) / 0.015);
      const frac = dt / dur;
      const f0 = 1480.0;
      const f1 = 2637.0;
      const p = 2 * Math.PI * (f0 * dt + 0.5 * (f1 - f0) * dt * frac);
      val += (Math.sin(p) * 0.72 + Math.sin(2 * p) * 0.28) * fade;
    }
  }
  // Final fleet attention beep (0.88-1.00s @ 2093Hz + 3136Hz)
  if (t >= 0.88 && t < 1.0) {
    const dt = t - 0.88;
    const fade = Math.min(1.0, dt / 0.004) * Math.exp(-dt * 7.0);
    val += (Math.sin(2 * Math.PI * 2093.0 * dt) * 0.65 + Math.sin(2 * Math.PI * 3135.96 * dt) * 0.35) * fade;
  }
  return Math.tanh(val * 2.5) * 0.97;
}

function getBellChimeUrl(): string {
  if (cachedBellWavUrl) return cachedBellWavUrl;
  try {
    const sampleRate = 22050;
    const duration = 1.35;
    const numSamples = Math.floor(sampleRate * duration);
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true); // 16-bit
    writeStr(36, "data");
    view.setUint32(40, numSamples * 2, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const intSample = Math.max(-1, Math.min(1, sampleRiderBlinkitSiren(i / sampleRate))) * 32767;
      view.setInt16(offset, intSample, true);
      offset += 2;
    }

    const blob = new Blob([buffer], { type: "audio/wav" });
    cachedBellWavUrl = URL.createObjectURL(blob);
    return cachedBellWavUrl;
  } catch {
    return "";
  }
}

let isGlobalUnlockerInstalled = false;

/** Installs global one-shot interaction listeners on window to warm up audio on first touch */
export function installGlobalAudioUnlocker(): void {
  if (typeof window === "undefined" || isGlobalUnlockerInstalled) return;
  isGlobalUnlockerInstalled = true;

  const onUserInteraction = () => {
    unlockAudioContext();
    window.removeEventListener("pointerdown", onUserInteraction);
    window.removeEventListener("touchstart", onUserInteraction);
    window.removeEventListener("click", onUserInteraction);
    window.removeEventListener("keydown", onUserInteraction);
  };

  window.addEventListener("pointerdown", onUserInteraction, { passive: true });
  window.addEventListener("touchstart", onUserInteraction, { passive: true });
  window.addEventListener("click", onUserInteraction, { passive: true });
  window.addEventListener("keydown", onUserInteraction, { passive: true });
}

export function unlockAudioContext(): void {
  if (typeof window === "undefined") return;
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume();
    }
  } catch {
    /* ignore */
  }

  // Pre-instantiate and prime HTML5 Audio element
  try {
    if (!activeBellAudio) {
      const url = getBellChimeUrl();
      if (url) {
        activeBellAudio = new Audio(url);
        activeBellAudio.preload = "auto";
        activeBellAudio.volume = 1.0;
      }
    }
  } catch {
    /* ignore */
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!activeAudioCtx || activeAudioCtx.state === "closed") {
      activeAudioCtx = new AudioCtx();
    }
    if (activeAudioCtx.state === "suspended") {
      void activeAudioCtx.resume();
    }
    return activeAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Trigger bike phone vibration (if supported by device)
 */
export function triggerHaptic(pattern: number | number[] = [100, 50, 100]) {
  if (typeof window !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      /* ignore */
    }
  }
}

let activeBellInterval: any = null;
let activeBellSafetyTimeout: ReturnType<typeof setTimeout> | null = null;
let activeBellAudio: HTMLAudioElement | null = null;
let masterBellGainNode: GainNode | null = null;
let liveBellOscillators: OscillatorNode[] = [];

// High-Urgency Dispatch Radar Pulse & Accelerating Siren (On-The-Road Pro Rider)
function playCaptainRadarSiren(ctx: AudioContext) {
  if (!ctx || ctx.state === "closed") return;
  if (ctx.state === "suspended") {
    void ctx.resume();
  }
  const now = ctx.currentTime;

  // Master Gain Node for instant 0.01s cutoff
  if (!masterBellGainNode) {
    try {
      masterBellGainNode = ctx.createGain();
      masterBellGainNode.gain.setValueAtTime(1.0, now);
      masterBellGainNode.connect(ctx.destination);
    } catch {}
  }
  const targetOutput = masterBellGainNode || ctx.destination;

  // 1. Sub-bass speaker thump (120Hz)
  try {
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = "sine";
    subOsc.frequency.setValueAtTime(120, now);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.5, now + 0.005);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    subOsc.connect(subGain);
    subGain.connect(targetOutput);
    subOsc.start(now);
    subOsc.stop(now + 0.16);
    liveBellOscillators.push(subOsc);
    subOsc.onended = () => {
      liveBellOscillators = liveBellOscillators.filter((o) => o !== subOsc);
    };
  } catch {}

  // 2. Chirp 1 (1760Hz -> 2349Hz, sawtooth)
  try {
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sawtooth";
    osc1.frequency.setValueAtTime(1760, now);
    osc1.frequency.exponentialRampToValueAtTime(2349, now + 0.12);
    gain1.gain.setValueAtTime(0.001, now);
    gain1.gain.linearRampToValueAtTime(0.55, now + 0.01);
    gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc1.connect(gain1);
    gain1.connect(targetOutput);
    osc1.start(now);
    osc1.stop(now + 0.15);
    liveBellOscillators.push(osc1);
    osc1.onended = () => {
      liveBellOscillators = liveBellOscillators.filter((o) => o !== osc1);
    };
  } catch {}

  // 3. Chirp 2 (2349Hz -> 3136Hz, high triangle)
  try {
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(2349, now + 0.16);
    osc2.frequency.exponentialRampToValueAtTime(3136, now + 0.29);
    gain2.gain.setValueAtTime(0.001, now + 0.16);
    gain2.gain.linearRampToValueAtTime(0.65, now + 0.17);
    gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.31);
    osc2.connect(gain2);
    gain2.connect(targetOutput);
    osc2.start(now + 0.16);
    osc2.stop(now + 0.32);
    liveBellOscillators.push(osc2);
    osc2.onended = () => {
      liveBellOscillators = liveBellOscillators.filter((o) => o !== osc2);
    };
  } catch {}

  // 4. Triple Staccato Attention Pulses (2793.82 Hz - F7)
  [0.36, 0.48, 0.6].forEach((offset) => {
    try {
      const oscP = ctx.createOscillator();
      const gainP = ctx.createGain();
      oscP.type = "sine";
      oscP.frequency.setValueAtTime(2793.82, now + offset);
      gainP.gain.setValueAtTime(0.001, now + offset);
      gainP.gain.linearRampToValueAtTime(0.7, now + offset + 0.005);
      gainP.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.08);
      oscP.connect(gainP);
      gainP.connect(targetOutput);
      oscP.start(now + offset);
      oscP.stop(now + offset + 0.09);
      liveBellOscillators.push(oscP);
      oscP.onended = () => {
        liveBellOscillators = liveBellOscillators.filter((o) => o !== oscP);
      };
    } catch {}
  });
}

/**
 * Loud, continuous on-the-road radar dispatch siren for assigned trips & offers.
 * Pierces through helmet, heavy traffic, and pocket environments!
 */
export function playOrderAlertSound(
  orderCode?: string,
  amount?: string,
  customerName?: string,
  pickupAddress?: string
) {
  if (isAudioMuted()) return;

  // Inside Rider Android APK, delegate to native RiderOrderRingService (single loud custom ringtone, no double-bell)
  const bridge = typeof window !== "undefined" ? (window as any).QuickPressRiderBridge : null;
  if (bridge?.startBackgroundOrderRing) {
    try {
      bridge.startBackgroundOrderRing(
        orderCode || "OFFER",
        amount || "50",
        customerName || "Customer",
        pickupAddress || "Nearby Hub"
      );
      return;
    } catch {}
  }

  unlockAudioContext();
  triggerHaptic([450, 100, 450, 100, 800, 200, 800]);

  try {
    stopOrderAlertSound();

    // Play loud WAV buffer via Web Audio AudioBufferSourceNode if available, or HTML5 Audio fallback (never both at once)
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === "suspended") {
        void ctx.resume();
      }
      if (!masterBellGainNode) {
        try {
          masterBellGainNode = ctx.createGain();
          masterBellGainNode.gain.setValueAtTime(1.0, ctx.currentTime);
          masterBellGainNode.connect(ctx.destination);
        } catch {}
      }
      const playWaveOnce = () => {
        if (!ctx || ctx.state === "closed") return;
        try {
          const sampleRate = ctx.sampleRate || 44100;
          const numSamples = Math.floor(sampleRate * 1.35);
          const buf = ctx.createBuffer(1, numSamples, sampleRate);
          const ch = buf.getChannelData(0);
          for (let i = 0; i < numSamples; i++) {
            ch[i] = sampleRiderBlinkitSiren(i / sampleRate);
          }
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(masterBellGainNode || ctx.destination);
          src.start(0);
        } catch {
          playCaptainRadarSiren(ctx);
        }
      };
      playWaveOnce();
      activeBellInterval = setInterval(() => {
        playWaveOnce();
        triggerHaptic([450, 100, 450, 100, 800, 200, 800]);
      }, 1350);
    } else {
      try {
        const chimeUrl = getBellChimeUrl();
        if (chimeUrl) {
          if (!activeBellAudio) {
            activeBellAudio = new Audio(chimeUrl);
          } else {
            activeBellAudio.src = chimeUrl;
          }
          activeBellAudio.loop = true;
          activeBellAudio.volume = 1.0;
          void activeBellAudio.play().catch(() => {});
        }
      } catch {}
    }

    // Auto safety ceiling after 5 minutes if unacknowledged (accept/reject/claim kills instantly in <10ms)
    if (activeBellSafetyTimeout) clearTimeout(activeBellSafetyTimeout);
    activeBellSafetyTimeout = setTimeout(() => {
      stopOrderAlertSound();
    }, 300_000);
  } catch (err) {
    console.warn("Audio synthesis error:", err);
  }
}

/** Alias for playOrderAlertSound focusing on direct assignment */
export function playTripAssignedBell() {
  playOrderAlertSound();
}

/**
 * Stop bell ringtone when trip is acknowledged, navigated, or accepted.
 * Guarantees INSTANT ZERO-LATENCY (<0.01 sec) total cutoff of:
 * 1. Web Audio Oscillators & scheduled synthesizer chirps
 * 2. Native HTMLAudio element loops
 * 3. Text-to-speech voice announcements
 * 4. Device hardware vibration
 */
export function stopOrderAlertSound() {
  if (activeBellSafetyTimeout) {
    clearTimeout(activeBellSafetyTimeout);
    activeBellSafetyTimeout = null;
  }
  // 1. Immediately kill Web Audio master gain (cancels future scheduled audio events in <0.001s)
  if (masterBellGainNode && activeAudioCtx) {
    try {
      masterBellGainNode.gain.cancelScheduledValues(activeAudioCtx.currentTime);
      masterBellGainNode.gain.setValueAtTime(0, activeAudioCtx.currentTime);
      masterBellGainNode.disconnect();
    } catch {}
    masterBellGainNode = null;
  }

  // 2. Stop all live active oscillators instantly
  if (liveBellOscillators.length > 0) {
    liveBellOscillators.forEach((osc) => {
      try {
        osc.stop();
        osc.disconnect();
      } catch {}
    });
    liveBellOscillators = [];
  }

  // 3. Clear repeating siren loop intervals
  if (activeBellInterval) {
    clearInterval(activeBellInterval);
    activeBellInterval = null;
  }
  if (activeSirenInterval) {
    clearInterval(activeSirenInterval);
    activeSirenInterval = null;
  }
  if (activeSirenOsc1) {
    try {
      activeSirenOsc1.stop();
    } catch {}
    activeSirenOsc1 = null;
  }
  if (activeSirenOsc2) {
    try {
      activeSirenOsc2.stop();
    } catch {}
    activeSirenOsc2 = null;
  }

  // 4. Hard stop HTML5 fallback audio loop
  if (activeBellAudio) {
    try {
      activeBellAudio.pause();
      activeBellAudio.currentTime = 0;
    } catch {}
    activeBellAudio = null;
  }

  // 5. Instantly cancel Text-To-Speech announcement so it stops speaking right away
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }

  // 6. Stop hardware vibration immediately
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(0);
    } catch {}
  }

  // 7. Stop Native Android background order ring
  try {
    (window as any).QuickPressRiderBridge?.stopBackgroundOrderRing?.();
    (window as any).QuickPressNativeBridge?.stopBackgroundOrderRing?.();
  } catch {}
}

/**
 * Sound chime when duty is toggled ON / OFF.
 */
export function playDutyToggleSound(isOnline: boolean) {
  if (isAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  triggerHaptic(isOnline ? [80, 40, 120] : [150]);

  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.type = "sine";
    if (isOnline) {
      // Ascending pleasant arpeggio (Going Online)
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.12); // E5
      osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.25); // G5
    } else {
      // Descending tone (Going Offline)
      osc.frequency.setValueAtTime(659.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440.0, ctx.currentTime + 0.25);
    }

    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);

    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    /* ignore */
  }
}

/**
 * Arrival chime when Captain reaches pickup or drop location.
 */
export function playArrivalChime() {
  if (isAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  triggerHaptic([120, 80, 150]);

  try {
    const notes = [587.33, 739.99, 880.0]; // D5, F#5, A5
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + index * 0.09);

      gain.gain.setValueAtTime(0, ctx.currentTime + index * 0.09);
      gain.gain.linearRampToValueAtTime(0.25, ctx.currentTime + index * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + index * 0.09 + 0.35);

      osc.start(ctx.currentTime + index * 0.09);
      osc.stop(ctx.currentTime + index * 0.09 + 0.35);
    });
  } catch {
    /* ignore */
  }
}

/**
 * Triumphant chord chime for order pickup or delivery completed!
 */
export function playSuccessChime() {
  if (isAudioMuted()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  triggerHaptic([100, 60, 100, 60, 200]);

  try {
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + index * 0.08);

      gain.gain.setValueAtTime(0, ctx.currentTime + index * 0.08);
      gain.gain.linearRampToValueAtTime(0.22, ctx.currentTime + index * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + index * 0.08 + 0.4);

      osc.start(ctx.currentTime + index * 0.08);
      osc.stop(ctx.currentTime + index * 0.08 + 0.4);
    });
  } catch {
    /* ignore */
  }
}

/**
 * Web Speech API Voice synthesis helper (Hindi / Indian English).
 */
export function speakText(text: string, force: boolean = false) {
  if (isAudioMuted() && !force) return;
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

  try {
    if (typeof window !== "undefined" && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const lang = getAudioLanguage();
    utterance.lang = lang.startsWith("hi") ? "hi-IN" : "en-IN";
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    if (voices && voices.length > 0) {
      if (lang.startsWith("hi")) {
        const hindiVoice = voices.find(
          (v) => v.lang === "hi-IN" || v.name.toLowerCase().includes("hindi") || v.lang.startsWith("hi")
        );
        if (hindiVoice) utterance.voice = hindiVoice;
      } else {
        const engVoice = voices.find(
          (v) => v.lang === "en-IN" || v.lang === "en-US" || v.lang.startsWith("en")
        );
        if (engVoice) utterance.voice = engVoice;
      }
    }

    window.speechSynthesis.speak(utterance);
  } catch (err) {
    console.warn("Speech synthesis error:", err);
  }
}

/**
 * Spoken alert when a new ride/order is dispatched.
 */
export function speakOrderAlert(fare: number, pickupTitle?: string, dropTitle?: string) {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isHi
    ? `नया ऑर्डर! किराया ${fare} रुपये। ${pickupTitle ? pickupTitle + " से पिकअप करें।" : "जल्दी स्वीकार करें।"}`
    : `New order! Earning ${fare} rupees. ${pickupTitle ? "Pickup from " + pickupTitle : "Accept now."}`;
  speakText(text);
}

/**
 * Spoken alert when a trip is DIRECTLY ASSIGNED to the captain.
 */
export function speakTripAssigned(fare: number, pickupTitle?: string) {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isHi
    ? `नया ट्रिप असाइन हो गया है! किराया ${fare} रुपये। तुरंत पिकअप के लिए रवाना हों।`
    : `New trip assigned! Earning ${fare} rupees. Head to pickup immediately.`;
  speakText(text);
}

/**
 * Spoken alert when duty status changes.
 */
export function speakDutyStatus(isOnline: boolean) {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isOnline
    ? isHi
      ? "आप ऑनलाइन हैं। क्विकप्रेस कैप्टन ड्यूटी चालू हो गई है।"
      : "You are now Online. QuickPress Captain duty is active."
    : isHi
      ? "आप ऑफलाइन हैं। क्विकप्रेस कैप्टन ड्यूटी बंद हो गई है।"
      : "You are now Offline. QuickPress Captain duty is stopped.";
  speakText(text, true);
}

/**
 * Spoken alert upon arrival.
 */
export function speakArrival(placeName: string = "स्थान") {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isHi
    ? `आप ${placeName} पर पहुँच गए हैं!`
    : `You have arrived at ${placeName}!`;
  speakText(text);
}

/**
 * Spoken alert on trip completion.
 */
export function speakTripComplete(earnings?: number) {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isHi
    ? `डिलीवरी पूरी हो गई! ${earnings ? earnings + " रुपये आपके वॉलेट में जोड़ दिए गए हैं।" : "शाबाश कप्तान!"}`
    : `Delivery completed! ${earnings ? earnings + " rupees added to wallet." : "Great job Captain!"}`;
  speakText(text);
}

/**
 * Spoken alert when clothes dropped at store and partner starts processing.
 */
export function speakStoreProcessingStarted(minutes: number = 120) {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isHi
    ? `कपड़े पार्टनर स्टोर में जमा हो गए हैं। कपड़े धुलने का अनुमानित समय लगभग ${minutes} मिनट है।`
    : `Laundry dropped at store. Cleaning cycle started, estimated ${minutes} minutes.`;
  speakText(text, true);
}

let cachedCancelBellWavUrl: string | null = null;
let activeCancelBellAudio: HTMLAudioElement | null = null;

function getCancelBellWavUrl(): string {
  if (cachedCancelBellWavUrl) return cachedCancelBellWavUrl;
  try {
    const sampleRate = 22050;
    const duration = 2.4;
    const numSamples = Math.floor(sampleRate * duration);
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, "RIFF");
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, numSamples * 2, true);

    const notes = [987.77, 783.99, 659.25, 523.25];
    const pulseOffsets = [0.0, 1.1];
    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      let sample = 0;
      for (const base of pulseOffsets) {
        for (let idx = 0; idx < notes.length; idx++) {
          const noteStart = base + idx * 0.16;
          if (t >= noteStart && t < noteStart + 0.45) {
            const dt = t - noteStart;
            const freq = notes[idx];
            if (freq === undefined) continue;
            const decay = Math.exp(-dt * 8.5);
            sample +=
              (Math.sin(2 * Math.PI * freq * dt) * 0.5 +
                Math.sin(2 * Math.PI * freq * 2 * dt) * 0.18) *
              decay;
          }
        }
      }
      const intSample = Math.max(-1, Math.min(1, sample)) * 32767;
      view.setInt16(offset, intSample, true);
      offset += 2;
    }

    const blob = new Blob([buffer], { type: "audio/wav" });
    cachedCancelBellWavUrl = URL.createObjectURL(blob);
    return cachedCancelBellWavUrl;
  } catch {
    return "";
  }
}

export function stopOrderCancelledBell() {
  if (activeCancelBellAudio) {
    try {
      activeCancelBellAudio.pause();
      activeCancelBellAudio.currentTime = 0;
    } catch {}
    activeCancelBellAudio = null;
  }
  try {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  } catch {}
}

/**
 * Crisp 2.5s double descending Cancel Bell chime for accepted trips cancelled live.
 * Stops any looping New-Order siren first so the Captain clearly distinguishes cancellation.
 */
export function playOrderCancelledBell() {
  stopOrderAlertSound();
  triggerHaptic([220, 90, 320]);
  if (isAudioMuted()) return;

  let webAudioPlayed = false;
  try {
    const ctx = getAudioContext();
    if (ctx) {
      const now = ctx.currentTime;
      const notes = [987.77, 783.99, 659.25, 523.25];
      [0, 1.1].forEach((offset) => {
        notes.forEach((freq, idx) => {
          const t = now + offset + idx * 0.16;
          const osc = ctx.createOscillator();
          const harmonic = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          harmonic.type = "sine";
          osc.frequency.setValueAtTime(freq, t);
          harmonic.frequency.setValueAtTime(freq * 2, t);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(0.28, t + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
          osc.connect(gain);
          harmonic.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          harmonic.start(t);
          osc.stop(t + 0.48);
          harmonic.stop(t + 0.48);
        });
      });
      webAudioPlayed = ctx.state === "running";
    }
  } catch {}

  if (!webAudioPlayed) {
    try {
      const url = getCancelBellWavUrl();
      if (url) {
        stopOrderCancelledBell();
        activeCancelBellAudio = new Audio(url);
        activeCancelBellAudio.volume = 1.0;
        void activeCancelBellAudio.play().catch(() => {});
      }
    } catch {}
  }
}

/**
 * Spoken cancellation alert (respects Captain audio mute toggle).
 */
export function speakOrderCancelled(orderCode?: string, cancelledBy?: string) {
  if (isAudioMuted()) return;
  const isHi = getAudioLanguage().startsWith("hi");
  const codeText = orderCode ? `#${orderCode.replace(/^#/, "")} ` : "";
  const actorHi =
    cancelledBy === "partner"
      ? "स्टोर पार्टनर द्वारा"
      : cancelledBy === "admin"
        ? "एडमिन द्वारा"
        : "कस्टमर द्वारा";
  const actorEn =
    cancelledBy === "partner"
      ? "by store partner"
      : cancelledBy === "admin"
        ? "by admin"
        : "by customer";
  const text = isHi
    ? `सावधान! ऑर्डर ${codeText}${actorHi} रद्द कर दिया गया है।`
    : `Alert! Order ${codeText}has been cancelled ${actorEn}.`;
  speakText(text, false);
}

/**
 * Spoken alert when partner completes processing: Laundry is ready for delivery pickup!
 */
export function speakLaundryReadyForDelivery() {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isHi
    ? "अलर्ट! कपड़े तैयार हैं! पार्टनर स्टोर पहुंचकर पार्सल कलेक्ट करें।"
    : "Alert! Laundry is ready at store. Head to partner store to collect package.";
  speakText(text, true);
}

/**
 * Spoken reminder to tell Dispatch OTP to partner.
 */
export function speakDispatchOtpPrompt(otp?: string) {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isHi
    ? `पार्टनर को अपना 4-अंकीय डिस्पैच कोड ${otp ? otp.split("").join(" ") : ""} बताएं।`
    : `Tell your 4-digit Dispatch code ${otp || ""} to the Partner.`;
  speakText(text, true);
}

/**
 * Spoken alert when partner verifies dispatch OTP.
 */
export function speakDispatchOtpVerified() {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isHi
    ? "डिस्पैच कोड सत्यापित हो गया है! कस्टमर के घर डिलीवरी शुरू करें।"
    : "Dispatch OTP verified! Start trip to customer doorstep.";
  speakText(text, true);
}

/**
 * Spoken reminder to collect Customer Delivery OTP at doorstep.
 */
export function speakCustomerDeliveryOtpPrompt() {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isHi
    ? "आप कस्टमर के घर पहुँच गए हैं। कस्टमर से 4-अंकीय डिलीवरी कोड लें।"
    : "You have arrived at customer doorstep. Ask customer for 4-digit delivery OTP.";
  speakText(text, true);
}

/**
 * Spoken reminder to collect Pickup OTP from customer.
 */
export function speakPickupOtpPrompt() {
  const isHi = getAudioLanguage().startsWith("hi");
  const text = isHi
    ? "आप कस्टमर के घर पहुँच गए हैं। कपड़े लेकर 4-अंकीय पिकअप कोड लें।"
    : "Arrived at customer pickup. Collect garments and ask for 4-digit pickup code.";
  speakText(text, true);
}

/**
 * Test preview of the On-The-Road Dispatch Radar Siren.
 * Rings for 4 seconds then automatically silences.
 */
export function testCaptainAlertSound(onFinished?: () => void): () => void {
  playOrderAlertSound();
  const timer = setTimeout(() => {
    stopOrderAlertSound();
    if (onFinished) onFinished();
  }, 4000);

  return () => {
    clearTimeout(timer);
    stopOrderAlertSound();
  };
}
