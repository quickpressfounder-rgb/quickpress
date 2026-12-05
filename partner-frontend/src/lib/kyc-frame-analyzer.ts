import jsQR from "jsqr";

export interface FrameQualityMetrics {
  isSharp: boolean;
  isLitOk: boolean;
  hasGlare: boolean;
  isSteady: boolean;
  readyForCapture: boolean;
  blurScore: number;
  brightness: number;
  qrDetected: boolean;
  qrText: string;
  statusHint: string;
  nextSample: Uint8ClampedArray;
}

/** Compute the center crop rectangle matching the card viewfinder aspect ratio. */
function computeCenterCrop(
  videoWidth: number,
  videoHeight: number,
  targetAspectRatio: number,
  fillFraction = 0.86
) {
  let cropW = videoWidth * fillFraction;
  let cropH = cropW / targetAspectRatio;
  if (cropH > videoHeight * 0.72) {
    cropH = videoHeight * 0.72;
    cropW = cropH * targetAspectRatio;
  }
  const sx = Math.max(0, Math.round((videoWidth - cropW) / 2));
  const sy = Math.max(0, Math.round((videoHeight - cropH) / 2));
  return {
    sx,
    sy,
    sw: Math.max(1, Math.round(cropW)),
    sh: Math.max(1, Math.round(cropH)),
  };
}

/**
 * Analyze a live camera video frame inside the card viewfinder bounds for sharpness,
 * lighting, hand steadiness, and Aadhaar QR presence.
 */
export function analyzeVideoCardFrame(
  video: HTMLVideoElement,
  previousSample: Uint8ClampedArray | null,
  options: { targetAspectRatio?: number; detectQr?: boolean } = {}
): FrameQualityMetrics | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const aspect = options.targetAspectRatio ?? 1.586;
  const crop = computeCenterCrop(vw, vh, aspect, 0.84);

  const sampleW = 280;
  const sampleH = Math.max(120, Math.round(sampleW / aspect));
  const canvas = document.createElement("canvas");
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, sampleW, sampleH);
  const imgData = ctx.getImageData(0, 0, sampleW, sampleH);
  const data = imgData.data;
  const pixelCount = sampleW * sampleH;
  const gray = new Float32Array(pixelCount);

  let sumLum = 0;
  let sumLumSq = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const lum = 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
    gray[p] = lum;
    sumLum += lum;
    sumLumSq += lum * lum;
  }

  const brightness = sumLum / pixelCount;
  const lumVariance = sumLumSq / pixelCount - brightness * brightness;

  // Discrete Laplacian variance on interior pixels for blur detection
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  for (let y = 1; y < sampleH - 1; y++) {
    const row = y * sampleW;
    for (let x = 1; x < sampleW - 1; x++) {
      const idx = row + x;
      const val =
        (gray[idx - sampleW] ?? 0) +
        (gray[idx - 1] ?? 0) -
        4 * (gray[idx] ?? 0) +
        (gray[idx + 1] ?? 0) +
        (gray[idx + sampleW] ?? 0);
      lapSum += val;
      lapSqSum += val * val;
      lapCount++;
    }
  }
  const lapMean = lapCount ? lapSum / lapCount : 0;
  const blurScore = lapCount ? lapSqSum / lapCount - lapMean * lapMean : 0;

  // Compute subsampled luminance fingerprint for hand motion detection
  const nextSample = new Uint8ClampedArray(Math.ceil(pixelCount / 16));
  let motionDiff = 0;
  let sampleIdx = 0;
  for (let p = 0; p < pixelCount; p += 16) {
    const val = Math.round(gray[p] ?? 0);
    nextSample[sampleIdx] = val;
    if (previousSample && sampleIdx < previousSample.length) {
      motionDiff += Math.abs(val - (previousSample[sampleIdx] ?? 0));
    }
    sampleIdx++;
  }
  const avgMotion = previousSample && sampleIdx > 0 ? motionDiff / sampleIdx : 0;

  // Optional real-time Aadhaar QR code scan on the frame
  let qrDetected = false;
  let qrText = "";
  if (options.detectQr) {
    try {
      const qrResult = jsQR(data, sampleW, sampleH, { inversionAttempts: "dontInvert" });
      if (qrResult?.data) {
        qrDetected = true;
        qrText = qrResult.data;
      }
    } catch {
      // Ignore single-frame QR decode errors
    }
  }

  const isSharp = blurScore >= 36 && lumVariance >= 180;
  const isLitOk = brightness >= 52;
  const hasGlare = brightness > 234;
  const isSteady = previousSample ? avgMotion < 7.5 : false;
  const readyForCapture = isSharp && isLitOk && !hasGlare && isSteady;

  let statusHint = "Align card cleanly inside frame";
  if (!isLitOk) {
    statusHint = "Too dark — move to light or turn on flash";
  } else if (hasGlare) {
    statusHint = "Glare detected — tilt slightly to avoid reflection";
  } else if (!isSharp) {
    statusHint = "Hold card flat & focus until text is crisp";
  } else if (!isSteady) {
    statusHint = "Hold steady — locking focus...";
  } else if (qrDetected) {
    statusHint = "QR detected • Auto-capturing...";
  } else {
    statusHint = "Sharp & aligned • Auto-capturing...";
  }

  return {
    isSharp,
    isLitOk,
    hasGlare,
    isSteady,
    readyForCapture,
    blurScore: Math.round(blurScore),
    brightness: Math.round(brightness),
    qrDetected,
    qrText,
    statusHint,
    nextSample,
  };
}

/** Capture a sharp high-res JPEG cropped cleanly to the viewfinder rectangle. */
export function captureCroppedDocumentDataUrl(
  video: HTMLVideoElement,
  targetAspectRatio = 1.586
): { dataUrl: string; qrDetected: boolean; qrText: string } | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const crop = computeCenterCrop(vw, vh, targetAspectRatio, 0.9);
  const outW = Math.min(1400, crop.sw);
  const outH = Math.max(200, Math.round(outW / targetAspectRatio));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);

  let qrDetected = false;
  let qrText = "";
  try {
    const fullImg = ctx.getImageData(0, 0, outW, outH);
    const qrRes = jsQR(fullImg.data, outW, outH, { inversionAttempts: "attemptBoth" });
    if (qrRes?.data) {
      qrDetected = true;
      qrText = qrRes.data;
    }
  } catch {
    // Non-blocking
  }

  return {
    dataUrl: canvas.toDataURL("image/jpeg", 0.9),
    qrDetected,
    qrText,
  };
}

/** Detect if a gallery-uploaded data URL already contains a readable Aadhaar QR code. */
export async function scanDataUrlQr(dataUrl: string): Promise<{ qrDetected: boolean; qrText: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const w = Math.min(1000, img.naturalWidth || img.width);
        const scale = w / Math.max(1, img.naturalWidth || img.width);
        const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve({ qrDetected: false, qrText: "" });
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const res = jsQR(imgData.data, w, h, { inversionAttempts: "attemptBoth" });
        resolve({ qrDetected: Boolean(res?.data), qrText: res?.data || "" });
      } catch {
        resolve({ qrDetected: false, qrText: "" });
      }
    };
    img.onerror = () => resolve({ qrDetected: false, qrText: "" });
    img.src = dataUrl;
  });
}

