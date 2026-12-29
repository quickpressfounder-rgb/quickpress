import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Crop,
  ImagePlus,
  RotateCw,
  RotateCcw,
  Upload,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { uploadPromotionsMedia } from "@/api/promotions";

export type CropPresetKey = "16:9" | "16:5" | "4:3" | "1:1" | "9:16" | "free";

const ASPECT_PRESETS: Array<{
  key: CropPresetKey;
  label: string;
  ratio: number | null;
  outWidth: number;
  outHeight: number;
}> = [
  { key: "16:9", label: "16:9 Story Cover", ratio: 16 / 9, outWidth: 1200, outHeight: 675 },
  { key: "16:5", label: "16:5 Promo Banner", ratio: 16 / 5, outWidth: 1280, outHeight: 400 },
  { key: "4:3", label: "4:3 Feature Card", ratio: 4 / 3, outWidth: 1080, outHeight: 810 },
  { key: "1:1", label: "1:1 Story Bubble", ratio: 1, outWidth: 800, outHeight: 800 },
  { key: "9:16", label: "9:16 Mobile Story", ratio: 9 / 16, outWidth: 720, outHeight: 1280 },
  { key: "free", label: "Original Aspect", ratio: null, outWidth: 1280, outHeight: 720 },
];

export function ThumbnailCropDialog({
  open,
  initialUrl,
  defaultAspect = "16:9",
  mediaKind = "promotions_media",
  title = "Upload & Crop Thumbnail",
  onClose,
  onCropped,
}: {
  open: boolean;
  initialUrl?: string;
  defaultAspect?: CropPresetKey;
  mediaKind?: string;
  title?: string;
  onClose: () => void;
  onCropped: (url: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; offX: number; offY: number } | null>(null);

  const [sourceUrl, setSourceUrl] = useState<string>("");
  const [urlDraft, setUrlDraft] = useState<string>("");
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState<string>("");
  const [aspectKey, setAspectKey] = useState<CropPresetKey>(defaultAspect);
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [saving, setSaving] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    setAspectKey(defaultAspect);
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
    setLoadError("");
    const startUrl = (initialUrl || "").trim();
    setSourceUrl(startUrl);
    setUrlDraft(startUrl);
  }, [open, initialUrl, defaultAspect]);

  useEffect(() => {
    if (!open || !sourceUrl) {
      setLoadedImg(null);
      return;
    }
    let cancelled = false;
    setLoadError("");
    const img = new Image();
    if (!sourceUrl.startsWith("data:") && !sourceUrl.startsWith("blob:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => {
      if (!cancelled) {
        setLoadedImg(img);
        setLoadError("");
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        setLoadedImg(null);
        setLoadError(
          "External URL blocks cross-origin canvas editing. Upload an image file from your computer to crop & upload cleanly."
        );
      }
    };
    img.src = sourceUrl;
    return () => {
      cancelled = true;
    };
  }, [open, sourceUrl]);

  const activePreset = useMemo(
    () => ASPECT_PRESETS.find((p) => p.key === aspectKey) ?? ASPECT_PRESETS[0]!,
    [aspectKey]
  );

  const previewDims = useMemo(() => {
    const maxW = 540;
    const maxH = 340;
    const imgRatio =
      loadedImg && loadedImg.naturalHeight > 0
        ? (rotation % 180 === 0
            ? loadedImg.naturalWidth / loadedImg.naturalHeight
            : loadedImg.naturalHeight / loadedImg.naturalWidth)
        : 16 / 9;
    const ratio = activePreset.ratio ?? imgRatio;
    let w = maxW;
    let h = Math.round(w / ratio);
    if (h > maxH) {
      h = maxH;
      w = Math.round(h * ratio);
    }
    return { w: Math.max(140, w), h: Math.max(120, h), ratio };
  }, [activePreset, loadedImg, rotation]);

  const handleSelectFile = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (JPG, PNG, or WebP).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      setSourceUrl(dataUrl);
      setUrlDraft("");
      setZoom(1);
      setRotation(0);
      setOffset({ x: 0, y: 0 });
    };
    reader.onerror = () => toast.error("Unable to read image file.");
    reader.readAsDataURL(file);
  };

  const clampCropOffset = (
    rawX: number,
    rawY: number,
    nextZoom: number,
    nextRotation: number
  ): { x: number; y: number } => {
    if (!loadedImg) return { x: 0, y: 0 };
    const imgW = loadedImg.naturalWidth || 1200;
    const imgH = loadedImg.naturalHeight || 675;
    const rotated = nextRotation % 180 !== 0;
    const effW = rotated ? imgH : imgW;
    const effH = rotated ? imgW : imgH;
    const coverScale = Math.max(previewDims.w / effW, previewDims.h / effH) * Math.max(1, nextZoom);
    const maxX = Math.max(0, (effW * coverScale - previewDims.w) / 2);
    const maxY = Math.max(0, (effH * coverScale - previewDims.h) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, rawX)),
      y: Math.max(-maxY, Math.min(maxY, rawY)),
    };
  };

  const handleResetTransform = () => {
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  };

  const handleCropAndUpload = async () => {
    if (!loadedImg) {
      toast.error("Load or upload an image before cropping.");
      return;
    }
    setSaving(true);
    try {
      const imgW = loadedImg.naturalWidth || 1200;
      const imgH = loadedImg.naturalHeight || 675;
      const rotated = rotation % 180 !== 0;
      const effW = rotated ? imgH : imgW;
      const effH = rotated ? imgW : imgH;

      let outW = activePreset.outWidth;
      let outH = activePreset.outHeight;
      if (activePreset.ratio === null) {
        const scaleDown = Math.min(1, 1400 / Math.max(effW, effH));
        outW = Math.max(200, Math.round(effW * scaleDown));
        outH = Math.max(200, Math.round(effH * scaleDown));
      }

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable");

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);

      const coverScale = Math.max(outW / effW, outH / effH) * zoom;
      const ratioToPreview = outW / previewDims.w;

      ctx.save();
      ctx.translate(
        outW / 2 + offset.x * ratioToPreview,
        outH / 2 + offset.y * ratioToPreview
      );
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(coverScale, coverScale);
      ctx.drawImage(loadedImg, -imgW / 2, -imgH / 2, imgW, imgH);
      ctx.restore();

      const croppedDataUrl = canvas.toDataURL("image/jpeg", 0.9);
      const uploadedUrl = await uploadPromotionsMedia(croppedDataUrl, mediaKind);
      onCropped(uploadedUrl);
      toast.success(`Cropped image uploaded (${outW}×${outH}px)`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to crop and upload thumbnail");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : null)}>
      <DialogContent className="sm:max-w-[780px] bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            <Crop className="size-4 text-[#286cf0]" />
            <span>{title}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Upload / URL Source Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleSelectFile(e.target.files)}
            />
            <Button
              type="button"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium"
            >
              <Upload className="size-3.5 mr-1.5" />
              Upload Image File
            </Button>

            <div className="flex flex-1 min-w-[240px] items-center gap-1.5">
              <Input
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="Or paste image URL (https://...) to load"
                className="h-8 border-[#d5d7da] bg-white text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const trimmed = urlDraft.trim();
                  if (!trimmed) return;
                  handleResetTransform();
                  setSourceUrl(trimmed);
                }}
                className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
              >
                Load URL
              </Button>
            </div>
          </div>

          {/* Aspect Ratio Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            {ASPECT_PRESETS.map((preset) => {
              const active = preset.key === aspectKey;
              return (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => {
                    setAspectKey(preset.key);
                    setOffset({ x: 0, y: 0 });
                  }}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "border-[#286cf0] bg-[#286cf0] text-white"
                      : "border-[#e5e5e5] bg-[#fafafa] text-[#171717] hover:bg-white"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {/* Interactive Drag-to-Crop Stage */}
          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 flex flex-col items-center justify-center min-h-[280px]">
            {loadError ? (
              <div className="max-w-md text-center space-y-2 py-8">
                <p className="text-xs font-medium text-[#b42318]">{loadError}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 border-[#d5d7da] bg-white text-xs"
                >
                  <ImagePlus className="size-3.5 mr-1.5" />
                  Select File From Computer
                </Button>
              </div>
            ) : !loadedImg ? (
              <div className="text-center space-y-2 py-10">
                <ImagePlus className="size-8 mx-auto text-[#a4a7ae]" />
                <p className="text-xs font-medium text-[#171717]">
                  Choose an image file to crop and publish cleanly
                </p>
                <p className="text-[11px] text-[#717680]">
                  Output frame: {activePreset.outWidth} × {activePreset.outHeight} px
                </p>
              </div>
            ) : (
              <div
                style={{ width: previewDims.w, height: previewDims.h }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragStartRef.current = {
                    x: e.clientX,
                    y: e.clientY,
                    offX: offset.x,
                    offY: offset.y,
                  };
                }}
                onPointerMove={(e) => {
                  if (!dragStartRef.current) return;
                  const next = clampCropOffset(
                    dragStartRef.current.offX + (e.clientX - dragStartRef.current.x),
                    dragStartRef.current.offY + (e.clientY - dragStartRef.current.y),
                    zoom,
                    rotation
                  );
                  setOffset(next);
                }}
                onPointerUp={() => {
                  dragStartRef.current = null;
                }}
                className="relative overflow-hidden rounded-lg border-2 border-[#286cf0] bg-white shadow-sm cursor-grab active:cursor-grabbing select-none"
              >
                {(() => {
                  const imgW = loadedImg.naturalWidth || 1200;
                  const imgH = loadedImg.naturalHeight || 675;
                  const rotated = rotation % 180 !== 0;
                  const effW = rotated ? imgH : imgW;
                  const effH = rotated ? imgW : imgH;
                  const coverScale = Math.max(previewDims.w / effW, previewDims.h / effH) * zoom;
                  return (
                    <img
                      src={sourceUrl}
                      alt="Crop target"
                      draggable={false}
                      style={{
                        position: "absolute",
                        left: "50%",
                        top: "50%",
                        width: imgW,
                        height: imgH,
                        maxWidth: "none",
                        transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg) scale(${coverScale})`,
                        transformOrigin: "center center",
                        pointerEvents: "none",
                      }}
                    />
                  );
                })()}

                {/* Rule-of-thirds Hairline Crop Guides */}
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <div key={idx} className="border border-white/25" />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Zoom & Rotation Strip */}
          {loadedImg ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e5e5e5] bg-white px-3.5 py-2.5">
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <ZoomOut className="size-3.5 text-[#717680]" />
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => {
                    const nextZoom = Math.max(1, Number(e.target.value));
                    setZoom(nextZoom);
                    setOffset((prev) => clampCropOffset(prev.x, prev.y, nextZoom, rotation));
                  }}
                  className="w-full accent-[#286cf0] cursor-pointer"
                />
                <ZoomIn className="size-3.5 text-[#717680]" />
                <span className="text-xs font-medium text-[#171717] tabular-nums w-12 text-right">
                  {zoom.toFixed(2)}x
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const nextRot = (rotation + 90) % 360;
                    setRotation(nextRot);
                    setOffset((prev) => clampCropOffset(prev.x, prev.y, zoom, nextRot));
                  }}
                  className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
                >
                  <RotateCw className="size-3.5 mr-1" />
                  Rotate 90°
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleResetTransform}
                  className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
                >
                  <RotateCcw className="size-3.5 mr-1" />
                  Reset
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between pt-2 border-t border-[#e5e5e5]">
            <span className="text-xs text-[#717680] tabular-nums">
              Drag image inside the blue frame to adjust framing · {activePreset.outWidth}×{activePreset.outHeight}px
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="h-8 border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!loadedImg || saving}
                onClick={() => void handleCropAndUpload()}
                className="h-8 bg-[#286cf0] hover:bg-[#1e58cc] text-white text-xs font-medium"
              >
                <Check className="size-3.5 mr-1.5" />
                {saving ? "Uploading..." : "Apply Crop & Upload"}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

