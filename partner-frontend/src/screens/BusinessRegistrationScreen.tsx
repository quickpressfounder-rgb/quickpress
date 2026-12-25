import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bath,
  Blinds,
  Building2,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Edit3,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Footprints,
  Globe,
  Hash,
  HelpCircle,
  IdCard,
  Image as ImageIcon,
  Info,
  Landmark,
  Layers,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Navigation,
  PenTool,
  Percent,
  Phone,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  SlidersHorizontal,
  Sparkles,
  Store,
  Trash2,
  Upload,
  User,
  UserCheck,
  UserRound,
  Wind,
  X,
  Zap,
} from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import { PartnerAuthHeader } from "../components/PartnerAuthHeader";
import { MapPicker, type PickedLocation } from "../components/MapPicker";
import { SimpleSelfieCaptureModal } from "../components/kyc/SimpleSelfieCaptureModal";
import { KycDocumentCaptureCard } from "../components/kyc/KycDocumentCaptureCard";
import { DocumentLightboxModal } from "../components/kyc/DocumentLightboxModal";
import { compareKycNames } from "../lib/kyc-name-matcher";
import { playPartnerOrderChime } from "../lib/partner-order-alert-sound";
import { usePartnerContext } from "../context/PartnerContext";
import { useLanguage } from "../lib/i18n";
import { partnerRoutes } from "../navigation/partner-routes";
import {
  checkPartnerVerificationStatus,
  consumePendingGoogleEmailVerification,
  registerBusiness,
  sendPartnerEmailOtp,
  sendPartnerPhoneOtp,
  uploadPartnerDocument,
  verifyPartnerEmailOtp,
  verifyPartnerEmailWithGoogle,
  verifyPartnerGst,
  verifyPartnerIfsc,
  verifyPartnerPhoneOtp,
} from "@/api/partner/partner-auth-api";
import {
  fetchCategoryWiseMasterCatalog,
  fetchMasterCatalogServices,
  type MasterCatalogCategory,
  type MasterCatalogItem,
} from "@/api/partner/partner-services-api";
import {
  checkPincodeServiceability,
  fetchAllowedCities,
  type PincodeServiceabilityResult,
} from "@/api/core/maps-api";
import type { BusinessCategory, BusinessRegistrationPayload } from "@/shared/types/partner";

/* ----------------------------- static constants ----------------------------- */

const STEPS = [
  { num: 1, title: "Step 1: Personal Details", short: "Personal", icon: UserRound },
  { num: 2, title: "Step 2: KYC & Identity Verification", short: "KYC & Photo", icon: IdCard },
  { num: 3, title: "Step 3: Store Details & Map Location", short: "Store & Map", icon: Store },
  { num: 4, title: "Step 4: Services & Rate Card", short: "Services & Rates", icon: Sparkles },
  { num: 5, title: "Step 5: Bank Account & Payouts", short: "Bank & Payouts", icon: Landmark },
] as const;

const BUSINESS_TYPES = [
  { id: "Laundry", label: "Laundry (Wash & Fold/Iron)", category: "laundry" as BusinessCategory },
  { id: "Dry Cleaning", label: "Dry Cleaning Specialist", category: "dry-clean" as BusinessCategory },
  { id: "Steam Iron", label: "Steam Pressing Hub", category: "laundry" as BusinessCategory },
  { id: "Shoe Care", label: "Footwear & Bag Spa", category: "shoe-care" as BusinessCategory },
  { id: "Premium Multi-Service", label: "Premium Multi-Service Studio", category: "premium" as BusinessCategory },
] as const;

const EXPERIENCE_OPTIONS = [
  "Less than 1 year",
  "1 - 3 years",
  "3 - 5 years",
  "5 - 10 years",
  "More than 10 years",
] as const;

const INDIAN_BANKS = [
  "State Bank of India (SBI)",
  "HDFC Bank",
  "ICICI Bank",
  "Punjab National Bank (PNB)",
  "Bank of Baroda (BOB)",
  "Axis Bank",
  "Kotak Mahindra Bank",
  "Canara Bank",
  "Union Bank of India",
  "IndusInd Bank",
  "IDFC FIRST Bank",
  "Bank of India",
  "Central Bank of India",
  "Indian Bank",
  "UCO Bank",
  "Yes Bank",
  "Federal Bank",
  "Paytm Payments Bank",
  "Airtel Payments Bank",
  "India Post Payments Bank",
  "AU Small Finance Bank",
  "Other Bank",
];

const DEFAULT_SERVICES: (MasterCatalogItem & { category?: string })[] = [
  { id: "Shirt Steam Iron", name: "Shirt Steam Iron", price: 15, unit: "pc", defaultHours: 12, category: "iron", desc: "Crisp wrinkle-free hanger finish for formal and casual shirts.", image: "https://images.unsplash.com/photo-1598033129183-c4f50c736f10?auto=format&fit=crop&w=300&q=80" },
  { id: "T-Shirt Steam Iron", name: "T-Shirt Steam Iron", price: 12, unit: "pc", defaultHours: 12, category: "iron", desc: "Gentle temperature-controlled steam press for cotton and polo tees.", image: "https://images.unsplash.com/photo-1521572267360-ee0c2909d518?auto=format&fit=crop&w=300&q=80" },
  { id: "Trouser / Jeans Steam Iron", name: "Trouser / Jeans Steam Iron", price: 15, unit: "pc", defaultHours: 12, category: "iron", desc: "Sharp razor creases and flat line press for pants and denim.", image: "https://images.unsplash.com/photo-1624378439575-d8705ad7ae80?auto=format&fit=crop&w=300&q=80" },
  { id: "Kurta / Pyjama Steam Iron", name: "Kurta / Pyjama Steam Iron", price: 25, unit: "pc", defaultHours: 12, category: "iron", desc: "Traditional ethnic wear wrinkle-free steam pressing.", image: "https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=300&q=80" },
  { id: "Saree Steam Press", name: "Saree Steam Press", price: 59, unit: "pc", defaultHours: 12, category: "iron", desc: "Delicate temperature steam finish with roller packaging.", image: "https://images.unsplash.com/photo-1610030469668-935cb1778912?auto=format&fit=crop&w=300&q=80" },
  { id: "Blazer / Coat Steam Iron", name: "Blazer / Coat Steam Iron", price: 69, unit: "pc", defaultHours: 12, category: "iron", desc: "Form-retaining 3D vertical steam pressing for coats.", image: "https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=300&q=80" },
  { id: "Shirt Dry Clean", name: "Shirt Dry Clean", price: 79, unit: "pc", defaultHours: 36, category: "dry-clean", desc: "Eco-friendly solvent stain removal and crisp collar finish.", image: "https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?auto=format&fit=crop&w=300&q=80" },
  { id: "Trouser / Jeans Dry Clean", name: "Trouser / Jeans Dry Clean", price: 79, unit: "pc", defaultHours: 36, category: "dry-clean", desc: "Deep solvent cleaning, spot treatment and sharp creasing.", image: "https://images.unsplash.com/photo-1594633312681-425c7b97ccd1?auto=format&fit=crop&w=300&q=80" },
  { id: "2-Piece Suit Dry Clean", name: "2-Piece Suit Dry Clean", price: 249, unit: "set", defaultHours: 48, category: "dry-clean", desc: "Blazer + Trouser tailored luxury solvent care and hanger pack.", image: "https://images.unsplash.com/photo-1594938298603-c8148c4dae35?auto=format&fit=crop&w=300&q=80" },
  { id: "3-Piece Suit Dry Clean", name: "3-Piece Suit Dry Clean", price: 349, unit: "set", defaultHours: 48, category: "dry-clean", desc: "Jacket + Waistcoat + Trouser complete executive dry clean.", image: "https://images.unsplash.com/photo-1593030761757-71fae45fa0e7?auto=format&fit=crop&w=300&q=80" },
  { id: "Winter Jacket / Bomber Dry Clean", name: "Winter Jacket / Bomber Dry Clean", price: 199, unit: "pc", defaultHours: 48, category: "dry-clean", desc: "Padded and down jacket deep soil and grime extraction.", image: "https://images.unsplash.com/photo-1544022613-e87ca75a784a?auto=format&fit=crop&w=300&q=80" },
  { id: "Wash & Fold (Per Kg)", name: "Wash & Fold (Per Kg)", price: 79, unit: "kg", defaultHours: 24, category: "wash", desc: "Daily wear clothes washed, dried & neatly folded.", image: "https://images.unsplash.com/photo-1517677208171-0bc6725a3e60?auto=format&fit=crop&w=300&q=80" },
  { id: "Wash & Steam Iron (Per Kg)", name: "Wash & Steam Iron (Per Kg)", price: 99, unit: "kg", defaultHours: 24, category: "wash", desc: "Wash with fabric conditioner & professional steam ironing.", image: "https://images.unsplash.com/photo-1489274495757-95c7c837b101?auto=format&fit=crop&w=300&q=80" },
  { id: "Silk Saree Dry Clean & Roll Polish", name: "Silk Saree Dry Clean & Roll Polish", price: 249, unit: "pc", defaultHours: 48, category: "premium", desc: "Delicate pure silk wash, stain removal and roll polish finish.", image: "https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?auto=format&fit=crop&w=300&q=80" },
  { id: "Heavy Zari / Bridal Lehenga Spa", name: "Heavy Zari / Bridal Lehenga Spa", price: 499, unit: "pc", defaultHours: 72, category: "premium", desc: "Delicate stone and zari embroidery protection with hand finishing.", image: "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?auto=format&fit=crop&w=300&q=80" },
  { id: "Sneakers & Sports Shoes Deep Clean", name: "Sneakers & Sports Shoes Deep Clean", price: 249, unit: "pair", defaultHours: 48, category: "shoe-care", desc: "Deep sonic foam scrubbing, deodorizing and sole whitening.", image: "https://images.unsplash.com/photo-1552346154-21d32810aba3?auto=format&fit=crop&w=300&q=80" },
  { id: "Leather Shoes Cleaning & Polish", name: "Leather Shoes Cleaning & Polish", price: 299, unit: "pair", defaultHours: 48, category: "shoe-care", desc: "Wax buffing, leather cream nourishment and mirror shine.", image: "https://images.unsplash.com/photo-1533867617858-e7b97e060509?auto=format&fit=crop&w=300&q=80" },
  { id: "Single Blanket / Quilt Wash", name: "Single Blanket / Quilt Wash", price: 249, unit: "pc", defaultHours: 48, category: "home-care", desc: "Winter comforter sanitized, washed & sun fluff-dried.", image: "https://images.unsplash.com/photo-1584100936595-c0654b55a2e2?auto=format&fit=crop&w=300&q=80" },
  { id: "Double Blanket / Heavy Rajai Wash", name: "Double Blanket / Heavy Rajai Wash", price: 349, unit: "pc", defaultHours: 48, category: "home-care", desc: "Heavy double winter quilt deep allergen extraction.", image: "https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=300&q=80" },
  { id: "Curtain Cleaning (Per Panel)", name: "Curtain Cleaning (Per Panel)", price: 199, unit: "panel", defaultHours: 36, category: "home-care", desc: "Dust-free steam extraction and anti-shrink washing.", image: "https://images.unsplash.com/photo-1513694203232-719a280e022f?auto=format&fit=crop&w=300&q=80" },
];

const SERVICE_CATEGORY_TABS = [
  { id: "all", label: "All Items" },
  { id: "wash", label: "Wash & Fold" },
  { id: "dry-clean", label: "Dry Cleaning" },
  { id: "iron", label: "Steam Iron" },
  { id: "premium", label: "Premium & Bridal" },
  { id: "shoe-care", label: "Shoe Cleaning" },
  { id: "curtain-care", label: "Curtain Cleaning" },
  { id: "blanket-care", label: "Blanket Cleaning" },
  { id: "carpet-care", label: "Carpet Cleaning" },
  { id: "leather-care", label: "Bag & Leather" },
] as const;

const DAYS = [
  "None (Open 7 Days)",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

const DRAFT_STORAGE_KEY = "quickpress_partner_registration_draft_v2";

/** Haptic feedback helper */
function triggerHaptic() {
  try {
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate([15, 30, 15]);
    }
  } catch { }
}

/** Client-side image compressor */
async function compressImage(file: File, maxWidth = 1200, maxHeight = 1200, quality = 0.85): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/** Reusable Document Upload Slot Component */
interface DocumentUploadSlotProps {
  label: string;
  sublabel?: string;
  docType: string;
  value: string;
  onChange: (url: string) => void;
  isUploading: boolean;
  setIsUploading: (loading: boolean) => void;
  accept?: string;
  partnerId?: string;
  icon?: React.ElementType;
  required?: boolean;
  error?: string | undefined;
}

function DocumentUploadSlot({
  label,
  sublabel,
  docType,
  value,
  onChange,
  isUploading,
  setIsUploading,
  accept = "image/*",
  partnerId,
  icon: Icon = Upload,
  required = false,
  error,
}: DocumentUploadSlotProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const compressedDataUrl = await compressImage(file);
      onChange(compressedDataUrl);

      try {
        const res = await uploadPartnerDocument(compressedDataUrl, docType, partnerId);
        if (res && res.url) {
          onChange(res.url);
          toast.success(`${label} uploaded securely`);
        }
      } catch {
        toast.success(`${label} attached`);
      }
    } catch (err: any) {
      toast.error(`Could not process image: ${err?.message || "Error"}`);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="block text-[11px] font-bold text-neutral-700 tracking-wide">
          {label} {required && <span className="text-red-500 font-black">*</span>}
        </label>
        {value ? (
          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md flex items-center gap-1">
            <Check className="w-3 h-3 text-[#00C853] stroke-[3]" />
            Attached
          </span>
        ) : required ? (
          <span className="text-[10px] font-semibold text-neutral-400">Required</span>
        ) : (
          <span className="text-[10px] font-semibold text-neutral-400">Optional</span>
        )}
      </div>

      <input
        type="file"
        ref={fileInputRef}
        accept={accept}
        className="hidden"
        onChange={handleFileSelected}
      />

      {value ? (
        <div className="relative flex items-center gap-3 p-2.5 bg-neutral-50 border border-neutral-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="relative w-14 h-14 rounded-lg overflow-hidden bg-neutral-200 shrink-0 border border-neutral-300">
            <img src={value} alt={label} className="w-full h-full object-cover" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-neutral-900 truncate">{label}</p>
            <p className="text-[10px] text-neutral-500 truncate">
              {value.startsWith("http") ? "Saved to secure cloud" : "Document attached"}
            </p>
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1.5 bg-white hover:bg-neutral-100 border border-neutral-200 text-neutral-700 text-xs font-bold rounded-lg active:scale-95 transition-all shrink-0 shadow-2xs"
          >
            Change
          </button>
        </div>
      ) : (
        /* Document Scanner Viewfinder Frame */
        <div
          onClick={() => {
            if (!isUploading) fileInputRef.current?.click();
          }}
          className={`relative group p-4 border rounded-xl cursor-pointer transition-all ${error
            ? "border-red-400 bg-red-50/20 ring-2 ring-red-400/20"
            : isUploading
              ? "bg-neutral-100 border-neutral-300 cursor-not-allowed"
              : "border-neutral-200 bg-neutral-50/80 hover:bg-emerald-50/20 hover:border-emerald-500"
            }`}
        >
          {/* Scanner Viewfinder 4 Corner Brackets */}
          <span className="absolute top-2 left-2 w-3 h-3 border-t-2 border-l-2 border-neutral-400 group-hover:border-emerald-600 rounded-tl-sm transition-colors" />
          <span className="absolute top-2 right-2 w-3 h-3 border-t-2 border-r-2 border-neutral-400 group-hover:border-emerald-600 rounded-tr-sm transition-colors" />
          <span className="absolute bottom-2 left-2 w-3 h-3 border-b-2 border-l-2 border-neutral-400 group-hover:border-emerald-600 rounded-bl-sm transition-colors" />
          <span className="absolute bottom-2 right-2 w-3 h-3 border-b-2 border-r-2 border-neutral-400 group-hover:border-emerald-600 rounded-br-sm transition-colors" />

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0 group-hover:border-emerald-300 transition-colors">
                {isUploading ? (
                  <Loader2 className="w-4 h-4 text-[#00C853] animate-spin" />
                ) : (
                  <Camera className={`w-4 h-4 ${error ? "text-red-500" : "text-neutral-500 group-hover:text-emerald-600"}`} />
                )}
              </div>
              <div>
                <p className={`text-xs font-bold ${error ? "text-red-800" : "text-neutral-800"}`}>
                  {isUploading ? "Uploading..." : `Scan or Upload ${label}`}
                </p>
                <p className="text-[10px] text-neutral-500">
                  {sublabel || "Clear photo with 4 corners visible"}
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-bold px-2.5 py-1 rounded-md shrink-0 border ${error
                ? "text-red-700 bg-red-100/50 border-red-300"
                : "text-neutral-700 bg-white border-neutral-200 group-hover:border-emerald-300 shadow-2xs"
                }`}
            >
              {isUploading ? "Wait..." : "Scan"}
            </span>
          </div>
        </div>
      )}

      {error && (
        <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
          <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

/** Missing Fields Summary Alert Banner (Disabled for clean UI) */
function MissingFieldsAlert({ missingList }: { missingList: string[] }) {
  return null;
}

const normalizeTenDigitPhone = (val?: string) => (val || "").replace(/\D/g, "").slice(-10);

const formatIndianPhone = (val?: string) => {
  const digits = normalizeTenDigitPhone(val);
  return digits ? `+91${digits}` : "";
};

const readRegistrationDraft = (): any => {
  try {
    if (typeof window !== "undefined") {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    }
  } catch { }
  return null;
};

function InlineOtpVerificationBox({
  channelLabel,
  targetLabel,
  otp,
  onOtpChange,
  onVerify,
  onResend,
  countdown,
  verifying,
  invalid,
  invalidHint,
}: {
  channelLabel: string;
  targetLabel: string;
  otp: string;
  onOtpChange: (nextOtp: string) => void;
  onVerify: () => void;
  onResend: () => void;
  countdown: number;
  verifying: boolean;
  invalid: boolean;
  invalidHint: string;
}) {
  return (
    <div className="mt-2.5 p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2 animate-in fade-in duration-200">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-emerald-900 flex items-center gap-1 min-w-0 truncate">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span className="truncate">Enter 6-Digit {channelLabel} sent to {targetLabel}</span>
        </span>
        {countdown > 0 ? (
          <span className="text-[10px] font-mono text-emerald-700 font-bold shrink-0">
            {countdown}s
          </span>
        ) : (
          <button
            type="button"
            onClick={onResend}
            className="text-[10px] font-black text-emerald-800 hover:underline cursor-pointer shrink-0"
          >
            Resend OTP
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={otp}
          onChange={(e) => onOtpChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder="• • • • • •"
          className={`flex-1 px-3 py-2 rounded-xl bg-white border text-center text-sm font-black tracking-widest focus:outline-hidden focus:ring-2 font-mono transition-all ${invalid
            ? "border-red-500 bg-red-50/40 text-red-700 focus:ring-red-300"
            : "border-emerald-300 text-emerald-950 focus:ring-emerald-500"
            }`}
        />
        <button
          type="button"
          disabled={verifying || otp.length !== 6}
          onClick={onVerify}
          className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs transition disabled:opacity-40 flex items-center gap-1 cursor-pointer shadow-xs shrink-0"
        >
          {verifying ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <>
              <Check className="w-3.5 h-3.5 stroke-[3]" />
              <span>Verify Code</span>
            </>
          )}
        </button>
      </div>

      {invalid && (
        <div className="flex items-center gap-1.5 p-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold animate-in fade-in">
          <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
          <span>{invalidHint}</span>
        </div>
      )}
    </div>
  );
}

/* ----------------------------- Main Component ----------------------------- */

export function BusinessRegistrationScreen() {
  const navigate = useNavigate();
  const { session, signIn, hydrating, phone, setPhone } = usePartnerContext();
  const { openLanguageModal, language, t } = useLanguage();

  const [currentStep, setCurrentStep] = useState<number>(() => {
    try {
      if (typeof window !== "undefined") {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          const d = JSON.parse(raw);
          if (typeof d.currentStep === "number" && d.currentStep >= 1 && d.currentStep <= 5) {
            return d.currentStep;
          }
        }
      }
    } catch { }
    return 1;
  });
  const [busy, setBusy] = useState(false);
  const [isDraftHydrated, setIsDraftHydrated] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [missingSummary, setMissingSummary] = useState<string[]>([]);

  // Extended service rate configuration (SLA, Express delivery, notes)
  const [serviceConfigs, setServiceConfigs] = useState<
    Record<
      string,
      {
        price: number;
        unit: string;
        slaHours: number;
        expressAvailable: boolean;
        expressPrice: number;
        expressSlaHours: number;
        notes?: string;
      }
    >
  >({});
  const [editingService, setEditingService] = useState<(MasterCatalogItem & { category?: string }) | null>(null);

  // Re-submission / Correction States
  const [isResubmissionFlow, setIsResubmissionFlow] = useState(false);
  const [rejectionNotice, setRejectionNotice] = useState<string | null>(null);

  // STEP 1: Personal Details
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const ownerName = [firstName.trim(), lastName.trim()].filter(Boolean).join(" ");

  const isGenericPartnerName = (val: string): boolean => {
    const lower = (val || "").trim().toLowerCase();
    return (
      !lower ||
      lower === "partner" ||
      lower === "quickpress partner" ||
      lower === "merchant partner" ||
      lower === "merchant store" ||
      lower === "registered partner" ||
      lower === "partner admin" ||
      lower === "delivery partner" ||
      lower === "delivery captain"
    );
  };

  const setOwnerFullName = (full: string) => {
    const clean = (full || "").trim();
    if (isGenericPartnerName(clean)) return;
    const parts = clean.split(/\s+/);
    const fName = parts[0] || "";
    const lName = parts.slice(1).join(" ") || "";
    if (!isGenericPartnerName(fName)) setFirstName(fName);
    if (!isGenericPartnerName(lName)) setLastName(lName);
  };
  const [mobile, setMobile] = useState(() => {
    const sessionDigits = normalizeTenDigitPhone(phone || session?.phone);
    if (sessionDigits.length === 10) return formatIndianPhone(sessionDigits);
    const d = readRegistrationDraft();
    const draftDigits = normalizeTenDigitPhone(d?.mobile);
    if (draftDigits.length === 10) return formatIndianPhone(draftDigits);
    return "";
  });
  const [verifiedMobile, setVerifiedMobile] = useState<string>(() => {
    const sessionDigits = normalizeTenDigitPhone(phone || session?.phone);
    if (sessionDigits.length === 10) return sessionDigits;
    const d = readRegistrationDraft();
    const draftDigits = normalizeTenDigitPhone(d?.verifiedMobile || d?.mobile);
    if (d?.isPhoneVerified === true && draftDigits.length === 10) return draftDigits;
    return "";
  });
  const [isPhoneVerified, setIsPhoneVerified] = useState<boolean>(() => {
    const sessionDigits = normalizeTenDigitPhone(phone || session?.phone);
    if (sessionDigits.length === 10) return true;
    const d = readRegistrationDraft();
    const draftDigits = normalizeTenDigitPhone(d?.mobile);
    const verifiedDigits = normalizeTenDigitPhone(d?.verifiedMobile || d?.mobile);
    return Boolean(d?.isPhoneVerified === true && draftDigits.length === 10 && draftDigits === verifiedDigits);
  });
  const [isSendingPhoneOtp, setIsSendingPhoneOtp] = useState(false);
  const [isVerifyingPhoneOtp, setIsVerifyingPhoneOtp] = useState(false);
  const [phoneOtp, setPhoneOtp] = useState("");
  const [showPhoneOtpBox, setShowPhoneOtpBox] = useState(false);
  const [phoneOtpCountdown, setPhoneOtpCountdown] = useState(0);
  const [phoneOtpInvalid, setPhoneOtpInvalid] = useState(false);

  const [email, setEmail] = useState<string>(() => {
    const sessionEmail = (session?.email || "").trim().toLowerCase();
    if (sessionEmail) return sessionEmail;
    const d = readRegistrationDraft();
    return typeof d?.email === "string" ? d.email : "";
  });
  const [verifiedEmail, setVerifiedEmail] = useState<string>(() => {
    const sessionEmail = (session?.email || "").trim().toLowerCase();
    if (sessionEmail) return sessionEmail;
    const d = readRegistrationDraft();
    if (d?.isEmailVerified === true) {
      return String(d.verifiedEmail || d.email || "").trim().toLowerCase();
    }
    return "";
  });
  const [verifiedEmailMethod, setVerifiedEmailMethod] = useState<"google" | "otp" | null>(() => {
    if (session?.email) return "google";
    const d = readRegistrationDraft();
    if (d?.isEmailVerified === true) {
      return d.verifiedEmailMethod === "google" ? "google" : "otp";
    }
    return null;
  });
  const [isEmailVerified, setIsEmailVerified] = useState<boolean>(() => {
    if (session?.email) return true;
    const d = readRegistrationDraft();
    if (d?.isEmailVerified === true) {
      const em = String(d.email || "").trim().toLowerCase();
      const vem = String(d.verifiedEmail || d.email || "").trim().toLowerCase();
      return Boolean(em && em === vem);
    }
    return false;
  });
  const [isSendingEmailOtp, setIsSendingEmailOtp] = useState(false);
  const [isVerifyingEmailOtp, setIsVerifyingEmailOtp] = useState(false);
  const [isVerifyingGoogleEmail, setIsVerifyingGoogleEmail] = useState(false);
  const [emailOtp, setEmailOtp] = useState("");
  const [showEmailOtpBox, setShowEmailOtpBox] = useState(false);
  const [emailOtpCountdown, setEmailOtpCountdown] = useState(0);
  const [emailOtpInvalid, setEmailOtpInvalid] = useState(false);
  const [gender, setGender] = useState<"Male" | "Female" | "Other">("Male");
  const [dob, setDob] = useState("");

  // Segmented DOB values for custom picker
  const dobParts = dob ? dob.split("-") : ["", "", ""];
  const dobYear = dobParts[0] || "";
  const dobMonth = dobParts[1] || "";
  const dobDay = dobParts[2] || "";

  const handleDobChange = (part: "year" | "month" | "day", val: string) => {
    const y = part === "year" ? val : dobYear;
    const m = part === "month" ? val : dobMonth;
    const d = part === "day" ? val : dobDay;
    if (y && m && d) {
      setDob(`${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`);
      if (fieldErrors["dob"]) {
        const next = { ...fieldErrors };
        delete next["dob"];
        setFieldErrors(next);
      }
    } else if (y || m || d) {
      setDob(`${y || "2000"}-${(m || "01").padStart(2, "0")}-${(d || "01").padStart(2, "0")}`);
      if (fieldErrors["dob"]) {
        const next = { ...fieldErrors };
        delete next["dob"];
        setFieldErrors(next);
      }
    }
  };
  const [alternatePhone, setAlternatePhone] = useState("");
  const [referralCode, setReferralCode] = useState(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search);
      return (p.get("ref") || "").toUpperCase().trim();
    }
    return "";
  });

  // STEP 2: KYC & Photo
  const [aadhaarNumber, setAadhaarNumber] = useState("");
  const [aadhaarFrontUrl, setAadhaarFrontUrl] = useState("");
  const [aadhaarBackUrl, setAadhaarBackUrl] = useState("");
  const [aadhaarFrontAiVerified, setAadhaarFrontAiVerified] = useState(false);
  const [aadhaarBackAiVerified, setAadhaarBackAiVerified] = useState(false);

  // PAN
  const [panNumber, setPanNumber] = useState("");
  const [panCardUrl, setPanCardUrl] = useState("");
  const [panCardAiVerified, setPanCardAiVerified] = useState(false);

  // Owner Live Photo / Selfie
  const [ownerPhotoUrl, setOwnerPhotoUrl] = useState("");
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [isUploadingOwnerPhoto, setIsUploadingOwnerPhoto] = useState(false);
  const [ownerPhotoLightboxOpen, setOwnerPhotoLightboxOpen] = useState(false);

  // STEP 3: Business Details
  const [shopName, setShopName] = useState("");
  const [businessType, setBusinessType] = useState<string>("Laundry");
  const [experience, setExperience] = useState<string>("1 - 3 years");
  const [gstRegistrationType, setGstRegistrationType] = useState<"unregistered" | "regular">("unregistered");
  const [entityType, setEntityType] = useState<"individual_huf" | "company_llp_firm">("individual_huf");
  const [partnerType, setPartnerType] = useState<"independent" | "regional_chain" | "franchise_collab">("independent");
  const [parentBrandName, setParentBrandName] = useState("");
  const [franchiseNocUrl, setFranchiseNocUrl] = useState("");
  const [hasCommercialTumbleDryer, setHasCommercialTumbleDryer] = useState(false);
  const [deliverySubsidyOwner, setDeliverySubsidyOwner] = useState<"partner" | "platform">("partner");
  const [gstin, setGstin] = useState("");
  const [verifyingGst, setVerifyingGst] = useState(false);
  const [gstVerified, setGstVerified] = useState(false);
  const [shopAddress, setShopAddress] = useState("");
  const [city, setCity] = useState("");
  const [area, setArea] = useState("");
  const [pincode, setPincode] = useState("");
  const [pincodeLoading, setPincodeLoading] = useState(false);
  const [pincodeServiceability, setPincodeServiceability] = useState<PincodeServiceabilityResult | null>(null);
  const [pickedLatitude, setPickedLatitude] = useState<number | null>(() => {
    try {
      if (typeof window !== "undefined") {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          const d = JSON.parse(raw);
          if (typeof d.pickedLatitude === "number" && !isNaN(d.pickedLatitude) && Math.abs(d.pickedLatitude) > 0.01) return d.pickedLatitude;
        }
      }
    } catch { }
    return null;
  });
  const [pickedLongitude, setPickedLongitude] = useState<number | null>(() => {
    try {
      if (typeof window !== "undefined") {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          const d = JSON.parse(raw);
          if (typeof d.pickedLongitude === "number" && !isNaN(d.pickedLongitude) && Math.abs(d.pickedLongitude) > 0.01) return d.pickedLongitude;
        }
      }
    } catch { }
    return null;
  });
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [openingTime, setOpeningTime] = useState("08:00");
  const [closingTime, setClosingTime] = useState("21:00");
  const [weeklyOff, setWeeklyOff] = useState("None (Open 7 Days)");
  const [logoUrl, setLogoUrl] = useState("");
  const [bannerUrl, setBannerUrl] = useState("");
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingBanner, setIsUploadingBanner] = useState(false);
  const [isUploadingGallery, setIsUploadingGallery] = useState(false);

  // STEP 4: Services Specific (Populated dynamically from Backend Category-Wise Master Catalog)
  const [catalogCategories, setCatalogCategories] = useState<MasterCatalogCategory[]>([]);
  const [catalogServices, setCatalogServices] = useState<(MasterCatalogItem & { category?: string })[]>(DEFAULT_SERVICES);
  const [serviceCategoryTab, setServiceCategoryTab] = useState<string>("all");
  const [serviceSearchQuery, setServiceSearchQuery] = useState<string>("");
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [servicePrices, setServicePrices] = useState<Record<string, number>>({
    "Wash & Fold (Per Kg)": 79,
    "Wash & Steam Iron (Per Kg)": 99,
    "Shirt Steam Iron": 15,
    "T-Shirt Steam Iron": 12,
    "Trouser / Jeans Steam Iron": 15,
    "Shirt Dry Clean": 79,
    "Trouser / Jeans Dry Clean": 79,
    "2-Piece Suit Dry Clean": 249,
    "Silk Saree Dry Clean & Roll Polish": 249,
    "Sneakers & Sports Shoes Deep Clean": 249,
    "Single Blanket / Quilt Wash": 249,
  });
  const [serviceTurnarounds, setServiceTurnarounds] = useState<Record<string, number>>({
    "Wash & Fold (Per Kg)": 24,
    "Wash & Steam Iron (Per Kg)": 24,
    "Shirt Steam Iron": 12,
    "T-Shirt Steam Iron": 12,
    "Trouser / Jeans Steam Iron": 12,
    "Shirt Dry Clean": 36,
    "Trouser / Jeans Dry Clean": 36,
    "2-Piece Suit Dry Clean": 48,
    "Silk Saree Dry Clean & Roll Polish": 48,
    "Sneakers & Sports Shoes Deep Clean": 48,
    "Single Blanket / Quilt Wash": 48,
  });
  const [serviceUnits, setServiceUnits] = useState<Record<string, string>>({
    "Wash & Fold (Per Kg)": "kg",
    "Wash & Steam Iron (Per Kg)": "kg",
    "Shirt Steam Iron": "pc",
    "T-Shirt Steam Iron": "pc",
    "Trouser / Jeans Steam Iron": "pc",
    "Steam Ironing": "pc",
    "Shirt Dry Clean": "pc",
    "Trouser / Jeans Dry Clean": "pc",
    "2-Piece Suit Dry Clean": "set",
    "Silk Saree Dry Clean & Roll Polish": "pc",
    "Sneakers & Sports Shoes Deep Clean": "pair",
    "Single Blanket / Quilt Wash": "pc",
  });
  const [pickupRadius, setPickupRadius] = useState<number>(8);
  const [deliveryRadius, setDeliveryRadius] = useState<number>(10);
  const [deliveryFleetMode, setDeliveryFleetMode] = useState<"quickpress_fleet" | "partner_own_fleet">("quickpress_fleet");

  // STEP 5: Bank Details
  const [bankName, setBankName] = useState("State Bank of India (SBI)");
  const [customBankName, setCustomBankName] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [confirmAccountNumber, setConfirmAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [verifyingIfsc, setVerifyingIfsc] = useState(false);
  const [ifscDetails, setIfscDetails] = useState<{ bank: string; branch: string; city: string; state?: string } | null>(null);
  const [chequePhotoUrl, setChequePhotoUrlUrl] = useState("");
  const [chequeAiVerified, setChequeAiVerified] = useState(false);

  // Mobile & Email OTP countdown timers
  useEffect(() => {
    if (phoneOtpCountdown <= 0) return;
    const timer = setInterval(() => {
      setPhoneOtpCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [phoneOtpCountdown]);

  useEffect(() => {
    if (emailOtpCountdown <= 0) return;
    const timer = setInterval(() => {
      setEmailOtpCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [emailOtpCountdown]);

  // Complete any pending Google Redirect email verification (mobile Safari / in-app browser fallback)
  useEffect(() => {
    let active = true;
    void consumePendingGoogleEmailVerification()
      .then((res) => {
        if (!active || !res?.verified || !res.email) return;
        const clean = res.email.trim().toLowerCase();
        setEmail(clean);
        setVerifiedEmail(clean);
        setVerifiedEmailMethod("google");
        setIsEmailVerified(true);
        setShowEmailOtpBox(false);
        setEmailOtpInvalid(false);
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next["email"];
          return next;
        });
        toast.success(`Gmail verified: ${clean} ✓`);
      })
      .catch((err: any) => {
        if (active && err?.message) {
          toast.error(err.message);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSendPhoneOtp = async () => {
    const cleanDigits = normalizeTenDigitPhone(mobile);
    if (cleanDigits.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number first");
      return;
    }
    const formatted = formatIndianPhone(cleanDigits);
    setIsSendingPhoneOtp(true);
    try {
      const res = await sendPartnerPhoneOtp(formatted);
      if (res.ok) {
        setShowPhoneOtpBox(true);
        setPhoneOtpCountdown(60);
        setPhoneOtp("");
        setPhoneOtpInvalid(false);
        toast.success(`6-Digit OTP sent to ${formatted}`);
      } else {
        toast.error(res.message || "Could not send OTP to mobile number");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to send mobile verification OTP");
    } finally {
      setIsSendingPhoneOtp(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    const cleanOtp = phoneOtp.trim();
    const cleanDigits = normalizeTenDigitPhone(mobile);
    if (cleanDigits.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number");
      return;
    }
    if (!cleanOtp || cleanOtp.length !== 6) {
      toast.error("Please enter the 6-digit OTP sent to your phone");
      return;
    }
    const formatted = formatIndianPhone(cleanDigits);
    setIsVerifyingPhoneOtp(true);
    try {
      const res = await verifyPartnerPhoneOtp(formatted, cleanOtp);
      if (res.ok && res.verified) {
        setMobile(formatted);
        setPhone(formatted);
        setVerifiedMobile(cleanDigits);
        setIsPhoneVerified(true);
        setShowPhoneOtpBox(false);
        setPhoneOtpInvalid(false);
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next["mobile"];
          return next;
        });
        toast.success("Mobile number verified successfully! ✓");
      } else {
        setPhoneOtpInvalid(true);
        toast.error(res.message || "Invalid OTP code");
      }
    } catch (err: any) {
      setPhoneOtpInvalid(true);
      toast.error(err?.message || "Invalid or expired OTP");
    } finally {
      setIsVerifyingPhoneOtp(false);
    }
  };

  const handleSendEmailOtp = async () => {
    const clean = email.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      toast.error("Please enter a valid email address first");
      return;
    }
    setIsSendingEmailOtp(true);
    try {
      const senderName = ownerName.trim() || [firstName.trim(), lastName.trim()].filter(Boolean).join(" ") || "Store Partner";
      const res = await sendPartnerEmailOtp(clean, senderName);
      if (res.ok) {
        setShowEmailOtpBox(true);
        setEmailOtpCountdown(60);
        setEmailOtp("");
        setEmailOtpInvalid(false);
        toast.success(`6-Digit OTP sent to ${clean}`);
      } else {
        toast.error(res.message || "Could not send OTP to email");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to send email verification code");
    } finally {
      setIsSendingEmailOtp(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    const clean = email.trim().toLowerCase();
    const cleanOtp = emailOtp.trim();
    if (!cleanOtp || cleanOtp.length !== 6) {
      toast.error("Please enter the 6-digit OTP sent to your email");
      return;
    }
    setIsVerifyingEmailOtp(true);
    try {
      const res = await verifyPartnerEmailOtp(clean, cleanOtp);
      if (res.ok) {
        setVerifiedEmail(clean);
        setVerifiedEmailMethod("otp");
        setIsEmailVerified(true);
        setShowEmailOtpBox(false);
        setEmailOtpInvalid(false);
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next["email"];
          return next;
        });
        toast.success("Business Email verified successfully! ✓");
      } else {
        setEmailOtpInvalid(true);
        toast.error(res.message || "Invalid OTP code");
      }
    } catch (err: any) {
      setEmailOtpInvalid(true);
      toast.error(err?.message || "Invalid or expired OTP");
    } finally {
      setIsVerifyingEmailOtp(false);
    }
  };

  const handleVerifyEmailWithGoogle = async () => {
    setIsVerifyingGoogleEmail(true);
    try {
      const res = await verifyPartnerEmailWithGoogle();
      if (res?.verified && res.email) {
        const clean = res.email.trim().toLowerCase();
        setEmail(clean);
        setVerifiedEmail(clean);
        setVerifiedEmailMethod("google");
        setIsEmailVerified(true);
        setShowEmailOtpBox(false);
        setEmailOtpInvalid(false);
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next["email"];
          return next;
        });
        toast.success(`Gmail verified: ${clean} ✓`);
      } else {
        toast.error(res?.message || "Could not verify Gmail account");
      }
    } catch (err: any) {
      toast.error(err?.message || "Google verification was cancelled or failed");
    } finally {
      setIsVerifyingGoogleEmail(false);
    }
  };

  // Approved cities strictly loaded from server (Zero hardcoded fallback)
  const [approvedCities, setApprovedCities] = useState<string[]>([]);

  // Handle native Android hardware back button and custom dispatch events
  useEffect(() => {
    const handleRegistrationBack = (e: CustomEvent) => {
      // 1. Close map picker if open
      if (showMapPicker) {
        e.preventDefault();
        setShowMapPicker(false);
        return;
      }
      // 2. Close camera modal if open
      if (isCameraModalOpen) {
        e.preventDefault();
        setIsCameraModalOpen(false);
        return;
      }
      // 3. Close email OTP box if open
      if (showEmailOtpBox) {
        e.preventDefault();
        setShowEmailOtpBox(false);
        return;
      }
      // 4. If currentStep > 1, step backwards
      if (currentStep > 1) {
        e.preventDefault();
        setCurrentStep((prev) => prev - 1);
        triggerHaptic();
        return;
      }
      // 5. At Step 1, do NOT preventDefault: useBackNavigation will prompt double-tap to exit!
    };

    window.addEventListener("qp:partner-registration-back", handleRegistrationBack as EventListener);
    return () => {
      window.removeEventListener("qp:partner-registration-back", handleRegistrationBack as EventListener);
    };
  }, [showMapPicker, isCameraModalOpen, showEmailOtpBox, currentStep]);

  // Browser / Hardware Popstate Back Button Handling (matching Rider flow)
  useEffect(() => {
    window.history.replaceState({ page: "partner-registration", step: currentStep }, "");

    const handlePopState = () => {
      if (showMapPicker) {
        setShowMapPicker(false);
        window.history.pushState({ page: "partner-registration", step: currentStep }, "");
        return;
      }
      if (isCameraModalOpen) {
        setIsCameraModalOpen(false);
        window.history.pushState({ page: "partner-registration", step: currentStep }, "");
        return;
      }
      if (currentStep > 1) {
        setCurrentStep((prev) => prev - 1);
        window.history.pushState({ page: "partner-registration", step: currentStep - 1 }, "");
      } else {
        // Prevent accidental history back navigation to /auth
        window.history.pushState({ page: "partner-registration", step: 1 }, "");
        toast("Press back again to exit", { id: "back-exit-toast", duration: 2000 });
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [currentStep, showMapPicker, isCameraModalOpen]);

  // Route protection
  useEffect(() => {
    if (hydrating) return;
    if (!session) {
      navigate({ to: partnerRoutes.auth });
      return;
    }
    const urlParams = new URLSearchParams(window.location.search);
    const isResubmitParam =
      urlParams.get("resubmit") === "true" ||
      urlParams.get("edit") === "true" ||
      (typeof window !== "undefined" && (
        window.sessionStorage?.getItem("qp_partner_resubmit_mode") === "true" ||
        window.localStorage?.getItem("qp_partner_resubmit_mode") === "true"
      ));
    if (session.isOnboarded && !session.isVerified && !isResubmitParam && session.status !== "rejected" && (session as any).kycStatus !== "rejected") {
      navigate({ to: partnerRoutes.registrationSubmitted });
      return;
    }
    if (session.isOnboarded && session.isVerified) {
      navigate({ to: partnerRoutes.dashboard });
      return;
    }
  }, [hydrating, session, navigate]);

  // Load Approved Cities & Master Catalog
  useEffect(() => {
    let alive = true;
    fetchAllowedCities().then((cities) => {
      if (!alive || !Array.isArray(cities)) return;
      const names = cities.map((c) => c.name || c.city || c.id).filter(Boolean);
      if (names.length > 0) setApprovedCities(names);
    }).catch(() => { });

    fetchCategoryWiseMasterCatalog().then(({ categories, services: items }) => {
      if (!alive || !Array.isArray(items) || items.length === 0) return;
      if (Array.isArray(categories) && categories.length > 0) {
        setCatalogCategories(categories);
      }
      const mapped = items.map((s) => {
        const matchDefault = DEFAULT_SERVICES.find(
          (d) => d.id === s.id || d.name.toLowerCase() === s.name.toLowerCase()
        );
        const rawCat = String(s.category || (s as any).categoryName || matchDefault?.category || "").toLowerCase();
        let cat = "wash";
        if (["wash", "dry-clean", "iron", "premium", "shoe-care", "curtain-care", "blanket-care", "carpet-care", "leather-care"].includes(rawCat)) {
          cat = rawCat;
        } else if (rawCat.includes("iron") || rawCat.includes("press")) cat = "iron";
        else if (rawCat.includes("dry")) cat = "dry-clean";
        else if (rawCat.includes("wash") || rawCat.includes("fold") || rawCat.includes("laundry")) cat = "wash";
        else if (rawCat.includes("saree") || rawCat.includes("silk") || rawCat.includes("lehenga") || rawCat.includes("bridal") || rawCat.includes("premium")) cat = "premium";
        else if (rawCat.includes("shoe") || rawCat.includes("footwear")) cat = "shoe-care";
        else if (rawCat.includes("curtain")) cat = "curtain-care";
        else if (rawCat.includes("blanket") || rawCat.includes("quilt") || rawCat.includes("rajai")) cat = "blanket-care";
        else if (rawCat.includes("carpet") || rawCat.includes("rug")) cat = "carpet-care";
        else if (rawCat.includes("leather") || rawCat.includes("bag") || rawCat.includes("purse")) cat = "leather-care";

        return {
          ...s,
          category: cat,
          image: s.image || (s as any).imageUrl || matchDefault?.image || "",
        };
      });
      setCatalogServices(mapped);
      setServicePrices((prev) => {
        const next = { ...prev };
        for (const it of mapped) {
          if (next[it.id] === undefined && Number(it.price) > 0) {
            next[it.id] = it.price;
          }
        }
        return next;
      });
      setServiceTurnarounds((prev) => {
        const next = { ...prev };
        for (const it of mapped) {
          if (next[it.id] === undefined) next[it.id] = it.defaultHours;
        }
        return next;
      });
      setServiceUnits((prev) => {
        const next = { ...prev };
        for (const it of mapped) {
          if (next[it.id] === undefined && it.unit) next[it.id] = it.unit;
        }
        return next;
      });
    }).catch(() => { });

    return () => {
      alive = false;
    };
  }, []);

  // Pre-fill from Session and Verification Status (Re-submission / Draft data)
  useEffect(() => {
    let active = true;
    const urlParams = new URLSearchParams(window.location.search);
    const isResubmitParam =
      urlParams.get("resubmit") === "true" ||
      urlParams.get("edit") === "true" ||
      (typeof window !== "undefined" && (
        window.sessionStorage?.getItem("qp_partner_resubmit_mode") === "true" ||
        window.localStorage?.getItem("qp_partner_resubmit_mode") === "true"
      ));

    // 1. First check LocalStorage draft
    try {
      const savedDraft = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (savedDraft) {
        const d = JSON.parse(savedDraft);
        if (typeof d.currentStep === "number" && d.currentStep >= 1 && d.currentStep <= 5) {
          setCurrentStep(d.currentStep);
        }
        if (typeof d.pickedLatitude === "number" && !isNaN(d.pickedLatitude)) setPickedLatitude(d.pickedLatitude);
        if (typeof d.pickedLongitude === "number" && !isNaN(d.pickedLongitude)) setPickedLongitude(d.pickedLongitude);
        if (d.firstName && !isGenericPartnerName(d.firstName)) setFirstName(d.firstName.trim());
        if (d.lastName && !isGenericPartnerName(d.lastName)) setLastName(d.lastName.trim());
        if (d.ownerName && !d.firstName) setOwnerFullName(d.ownerName);
        if (d.mobile) setMobile(d.mobile);
        if (d.email) setEmail(d.email);
        if (d.isPhoneVerified === true) {
          const dDigits = normalizeTenDigitPhone(d.mobile);
          const vDigits = normalizeTenDigitPhone(d.verifiedMobile || d.mobile);
          if (dDigits.length === 10 && dDigits === vDigits) {
            setVerifiedMobile(vDigits);
            setIsPhoneVerified(true);
          }
        }
        if (d.isEmailVerified === true) {
          const dEm = String(d.email || "").trim().toLowerCase();
          const vEm = String(d.verifiedEmail || d.email || "").trim().toLowerCase();
          if (dEm && dEm === vEm) {
            setVerifiedEmail(vEm);
            setVerifiedEmailMethod(d.verifiedEmailMethod === "google" ? "google" : "otp");
            setIsEmailVerified(true);
          }
        }
        if (d.gender) setGender(d.gender);
        if (d.dob) setDob(d.dob);
        if (d.alternatePhone) setAlternatePhone(d.alternatePhone);
        if (d.aadhaarNumber) setAadhaarNumber(d.aadhaarNumber);
        if (d.aadhaarFrontUrl) setAadhaarFrontUrl(d.aadhaarFrontUrl);
        if (d.aadhaarBackUrl) setAadhaarBackUrl(d.aadhaarBackUrl);
        if (d.panNumber) setPanNumber(d.panNumber);
        if (d.panCardUrl) setPanCardUrl(d.panCardUrl);
        if (d.ownerPhotoUrl) setOwnerPhotoUrl(d.ownerPhotoUrl);
        if (d.shopName) setShopName(d.shopName);
        if (d.businessType) setBusinessType(d.businessType);
        if (d.experience) setExperience(d.experience);
        if (d.gstin) setGstin(d.gstin);
        if (d.shopAddress) setShopAddress(d.shopAddress);
        if (d.city) setCity(d.city);
        if (d.area) setArea(d.area);
        if (d.pincode) setPincode(d.pincode);
        if (d.logoUrl) setLogoUrl(d.logoUrl);
        if (d.bannerUrl) setBannerUrl(d.bannerUrl);
        if (Array.isArray(d.galleryUrls)) setGalleryUrls(d.galleryUrls);
        if (Array.isArray(d.selectedServices)) setSelectedServices(d.selectedServices);
        if (d.servicePrices) setServicePrices(d.servicePrices);
        if (d.serviceTurnarounds) setServiceTurnarounds(d.serviceTurnarounds);
        if (d.serviceUnits) setServiceUnits(d.serviceUnits);
        if (d.serviceConfigs) setServiceConfigs(d.serviceConfigs);
        if (d.bankName) setBankName(d.bankName);
        if (d.customBankName) setCustomBankName(d.customBankName);
        if (d.accountHolder) setAccountHolder(d.accountHolder);
        if (d.accountNumber) {
          setAccountNumber(d.accountNumber);
          setConfirmAccountNumber(d.accountNumber);
        }
        if (d.ifsc) setIfsc(d.ifsc);
        if (d.chequePhotoUrl) setChequePhotoUrlUrl(d.chequePhotoUrl);
      }
      setIsDraftHydrated(true);
    } catch {
      setIsDraftHydrated(true);
    }

    // 2. Fetch server status and draft data
    checkPartnerVerificationStatus()
      .then((statusRes) => {
        if (!active || !statusRes) return;
        if (statusRes.isVerified) {
          toast.success("Account already approved. Opening Dashboard...");
          navigate({ to: partnerRoutes.dashboard, replace: true });
          return;
        }
        if (statusRes.isOnboarded && !isResubmitParam && statusRes.status !== "rejected" && statusRes.kycStatus !== "rejected") {
          navigate({ to: partnerRoutes.registrationSubmitted, replace: true });
          return;
        }

        if (isResubmitParam || statusRes.status === "rejected" || statusRes.kycStatus === "rejected") {
          setIsResubmissionFlow(true);
        }
        if (statusRes.rejectionReason) {
          setRejectionNotice(statusRes.rejectionReason);
        }

        if (statusRes.phone && statusRes.isPhoneVerified) {
          const sDigits = normalizeTenDigitPhone(statusRes.phone);
          if (sDigits.length === 10) {
            setMobile((prev) => prev || formatIndianPhone(sDigits));
            setVerifiedMobile((prev) => prev || sDigits);
            setIsPhoneVerified(true);
          }
        }
        if (statusRes.email && statusRes.isEmailVerified) {
          const sEm = statusRes.email.trim().toLowerCase();
          setEmail((prev) => prev || sEm);
          setVerifiedEmail((prev) => prev || sEm);
          setIsEmailVerified(true);
        }

        if (statusRes.draftData) {
          const d = statusRes.draftData;
          if (d.firstName && !isGenericPartnerName(d.firstName)) setFirstName(d.firstName.trim());
          if (d.lastName && !isGenericPartnerName(d.lastName)) setLastName(d.lastName.trim());
          if (d.ownerName && !d.firstName) setOwnerFullName(d.ownerName);
          if (d.phone || d.mobile) setMobile(d.phone || d.mobile);
          if (d.email) setEmail(d.email);
          if (d.gender) setGender(d.gender);
          if (d.dob) setDob(d.dob);
          if (d.alternatePhone) setAlternatePhone(d.alternatePhone);
          if (d.aadhaar) setAadhaarNumber(d.aadhaar);
          if (d.aadhaarFront) setAadhaarFrontUrl(d.aadhaarFront);
          if (d.aadhaarBack) setAadhaarBackUrl(d.aadhaarBack);
          if (d.pan) setPanNumber(d.pan);
          if (d.panCard) setPanCardUrl(d.panCard);
          if (d.ownerPhoto || d.photo) setOwnerPhotoUrl(d.ownerPhoto || d.photo);
          if (d.shopName || d.businessName) setShopName(d.shopName || d.businessName);
          if (d.businessType || d.category) setBusinessType(d.businessType || d.category);
          if (d.experience) setExperience(d.experience);
          if (d.gstin) setGstin(d.gstin);
          if (d.shopAddress || d.address) setShopAddress(d.shopAddress || d.address);
          if (d.city) setCity(d.city);
          if (d.area) setArea(d.area);
          if (d.pincode) setPincode(d.pincode);
          if (d.logo) setLogoUrl(d.logo);
          if (d.banner) setBannerUrl(d.banner);
          if (Array.isArray(d.gallery)) setGalleryUrls(d.gallery);
          if (Array.isArray(d.services) && d.services.length > 0) setSelectedServices(d.services);
          if (d.servicePrices && typeof d.servicePrices === "object") {
            setServicePrices((prev) => ({ ...prev, ...d.servicePrices }));
          }
          if (d.serviceTurnarounds && typeof d.serviceTurnarounds === "object") {
            setServiceTurnarounds((prev) => ({ ...prev, ...d.serviceTurnarounds }));
          }
          if (d.serviceUnits && typeof d.serviceUnits === "object") {
            setServiceUnits((prev) => ({ ...prev, ...d.serviceUnits }));
          }
          if (d.serviceConfigs && typeof d.serviceConfigs === "object") {
            setServiceConfigs((prev) => ({ ...prev, ...d.serviceConfigs }));
          }
          if (d.bankName) setBankName(d.bankName);
          if (d.accountHolder) setAccountHolder(d.accountHolder);
          if (d.accountNumber) {
            setAccountNumber(d.accountNumber);
            setConfirmAccountNumber(d.accountNumber);
          }
          if (d.ifsc) setIfsc(d.ifsc);
          if (d.chequePhoto) setChequePhotoUrlUrl(d.chequePhoto);
        }
      })
      .catch(() => { });

    return () => {
      active = false;
    };
  }, [navigate]);

  // Pre-fill verified phone / Google email and owner name safely from session
  useEffect(() => {
    if (session) {
      const sDigits = normalizeTenDigitPhone(phone || session.phone);
      if (sDigits.length === 10) {
        const currentDigits = normalizeTenDigitPhone(mobile);
        if (!currentDigits) {
          setMobile(formatIndianPhone(sDigits));
        }
        if (!currentDigits || currentDigits === sDigits) {
          setVerifiedMobile(sDigits);
          setIsPhoneVerified(true);
        }
      }
      if (session.email) {
        const sEm = session.email.trim().toLowerCase();
        const currentEm = email.trim().toLowerCase();
        if (!currentEm) {
          setEmail(sEm);
        }
        if (!currentEm || currentEm === sEm) {
          setVerifiedEmail(sEm);
          setVerifiedEmailMethod((prev) => prev || "google");
          setIsEmailVerified(true);
        }
      }
      if (
        !firstName &&
        session.ownerName &&
        !isGenericPartnerName(session.ownerName) &&
        !/^\+?[\d\s\-()]+$/.test(session.ownerName.trim())
      ) {
        setOwnerFullName(session.ownerName);
      }
    }
  }, [session, phone]);

  // Real-time Pincode Serviceability Check
  useEffect(() => {
    const cleanPin = pincode.trim().replace(/\D/g, "");
    if (cleanPin.length === 6) {
      setPincodeLoading(true);
      checkPincodeServiceability(cleanPin)
        .then((res) => {
          setPincodeServiceability(res);
          if (res.serviceable && res.city) {
            const match = approvedCities.find((c) => c.toLowerCase() === res.city?.toLowerCase());
            if (match) setCity(match);
          }
        })
        .finally(() => setPincodeLoading(false));
    } else {
      setPincodeServiceability(null);
    }
  }, [pincode, approvedCities]);

  // Auto-Save Draft to LocalStorage
  useEffect(() => {
    if (!isDraftHydrated) return;
    const draftPayload = {
      currentStep,
      pickedLatitude,
      pickedLongitude,
      isPhoneVerified,
      verifiedMobile,
      isEmailVerified,
      verifiedEmail,
      verifiedEmailMethod,
      firstName,
      lastName,
      ownerName,
      mobile,
      email,
      gender,
      dob,
      alternatePhone,
      aadhaarNumber,
      aadhaarFrontUrl,
      aadhaarBackUrl,
      panNumber,
      panCardUrl,
      ownerPhotoUrl,
      shopName,
      businessType,
      experience,
      gstin,
      shopAddress,
      city,
      area,
      pincode,
      logoUrl,
      bannerUrl,
      galleryUrls,
      selectedServices,
      servicePrices,
      serviceTurnarounds,
      serviceUnits,
      serviceConfigs,
      bankName,
      customBankName,
      accountHolder,
      accountNumber,
      ifsc,
      chequePhotoUrl,
    };
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftPayload));
    } catch { }
  }, [
    isDraftHydrated,
    currentStep,
    pickedLatitude,
    pickedLongitude,
    isPhoneVerified,
    verifiedMobile,
    isEmailVerified,
    verifiedEmail,
    verifiedEmailMethod,
    firstName,
    lastName,
    ownerName,
    mobile,
    email,
    gender,
    dob,
    alternatePhone,
    aadhaarNumber,
    aadhaarFrontUrl,
    aadhaarBackUrl,
    panNumber,
    panCardUrl,
    ownerPhotoUrl,
    shopName,
    businessType,
    experience,
    gstin,
    shopAddress,
    city,
    area,
    pincode,
    logoUrl,
    bannerUrl,
    galleryUrls,
    selectedServices,
    servicePrices,
    serviceTurnarounds,
    serviceUnits,
    serviceConfigs,
    bankName,
    customBankName,
    accountHolder,
    accountNumber,
    ifsc,
    chequePhotoUrl,
  ]);

  // Synchronize accountHolder with ownerName (same name as Step 1)
  useEffect(() => {
    if (ownerName.trim()) {
      setAccountHolder(ownerName.trim());
    }
  }, [ownerName]);

  /* ------------------- KYC Verification Handlers ------------------- */

  // Verification Handlers

  // 3. GSTIN Verification
  const handleVerifyGst = async () => {
    const clean = gstin.trim().toUpperCase();
    if (clean.length !== 15) {
      toast.error("Please enter a valid 15-character GSTIN");
      return;
    }
    setVerifyingGst(true);
    try {
      const res = await verifyPartnerGst(clean, shopName, ownerName);
      if (res.valid) {
        setGstVerified(true);
        if (res.tradeName && !shopName) setShopName(res.tradeName);
        toast.success(`GSTIN verified: ${res.tradeName || "Active Taxpayer"} ✓`);
      } else {
        toast.error("GSTIN verification failed");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to verify GSTIN");
    } finally {
      setVerifyingGst(false);
    }
  };

  // 4. IFSC Verification (Live RBI registry)
  const autoVerifyIfscCode = async (rawCode?: string) => {
    const clean = (rawCode || ifsc).trim().toUpperCase();
    if (clean.length !== 11) return;
    setVerifyingIfsc(true);
    try {
      const res = await verifyPartnerIfsc(clean);
      if (res.valid && res.bankName) {
        setIfscDetails({
          bank: res.bankName,
          branch: res.branch || "Branch",
          city: res.city || city,
          state: res.state || "",
        });
        const match = INDIAN_BANKS.find((b) => b.toLowerCase().includes(res.bankName.toLowerCase()));
        if (match) setBankName(match);
        else {
          setBankName("Other Bank");
          setCustomBankName(res.bankName);
        }
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next["ifsc"];
          delete next["bankName"];
          return next;
        });
        toast.success(`RBI Verified: ${res.bankName} (${res.branch}) ✓`);
      } else {
        setIfscDetails(null);
        setFieldErrors((prev) => ({ ...prev, ifsc: "Invalid IFSC code according to RBI registry" }));
      }
    } catch (err: any) {
      setIfscDetails(null);
      setFieldErrors((prev) => ({ ...prev, ifsc: err.message || "Could not verify IFSC with RBI" }));
    } finally {
      setVerifyingIfsc(false);
    }
  };

  const handleVerifyIfsc = async () => {
    await autoVerifyIfscCode();
  };



  /* ------------------- Step Navigation & Validation ------------------- */

  const handleNextStep = () => {
    setFieldErrors({});
    setMissingSummary([]);

    if (currentStep === 1) {
      // Step 1: Personal Details
      const errors: Record<string, string> = {};
      const missing: string[] = [];

      if (!firstName.trim() || firstName.trim().length < 2) {
        errors["firstName"] = "Please enter owner first name";
        missing.push("Owner First Name");
      }
      if (!lastName.trim() || lastName.trim().length < 1) {
        errors["lastName"] = "Please enter owner last name";
        missing.push("Owner Last Name");
      }
      const cleanPhone = normalizeTenDigitPhone(mobile);
      if (cleanPhone.length !== 10) {
        errors["mobile"] = "Please enter a valid 10-digit mobile number";
        missing.push("10-Digit Mobile Number");
      } else if (!isPhoneVerified) {
        errors["mobile"] = "Please verify your mobile number via OTP before continuing";
        missing.push("Verified Mobile Number (Phone OTP)");
      }
      if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        errors["email"] = "Please enter a valid email address for statements";
        missing.push("Valid Email Address");
      } else if (!isEmailVerified) {
        errors["email"] = "Please verify your official email via OTP or Verify with Gmail";
        missing.push("Verified Email Address (OTP or Gmail)");
      }

      if (missing.length > 0) {
        setFieldErrors(errors);
        setMissingSummary(missing);
        toast.error(`Please complete ${missing.length} missing fields`);
        triggerHaptic();
        setTimeout(() => {
          document.getElementById("missing-fields-banner")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 50);
        return;
      }

      setCurrentStep(2);
      triggerHaptic();
      toast.success("Personal details saved. Moving to Step 2 (Aadhaar, PAN & Photo)");
    } else if (currentStep === 2) {
      // Step 2: Aadhaar, PAN & Photo
      const errors: Record<string, string> = {};
      const missing: string[] = [];

      const cleanAadhaar = aadhaarNumber.replace(/\D/g, "");
      if (cleanAadhaar.length !== 12) {
        errors["aadhaarNumber"] = "Please enter a valid 12-digit Aadhaar number";
        missing.push("12-Digit Aadhaar Card Number");
      }
      if (!aadhaarFrontUrl) {
        errors["aadhaarFrontUrl"] = "Please upload Aadhaar Card Front photo";
        missing.push("Aadhaar Card Front Photo");
      }
      if (!aadhaarBackUrl) {
        errors["aadhaarBackUrl"] = "Please upload Aadhaar Card Back photo";
        missing.push("Aadhaar Card Back Photo");
      }

      const cleanPan = panNumber.trim().toUpperCase();
      if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(cleanPan)) {
        errors["panNumber"] = "Please enter a valid 10-character PAN number";
        missing.push("Valid 10-Character PAN Number");
      }
      if (!panCardUrl) {
        errors["panCardUrl"] = "Please upload PAN Card photo";
        missing.push("PAN Card Photo");
      }

      if (!ownerPhotoUrl) {
        errors["ownerPhotoUrl"] = "Please take a live selfie or upload owner photo";
        missing.push("Owner Live Photo / Selfie");
      }

      if (missing.length > 0) {
        setFieldErrors(errors);
        setMissingSummary(missing);
        toast.error(`Please complete ${missing.length} required KYC documents`);
        triggerHaptic();
        setTimeout(() => {
          document.getElementById("missing-fields-banner")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 50);
        return;
      }

      setCurrentStep(3);
      triggerHaptic();
      toast.success("KYC documents confirmed. Moving to Step 3 (Business Details)");
    } else if (currentStep === 3) {
      // Step 3: Business Details
      const errors: Record<string, string> = {};
      const missing: string[] = [];

      if (!shopName.trim() || shopName.trim().length < 2) {
        errors["shopName"] = "Please enter store / business name";
        missing.push("Store / Business Name");
      }
      if (!shopAddress.trim() || shopAddress.trim().length < 5) {
        errors["shopAddress"] = "Please enter complete shop address with street and landmark";
        missing.push("Complete Shop Address");
      }
      if (!city.trim()) {
        errors["city"] = "Please select your operating city";
        missing.push("Operating City");
      }
      const cleanPin = pincode.replace(/\D/g, "");
      if (cleanPin.length !== 6) {
        errors["pincode"] = "Please enter a 6-digit Pincode";
        missing.push("6-Digit Store Pincode");
      }
      if (!logoUrl) {
        errors["logoUrl"] = "Please upload Storefront Logo or Signboard Photo";
        missing.push("Store Logo / Signboard Photo");
      }
      if (!bannerUrl) {
        errors["bannerUrl"] = "Please upload Storefront Facade Banner Photo";
        missing.push("Storefront Facade Banner Photo");
      }

      if (missing.length > 0) {
        setFieldErrors(errors);
        setMissingSummary(missing);
        toast.error(`Please complete ${missing.length} store profile details`);
        triggerHaptic();
        setTimeout(() => {
          document.getElementById("missing-fields-banner")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 50);
        return;
      }

      setCurrentStep(4);
      triggerHaptic();
      toast.success("Business details saved. Moving to Step 4 (Services & Pricing)");
    } else if (currentStep === 4) {
      // Step 4: Services Specific
      const errors: Record<string, string> = {};
      const missing: string[] = [];

      if (selectedServices.length === 0) {
        errors["selectedServices"] = "Please select at least 1 service offered by your store";
        missing.push("Select At Least 1 Service");
      } else {
        const unpricedNames = selectedServices
          .filter((sId) => {
            const cfgP = Number(serviceConfigs[sId]?.price ?? 0);
            const directP = Number(servicePrices[sId] ?? 0);
            return cfgP <= 0 && directP <= 0;
          })
          .map((sId) => catalogServices.find((it) => it.id === sId)?.name || sId);
        if (unpricedNames.length > 0) {
          errors["selectedServices"] = `Set a valid ₹ rate (> 0) for: ${unpricedNames.slice(0, 3).join(", ")}`;
          missing.push("Enter ₹ Rate For Selected Services");
        }
      }

      if (missing.length > 0) {
        setFieldErrors(errors);
        setMissingSummary(missing);
        toast.error(errors["selectedServices"] || "Please select your store services");
        triggerHaptic();
        return;
      }

      setCurrentStep(5);
      triggerHaptic();
      toast.success("Services configured. Moving to Step 5 (Bank Account)");
    } else if (currentStep === 5) {
      // Step 5: Bank Details
      const errors: Record<string, string> = {};
      const missing: string[] = [];

      const effectiveBankName = bankName === "Other Bank" ? customBankName.trim() : bankName;
      if (!effectiveBankName) {
        errors["bankName"] = "Please select or enter bank name";
        missing.push("Bank Name");
      }
      if (!accountHolder.trim()) {
        errors["accountHolder"] = "Please enter bank account holder name";
        missing.push("Account Holder Name");
      }
      const cleanAcc = accountNumber.trim();
      if (!cleanAcc || cleanAcc.length < 8) {
        errors["accountNumber"] = "Please enter a valid bank account number";
        missing.push("Bank Account Number");
      }
      if (cleanAcc !== confirmAccountNumber.trim()) {
        errors["confirmAccountNumber"] = "Account numbers do not match";
        missing.push("Matching Account Number Confirmation");
      }
      const cleanIfsc = ifsc.trim().toUpperCase();
      if (cleanIfsc.length !== 11) {
        errors["ifsc"] = "Please enter a valid 11-character IFSC code";
        missing.push("11-Character Bank IFSC Code");
      }
      if (!chequePhotoUrl) {
        errors["chequePhotoUrl"] = "Please upload Cancelled Cheque or Bank Passbook photo";
        missing.push("Cancelled Cheque or Passbook Photo");
      }

      if (missing.length > 0) {
        setFieldErrors(errors);
        setMissingSummary(missing);
        toast.error(`Please complete ${missing.length} banking fields`);
        triggerHaptic();
        return;
      }

      handleSubmitRegistration();
    }
  };

  const handlePrevStep = () => {
    if (currentStep > 1) {
      setCurrentStep((prev) => prev - 1);
      triggerHaptic();
    }
  };

  /* ------------------- Final Registration Submission ------------------- */

  const handleSubmitRegistration = async () => {
    // Validate Step 5 bank fields
    const errors: Record<string, string> = {};
    const missing: string[] = [];

    const effectiveBankName = bankName === "Other Bank" ? customBankName.trim() : bankName;
    if (!effectiveBankName) {
      errors["bankName"] = "Please select or enter bank name";
      missing.push("Bank Name");
    }
    const cleanAccountHolder = accountHolder.trim() || ownerName.trim();
    if (!cleanAccountHolder) {
      errors["accountHolder"] = "Please enter bank account holder name";
      missing.push("Account Holder Name");
    }
    const cleanAcc = accountNumber.trim();
    if (!cleanAcc || cleanAcc.length < 8) {
      errors["accountNumber"] = "Please enter a valid bank account number";
      missing.push("Bank Account Number");
    }
    if (cleanAcc !== confirmAccountNumber.trim()) {
      errors["confirmAccountNumber"] = "Account numbers do not match";
      missing.push("Matching Account Number Confirmation");
    }
    const cleanIfsc = ifsc.trim().toUpperCase();
    if (cleanIfsc.length !== 11) {
      errors["ifsc"] = "Please enter a valid 11-character IFSC code";
      missing.push("11-Character Bank IFSC Code");
    }
    if (!chequePhotoUrl) {
      errors["chequePhotoUrl"] = "Please upload Cancelled Cheque or Bank Passbook photo";
      missing.push("Cancelled Cheque or Passbook Photo");
    }

    const finalCleanPan = panNumber.trim().toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(finalCleanPan)) {
      errors["panNumber"] = "Valid 10-character PAN is mandatory for onboarding";
      missing.push("Valid 10-Character Business/Owner PAN");
    }

    if (missing.length > 0) {
      setFieldErrors(errors);
      setMissingSummary(missing);
      toast.error(`Please complete ${missing.length} banking fields to submit`);
      triggerHaptic();
      return;
    }

    setBusy(true);
    try {
      const cleanPan = panNumber.trim().toUpperCase();
      const cleanAadhaar = aadhaarNumber.replace(/\D/g, "");

      const cleanGstin = gstin.trim().toUpperCase();
      const cleanArea = area.trim();
      const cleanEmail = email.trim().toLowerCase();
      const cleanPhone = mobile.replace(/\D/g, "");
      const cleanAltPhone = alternatePhone.trim();
      const cleanReferral = referralCode ? referralCode.trim().toUpperCase() : "";

      const payload: BusinessRegistrationPayload = {
        businessName: shopName.trim(),
        ownerName: ownerName.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        category: (BUSINESS_TYPES.find((b) => b.id === businessType)?.category || "laundry") as BusinessCategory,
        entityType,
        gstRegistrationType,
        partnerType,
        ...(parentBrandName.trim() ? { parentBrandName: parentBrandName.trim() } : {}),
        ...(franchiseNocUrl.trim() ? { franchiseNocUrl: franchiseNocUrl.trim() } : {}),
        tumbleDryerVerified: hasCommercialTumbleDryer,
        deliverySubsidyOwner,
        ...(cleanGstin ? { gstin: cleanGstin } : {}),
        address: shopAddress.trim(),
        city: city.trim(),
        state: "Uttar Pradesh",
        ...(cleanArea ? { area: cleanArea } : {}),
        pincode: pincode.trim(),
        servicePincodes: [pincode.trim()],
        sectors: cleanArea ? [cleanArea] : ["Central Sector"],
        openingTime,
        closingTime,
        weeklyOff,
        ...(cleanEmail ? { email: cleanEmail } : {}),
        isEmailVerified: Boolean(isEmailVerified),
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        ...(cleanAltPhone ? { alternatePhone: cleanAltPhone } : {}),
        gender,
        ...(dob ? { dob } : {}),
        pan: cleanPan,
        aadhaar: cleanAadhaar,
        ownerPhoto: ownerPhotoUrl,
        aadhaarFront: aadhaarFrontUrl,
        aadhaarBack: aadhaarBackUrl,
        panCard: panCardUrl,
        chequePhoto: chequePhotoUrl,
        experience,
        pickupRadiusKm: pickupRadius,
        deliveryRadiusKm: deliveryRadius,
        deliveryFleetMode,
        usesOwnRiders: deliveryFleetMode === "partner_own_fleet",
        accountHolder: cleanAccountHolder,
        bankName: effectiveBankName,
        accountNumber: cleanAcc,
        ifsc: cleanIfsc,
        ...(logoUrl ? { logo: logoUrl } : {}),
        ...(bannerUrl ? { banner: bannerUrl } : {}),
        gallery: galleryUrls,
        ...(pickedLatitude != null && pickedLongitude != null ? { latitude: pickedLatitude, longitude: pickedLongitude } : {}),
        services: selectedServices.map((sId) => {
          const item = catalogServices.find((it) => it.id === sId) || DEFAULT_SERVICES.find((it) => it.id === sId);
          const cfg = serviceConfigs[sId];
          const price = Number(cfg?.price ?? servicePrices[sId] ?? item?.price ?? 0);
          const unit = cfg?.unit || serviceUnits[sId] || item?.unit || "pc";
          const turnaroundHours = cfg?.slaHours ?? serviceTurnarounds[sId] ?? (item?.defaultHours || 24);
          const expressAvailable = cfg?.expressAvailable ?? false;
          const expressPrice = cfg?.expressPrice ?? (price ? Math.round(price * 1.5) : 0);
          const expressSlaHours = cfg?.expressSlaHours ?? Math.max(4, Math.round(turnaroundHours / 2));
          const notes = cfg?.notes || "";
          return {
            id: sId,
            name: item?.name || sId,
            price,
            regularPrice: price,
            unit,
            turnaroundHours,
            regularSlaHours: turnaroundHours,
            expressAvailable,
            expressPrice,
            expressSlaHours,
            notes,
            category: item?.category || "laundry",
            image: item?.image || "",
            enabled: true,
          };
        }),
        servicePrices,
        serviceTurnarounds,
        serviceUnits,
        serviceConfigs,
        agreementSigned: false,
        agreementStatus: "PENDING_SIGNATURE",
        ...(cleanReferral ? { referral_code: cleanReferral, referralCode: cleanReferral } : {}),
      };

      const result = await registerBusiness(payload);

      // Play success chime & clear local draft
      playPartnerOrderChime();
      triggerHaptic();
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      try {
        sessionStorage.removeItem("qp_partner_resubmit_mode");
        localStorage.removeItem("qp_partner_resubmit_mode");
      } catch { }

      toast.success(
        isResubmissionFlow
          ? "Store application re-submitted successfully for verification!"
          : "Partner registration submitted! Master Merchant Agreement link sent to your email."
      );

      signIn({
        partnerId: result.partnerId,
        phone: result.phone || mobile,
        email: result.email || email,
        businessName: result.businessName || shopName,
        ownerName: ownerName.trim(),
        city,
        isVerified: result.isVerified,
        isOnboarded: true,
      });

      if (result.isVerified) {
        toast.success("Store onboarding completed & live! Welcome to QuickPress Partner Dashboard!");
        navigate({ to: partnerRoutes.dashboard });
      } else {
        navigate({ to: partnerRoutes.registrationSubmitted });
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to submit registration. Please verify all details.");
      triggerHaptic();
    } finally {
      setBusy(false);
    }
  };

  /* ------------------- Filtered Services Catalog ------------------- */

  const dynamicCategoryTabs = useMemo(() => {
    if (catalogCategories.length > 0) {
      return [
        { id: "all", label: `All (${catalogServices.length})` },
        ...catalogCategories.map((c) => ({
          id: c.slug || c.id,
          label: `${c.title} (${c.count})`,
        })),
      ];
    }
    return SERVICE_CATEGORY_TABS.map((c) => ({ id: c.id, label: c.label }));
  }, [catalogCategories, catalogServices.length]);

  const filteredCatalogServices = useMemo(() => {
    return catalogServices.filter((s) => {
      const matchCat =
        serviceCategoryTab === "all" ||
        s.category === serviceCategoryTab ||
        s.categoryId === serviceCategoryTab;

      const q = serviceSearchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        s.name.toLowerCase().includes(q) ||
        (s.desc && s.desc.toLowerCase().includes(q)) ||
        (s.categoryTitle && s.categoryTitle.toLowerCase().includes(q));

      return matchCat && matchSearch;
    });
  }, [catalogServices, serviceCategoryTab, serviceSearchQuery]);

  const toggleService = (id: string) => {
    setSelectedServices((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleLocationPicked = (loc: PickedLocation) => {
    const lat = loc.lat ?? loc.latitude;
    const lng = loc.lng ?? loc.longitude;
    const addr = loc.address ?? loc.formattedAddress ?? "";
    if (lat && lng && !isNaN(lat) && !isNaN(lng)) {
      setPickedLatitude(lat);
      setPickedLongitude(lng);
    }
    if (addr) {
      setShopAddress(addr);
    }
    if (loc.area) {
      setArea(loc.area);
    }
    const cleanPin = (loc.pincode || "").replace(/\D/g, "");
    if (cleanPin.length === 6) {
      setPincode(cleanPin);
    }
    const detectedCity = loc.city || (loc.area && approvedCities.find((c) => c.toLowerCase() === loc.area?.toLowerCase()));
    if (detectedCity) {
      const match = approvedCities.find((c) => c.toLowerCase() === detectedCity.toLowerCase());
      setCity(match || detectedCity);
    }
    setShowMapPicker(false);
    toast.success("Store GPS coordinates & address updated successfully! ✓");
  };

  /* ----------------------------- Render ----------------------------- */

  return (
    <div className="min-h-screen bg-neutral-100 flex flex-col font-sans pb-28">
      <Toaster position="top-center" richColors />

      {/* 1. Sticky Header & Step Progress Container */}
      <div className="sticky top-0 z-40 bg-white border-b border-neutral-200 shadow-xs">
        <header className="px-4 py-3 flex items-center justify-between app-header-safe">
          <div className="flex items-center gap-2 select-none">
            {currentStep > 1 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setCurrentStep((prev) => Math.max(1, prev - 1));
                }}
                className="p-1.5 -ml-1 text-neutral-700 hover:text-neutral-900 bg-neutral-100 hover:bg-neutral-200 rounded-lg transition-colors cursor-pointer"
                aria-label="Go to previous step"
              >
                <ArrowLeft className="w-5 h-5 stroke-[2.5]" />
              </button>
            )}
            <div className="flex items-center gap-0.5">
              <span className="text-xl sm:text-2xl font-black tracking-tight text-neutral-950">
                Quick
              </span>
              <span className="text-xl sm:text-2xl font-black tracking-tight text-[#00C853]">
                Press
              </span>
            </div>
            <span className="h-4 w-[1px] bg-neutral-300 mx-0.5" />
            <span className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-neutral-600">
              PARTNER
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openLanguageModal}
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-neutral-100 hover:bg-neutral-200 border border-neutral-200 text-neutral-800 text-xs font-extrabold rounded-xl transition active:scale-95 shadow-2xs cursor-pointer"
              title="Change Language"
            >
              <Globe className="w-3.5 h-3.5 text-neutral-600 shrink-0" />
              <span className="uppercase">{language}</span>
            </button>
          </div>
        </header>

        {/* Minimalist Executive Stepper */}
        <div className="px-4 pb-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-black text-neutral-800 tracking-tight">
              {t(STEPS[currentStep - 1]?.title || "", STEPS[currentStep - 1]?.title || "")}
            </span>
            <span className="text-[11px] font-bold text-emerald-700">
              {Math.round((currentStep / 5) * 100)}% {t("Completed", "Completed")}
            </span>
          </div>

          <div className="w-full h-1.5 bg-neutral-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#00C853] transition-all duration-300"
              style={{ width: `${(currentStep / 5) * 100}%` }}
            />
          </div>
        </div>
      </div>

      {/* 3. Main Step Body Container */}
      <main className="max-w-xl w-full mx-auto p-4 flex-1">
        {/* Rejection / Resubmission Notification Alert */}
        {rejectionNotice && (
          <div className="mb-4 p-3.5 bg-red-50 border border-red-200 rounded-2xl flex items-start gap-3 text-xs text-red-900 shadow-2xs">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-red-950">Previous Application Correction Request:</p>
              <p className="mt-0.5 text-red-800 font-medium">{rejectionNotice}</p>
              <p className="mt-1.5 text-[10px] text-red-700 font-bold uppercase tracking-wider">
                Please check the highlighted details below, re-upload documents, and re-submit for approval.
              </p>
            </div>
          </div>
        )}

        {!rejectionNotice && isResubmissionFlow && (
          <div className="mb-4 p-3 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-center gap-2.5 text-xs text-indigo-900 shadow-2xs">
            <RotateCcw className="w-4 h-4 text-indigo-600 shrink-0 animate-spin" />
            <span className="font-bold">Editing &amp; Updating Submitted Partner Application Details</span>
          </div>
        )}

        {/* ========================================================
            STEP 1: PERSONAL DETAILS
        ======================================================== */}
        {currentStep === 1 && (
          <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="p-4.5 bg-white border border-neutral-200 rounded-3xl space-y-4 shadow-xs">
              <div className="pb-3 border-b border-neutral-100 flex items-start justify-between">
                <div>
                  <h3 className="text-sm font-black text-neutral-900">Step 1: Personal Details</h3>
                </div>
                <div className="p-2 rounded-2xl bg-emerald-50 text-emerald-700">
                  <UserRound className="w-5 h-5" />
                </div>
              </div>

              {/* Owner First & Last Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    {t("First Name", "First Name")} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFirstName(val);
                      if (fieldErrors["firstName"]) {
                        setFieldErrors((prev) => {
                          const next = { ...prev };
                          delete next["firstName"];
                          return next;
                        });
                      }
                    }}
                    placeholder="e.g. Ramesh"
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold focus:outline-hidden focus:ring-2 transition ${fieldErrors["firstName"]
                      ? "border-red-400 bg-red-50/20 focus:ring-red-400"
                      : "border-neutral-200 focus:border-emerald-500 focus:ring-emerald-100"
                      }`}
                  />
                  {fieldErrors["firstName"] && (
                    <p className="mt-1 text-[10px] font-bold text-red-600">{fieldErrors["firstName"]}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    {t("Last Name", "Last Name")} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLastName(val);
                      if (fieldErrors["lastName"]) {
                        setFieldErrors((prev) => {
                          const next = { ...prev };
                          delete next["lastName"];
                          return next;
                        });
                      }
                    }}
                    placeholder="e.g. Kumar"
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold focus:outline-hidden focus:ring-2 transition ${fieldErrors["lastName"]
                      ? "border-red-400 bg-red-50/20 focus:ring-red-400"
                      : "border-neutral-200 focus:border-emerald-500 focus:ring-emerald-100"
                      }`}
                  />
                  {fieldErrors["lastName"] && (
                    <p className="mt-1 text-[10px] font-bold text-red-600">{fieldErrors["lastName"]}</p>
                  )}
                </div>
              </div>

              {/* Primary Mobile Phone (Prefilled / Verified via OTP) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <label className="block text-xs font-bold text-neutral-700">
                      Primary Mobile Number <span className="text-red-500">*</span>
                    </label>
                    {isPhoneVerified && (
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 flex items-center gap-1">
                        <Check className="w-3 h-3 text-[#00C853] stroke-[3]" /> Verified OTP
                      </span>
                    )}
                  </div>
                  {isPhoneVerified && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsPhoneVerified(false);
                        setVerifiedMobile("");
                        setShowPhoneOtpBox(false);
                        setPhoneOtp("");
                        setPhoneOtpInvalid(false);
                      }}
                      className="text-[10px] font-bold text-neutral-500 hover:text-emerald-700 underline cursor-pointer"
                    >
                      Change Number
                    </button>
                  )}
                </div>

                <div className="relative flex items-center gap-2">
                  <div className="relative flex-1 flex items-center">
                    <span className="absolute left-3.5 text-xs font-bold text-neutral-400">+91</span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      disabled={isPhoneVerified}
                      value={normalizeTenDigitPhone(mobile)}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, "").slice(0, 10);
                        setMobile(digits ? `+91${digits}` : "");
                        setIsPhoneVerified(false);
                        setVerifiedMobile("");
                        setShowPhoneOtpBox(false);
                        setPhoneOtpInvalid(false);
                        if (fieldErrors["mobile"]) {
                          setFieldErrors((prev) => {
                            const next = { ...prev };
                            delete next["mobile"];
                            return next;
                          });
                        }
                      }}
                      placeholder="10-digit mobile number"
                      className={`w-full pl-12 pr-3.5 py-2.5 rounded-xl border text-xs font-semibold focus:outline-hidden focus:ring-2 transition ${isPhoneVerified
                        ? "border-emerald-300 bg-emerald-50/20 text-emerald-950 font-bold"
                        : fieldErrors["mobile"]
                          ? "border-red-400 bg-red-50/20 focus:ring-red-400"
                          : "border-neutral-200 focus:border-emerald-500 focus:ring-emerald-100"
                        }`}
                    />
                  </div>

                  {!isPhoneVerified && (
                    <button
                      type="button"
                      disabled={isSendingPhoneOtp || normalizeTenDigitPhone(mobile).length !== 10 || phoneOtpCountdown > 0}
                      onClick={handleSendPhoneOtp}
                      className="px-3.5 py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs shrink-0 transition disabled:opacity-40 flex items-center gap-1.5 cursor-pointer shadow-2xs"
                    >
                      {isSendingPhoneOtp ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Sending...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {phoneOtpCountdown > 0
                              ? `Resend (${phoneOtpCountdown}s)`
                              : showPhoneOtpBox
                                ? "Resend OTP"
                                : "Verify Phone"}
                          </span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {fieldErrors["mobile"] && (
                  <p className="mt-1 text-[10px] font-bold text-red-600">{fieldErrors["mobile"]}</p>
                )}

                {showPhoneOtpBox && !isPhoneVerified && (
                  <InlineOtpVerificationBox
                    channelLabel="OTP"
                    targetLabel={formatIndianPhone(mobile)}
                    otp={phoneOtp}
                    onOtpChange={(nextOtp) => {
                      if (phoneOtpInvalid) setPhoneOtpInvalid(false);
                      setPhoneOtp(nextOtp);
                    }}
                    onVerify={handleVerifyPhoneOtp}
                    onResend={handleSendPhoneOtp}
                    countdown={phoneOtpCountdown}
                    verifying={isVerifyingPhoneOtp}
                    invalid={phoneOtpInvalid}
                    invalidHint="Invalid OTP code ✕ Please check SMS / WhatsApp on your phone and enter the 6-digit code."
                  />
                )}
              </div>

              {/* Email Address (Verified via Google or 6-Digit Email OTP) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <label className="block text-xs font-bold text-neutral-700">
                      Official Email Address <span className="text-red-500">*</span>
                    </label>
                    {isEmailVerified && (
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 flex items-center gap-1">
                        <Check className="w-3 h-3 text-[#00C853] stroke-[3]" />
                        {verifiedEmailMethod === "google" ? "Verified via Google" : "Verified"}
                      </span>
                    )}
                  </div>
                  {isEmailVerified && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsEmailVerified(false);
                        setVerifiedEmail("");
                        setVerifiedEmailMethod(null);
                        setShowEmailOtpBox(false);
                        setEmailOtp("");
                        setEmailOtpInvalid(false);
                      }}
                      className="text-[10px] font-bold text-neutral-500 hover:text-emerald-700 underline cursor-pointer"
                    >
                      Change Email
                    </button>
                  )}
                </div>

                <div className="relative flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type="email"
                      value={email}
                      disabled={isEmailVerified}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setIsEmailVerified(false);
                        setVerifiedEmail("");
                        setVerifiedEmailMethod(null);
                        setShowEmailOtpBox(false);
                        setEmailOtpInvalid(false);
                        if (fieldErrors["email"]) {
                          setFieldErrors((prev) => {
                            const next = { ...prev };
                            delete next["email"];
                            return next;
                          });
                        }
                      }}
                      placeholder="official.laundry@gmail.com"
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold focus:outline-hidden focus:ring-2 transition ${isEmailVerified
                        ? "border-emerald-300 bg-emerald-50/20 text-emerald-950 font-bold"
                        : fieldErrors["email"]
                          ? "border-red-400 bg-red-50/20 focus:ring-red-400"
                          : "border-neutral-200 focus:border-emerald-500 focus:ring-emerald-100"
                        }`}
                    />
                  </div>

                  {!isEmailVerified && (
                    <button
                      type="button"
                      disabled={isSendingEmailOtp || !email.trim() || !email.includes("@") || emailOtpCountdown > 0}
                      onClick={handleSendEmailOtp}
                      className="px-3.5 py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs shrink-0 transition disabled:opacity-40 flex items-center gap-1.5 cursor-pointer shadow-2xs"
                    >
                      {isSendingEmailOtp ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Sending...</span>
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          <span>{emailOtpCountdown > 0 ? `Resend (${emailOtpCountdown}s)` : showEmailOtpBox ? "Resend Code" : "Verify Email"}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {!isEmailVerified && (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-neutral-500">
                      Or verify instantly without typing an OTP:
                    </span>
                    <button
                      type="button"
                      disabled={isVerifyingGoogleEmail}
                      onClick={handleVerifyEmailWithGoogle}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-800 font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50 shrink-0"
                    >
                      {isVerifyingGoogleEmail ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                          <span>Verifying Gmail...</span>
                        </>
                      ) : (
                        <>
                          <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z" />
                            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                          </svg>
                          <span>Verify with Gmail</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {fieldErrors["email"] && (
                  <p className="mt-1 text-[10px] font-bold text-red-600">{fieldErrors["email"]}</p>
                )}

                {/* Inline Email OTP Box */}
                {showEmailOtpBox && !isEmailVerified && (
                  <InlineOtpVerificationBox
                    channelLabel="OTP"
                    targetLabel={email}
                    otp={emailOtp}
                    onOtpChange={(nextOtp) => {
                      if (emailOtpInvalid) setEmailOtpInvalid(false);
                      setEmailOtp(nextOtp);
                    }}
                    onVerify={handleVerifyEmailOtp}
                    onResend={handleSendEmailOtp}
                    countdown={emailOtpCountdown}
                    verifying={isVerifyingEmailOtp}
                    invalid={emailOtpInvalid}
                    invalidHint="Invalid OTP code ✕ Please check your email inbox and enter the 6-digit code."
                  />
                )}
              </div>

              {/* Gender Selection */}
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1.5">Gender</label>
                <div className="grid grid-cols-3 gap-2">
                  {(["Male", "Female", "Other"] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGender(g)}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${gender === g
                        ? "bg-emerald-50 border-emerald-500 text-emerald-800 shadow-2xs"
                        : "bg-neutral-50/60 border-neutral-200 text-neutral-600 hover:bg-neutral-100"
                        }`}
                    >
                      {gender === g && <Check className="w-3 h-3 text-emerald-600" />}
                      <span>{g}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Segmented Date of Birth (DD / MM / YYYY) */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    Date of Birth <span className="text-red-500">*</span>
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="relative">
                      <span className="absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">Day</span>
                      <select
                        value={dobDay}
                        onChange={(e) => handleDobChange("day", e.target.value)}
                        className="w-full h-11 pt-4 pb-1 px-2.5 bg-neutral-50/70 hover:bg-neutral-50 border border-neutral-200 focus:border-[#00C853] focus:bg-white rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all cursor-pointer"
                      >
                        <option value="">DD</option>
                        {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0")).map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </div>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">Month</span>
                      <select
                        value={dobMonth}
                        onChange={(e) => handleDobChange("month", e.target.value)}
                        className="w-full h-11 pt-4 pb-1 px-2.5 bg-neutral-50/70 hover:bg-neutral-50 border border-neutral-200 focus:border-[#00C853] focus:bg-white rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all cursor-pointer"
                      >
                        <option value="">MM</option>
                        {[
                          { num: "01", name: "Jan" },
                          { num: "02", name: "Feb" },
                          { num: "03", name: "Mar" },
                          { num: "04", name: "Apr" },
                          { num: "05", name: "May" },
                          { num: "06", name: "Jun" },
                          { num: "07", name: "Jul" },
                          { num: "08", name: "Aug" },
                          { num: "09", name: "Sep" },
                          { num: "10", name: "Oct" },
                          { num: "11", name: "Nov" },
                          { num: "12", name: "Dec" },
                        ].map((m) => (
                          <option key={m.num} value={m.num}>{m.num} - {m.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">Year</span>
                      <select
                        value={dobYear}
                        onChange={(e) => handleDobChange("year", e.target.value)}
                        className="w-full h-11 pt-4 pb-1 px-2.5 bg-neutral-50/70 hover:bg-neutral-50 border border-neutral-200 focus:border-[#00C853] focus:bg-white rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all cursor-pointer"
                      >
                        <option value="">YYYY</option>
                        {Array.from({ length: 55 }, (_, i) => String(2007 - i)).map((y) => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {fieldErrors["dob"] && (
                    <p className="mt-1 text-[11px] font-semibold text-red-500">{fieldErrors["dob"]}</p>
                  )}
                </div>

                {/* Alternate Mobile */}
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">Emergency / Alt. Mobile</label>
                  <input
                    type="tel"
                    value={alternatePhone}
                    onChange={(e) => setAlternatePhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                    placeholder="Optional 10-digit number"
                    className="w-full px-3 py-2 rounded-xl border border-neutral-200 text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-emerald-100"
                  />
                </div>
              </div>

              {/* Partner Referral Code (Optional) */}
              <div className="pt-2 border-t border-neutral-100">
                <label className="block text-xs font-bold text-neutral-800 mb-1">
                  Partner Referral Code <span className="text-[10px] text-neutral-400 font-normal">(Optional)</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value.toUpperCase().trim())}
                    placeholder="e.g. QP-PRT-ABCD"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 text-xs font-mono font-bold tracking-wider uppercase focus:outline-hidden focus:ring-2 focus:ring-emerald-100 bg-neutral-50/50"
                  />
                </div>
                <p className="mt-1 text-[10px] text-neutral-500">
                  Referred by another laundromat? Enter their code so they receive their weekly referral reward!
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 2: AADHAAR, PAN & PHOTO (KYC)
        ======================================================== */}
        {currentStep === 2 && (
          <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-200">
            {/* 1. Aadhaar Card Card */}
            <div className="p-4.5 bg-white border border-neutral-200 rounded-3xl space-y-3.5 shadow-xs">
              <div className="flex items-center justify-between pb-2 border-b border-neutral-100">
                <div className="flex items-center gap-2">
                  <div className="size-8 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
                    <IdCard className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-neutral-900">{t("1. UIDAI Aadhaar Verification", "1. UIDAI Aadhaar Verification")}</h3>
                    <p className="text-[10px] text-neutral-500 font-medium">{t("12-Digit Government Aadhaar Card Number", "12-Digit Government Aadhaar Card Number")}</p>
                  </div>
                </div>
                {aadhaarNumber.replace(/\D/g, "").length === 12 && (
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <BadgeCheck className="w-3 h-3 text-[#00C853]" /> {t("Valid 12 Digits ✓", "12 Digits Valid ✓")}
                  </span>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  {t("12-Digit Aadhaar Card Number", "12-Digit Aadhaar Card Number")} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  maxLength={14}
                  value={aadhaarNumber
                    .replace(/\D/g, "")
                    .slice(0, 12)
                    .replace(/(\d{4})/g, "$1 ")
                    .trim()}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/\D/g, "").slice(0, 12);
                    setAadhaarNumber(clean);
                    if (fieldErrors["aadhaarNumber"]) {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next["aadhaarNumber"];
                        return next;
                      });
                    }
                  }}
                  placeholder="XXXX XXXX XXXX"
                  className={`w-full px-3.5 py-2.5 font-mono rounded-xl border text-xs tracking-wider font-semibold focus:outline-hidden focus:ring-2 transition ${fieldErrors["aadhaarNumber"]
                    ? "border-red-400 bg-red-50/20"
                    : "border-neutral-200 focus:border-emerald-500 focus:ring-emerald-100"
                    }`}
                />
              </div>

              {/* Aadhaar Photos (Front & Back with Live AI Camera Scanner) */}
              <div className="grid grid-cols-1 gap-3.5 pt-1">
                <KycDocumentCaptureCard
                  label={t("Aadhaar Front Photo", "Aadhaar Front Photo")}
                  sublabel={t(
                    "Scan Front side showing your photo, name & 12-digit number",
                    "Scan Front side showing your photo, name & 12-digit number"
                  )}
                  docType="aadhaar_front"
                  value={aadhaarFrontUrl}
                  isVerified={aadhaarFrontAiVerified}
                  expectedNumber={aadhaarNumber}
                  onChange={(url) => {
                    setAadhaarFrontUrl(url);
                    if (fieldErrors["aadhaarFrontUrl"]) {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next["aadhaarFrontUrl"];
                        return next;
                      });
                    }
                  }}
                  onVerifiedChange={(verified, analysis) => {
                    setAadhaarFrontAiVerified(verified);
                    const extractedAadhaar = analysis?.extracted?.aadhaarNumber || "";
                    if (verified && extractedAadhaar.length === 12 && !aadhaarNumber.replace(/\D/g, "")) {
                      setAadhaarNumber(extractedAadhaar);
                      toast.success("12-digit Aadhaar number auto-filled from card ✓");
                    }
                  }}
                  required
                  error={fieldErrors["aadhaarFrontUrl"]}
                  compressImage={compressImage}
                />
                <KycDocumentCaptureCard
                  label={t("Aadhaar Back Photo", "Aadhaar Back Photo")}
                  sublabel={t(
                    "Scan Back side showing UIDAI QR code & full address",
                    "Scan Back side showing UIDAI QR code & full address"
                  )}
                  docType="aadhaar_back"
                  value={aadhaarBackUrl}
                  isVerified={aadhaarBackAiVerified}
                  expectedNumber={aadhaarNumber}
                  onChange={(url) => {
                    setAadhaarBackUrl(url);
                    if (fieldErrors["aadhaarBackUrl"]) {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next["aadhaarBackUrl"];
                        return next;
                      });
                    }
                  }}
                  onVerifiedChange={(verified) => setAadhaarBackAiVerified(verified)}
                  required
                  error={fieldErrors["aadhaarBackUrl"]}
                  compressImage={compressImage}
                />
              </div>
            </div>

            {/* 2. Income Tax PAN Card */}
            <div className="p-4.5 bg-white border border-neutral-200 rounded-3xl space-y-3.5 shadow-xs">
              <div className="flex items-center justify-between pb-2 border-b border-neutral-100">
                <div className="flex items-center gap-2">
                  <div className="size-8 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-neutral-900">{t("2. Business PAN Card", "2. Business PAN Card")}</h3>
                    <p className="text-[10px] text-neutral-500 font-medium">{t("Income Tax Department PAN identification", "Income Tax Department PAN identification")}</p>
                  </div>
                </div>
                {/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(panNumber.trim().toUpperCase()) && (
                  <span className="text-[10px] font-bold text-purple-800 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <BadgeCheck className="w-3 h-3 text-purple-600" /> {t("Valid PAN Format ✓", "Valid PAN Format ✓")}
                  </span>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                  10-Character PAN Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={panNumber}
                  onChange={(e) => {
                    const clean = e.target.value.toUpperCase().slice(0, 10);
                    setPanNumber(clean);
                    if (fieldErrors["panNumber"]) {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next["panNumber"];
                        return next;
                      });
                    }
                  }}
                  placeholder="ABCDE1234F"
                  className={`w-full px-3.5 py-2.5 font-mono uppercase rounded-xl border text-xs tracking-wider font-semibold focus:outline-hidden focus:ring-2 transition ${fieldErrors["panNumber"]
                    ? "border-red-400 bg-red-50/20"
                    : "border-neutral-200 focus:border-emerald-500 focus:ring-emerald-100"
                    }`}
                />
              </div>

              <KycDocumentCaptureCard
                label="PAN Card Photo"
                sublabel="Scan physical PAN Card — AI verifies format & clarity"
                docType="pan_card"
                value={panCardUrl}
                isVerified={panCardAiVerified}
                expectedNumber={panNumber}
                onChange={(url) => {
                  setPanCardUrl(url);
                  if (fieldErrors["panCardUrl"]) {
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next["panCardUrl"];
                      return next;
                    });
                  }
                }}
                onVerifiedChange={(verified, analysis) => {
                  setPanCardAiVerified(verified);
                  const extractedPan = analysis?.extracted?.panNumber || "";
                  if (verified && extractedPan.length === 10 && !panNumber.trim()) {
                    setPanNumber(extractedPan);
                    toast.success("PAN number auto-filled from card ✓");
                  }
                }}
                required
                error={fieldErrors["panCardUrl"]}
                compressImage={compressImage}
              />
            </div>

            {/* 3. Owner Live Photo / Selfie */}
            <div className="p-4.5 bg-white border border-neutral-200 rounded-3xl space-y-3.5 shadow-xs">
              <div className="flex items-center justify-between pb-2 border-b border-neutral-100">
                <div className="flex items-center gap-2">
                  <div className="size-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                    <Camera className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-neutral-900">3. Store Owner Live Photo / Selfie</h3>
                    <p className="text-[10px] text-neutral-500 font-medium">
                      Capture official profile photo with device camera
                    </p>
                  </div>
                </div>
                {ownerPhotoUrl && (
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Check className="w-3 h-3 text-[#00C853]" /> Photo Saved
                  </span>
                )}
              </div>

              {ownerPhotoUrl ? (
                <div className="p-3 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/40 via-white to-white flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setOwnerPhotoLightboxOpen(true)}
                    className="group relative size-16 rounded-2xl overflow-hidden border border-neutral-300 shrink-0 cursor-pointer"
                    title="Inspect owner photo"
                  >
                    <img src={ownerPhotoUrl} alt="Owner" className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/35 flex items-center justify-center transition-colors">
                      <Eye className="w-4 h-4 text-white opacity-0 group-hover:opacity-100" />
                    </div>
                  </button>
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="text-xs font-black text-neutral-900">Owner Live Photo Captured</p>
                    <p className="text-[10px] text-emerald-700 font-semibold">Live facial check ready ✓</p>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setIsCameraModalOpen(true)}
                        className="px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-[10px] font-bold flex items-center gap-1 transition cursor-pointer"
                      >
                        <Camera className="w-3 h-3 text-emerald-400" />
                        <span>Retake</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setOwnerPhotoUrl("")}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-red-50 border border-neutral-200 text-neutral-600 hover:text-red-600 text-[10px] font-bold transition cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setIsCameraModalOpen(true)}
                    className="w-full py-3.5 px-4 rounded-2xl bg-primary hover:bg-primary-dark text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-primary/20 active:scale-95 transition cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    Open Camera &amp; Take Live Selfie
                  </button>

                  <div className="text-center">
                    <span className="text-[10px] font-semibold text-neutral-400">or upload from device:</span>
                  </div>

                  <DocumentUploadSlot
                    label="Upload Owner Photo from Device"
                    sublabel="Upload high quality portrait photo"
                    docType="owner_photo"
                    value={ownerPhotoUrl}
                    onChange={setOwnerPhotoUrl}
                    isUploading={isUploadingOwnerPhoto}
                    setIsUploading={setIsUploadingOwnerPhoto}
                    error={fieldErrors["ownerPhotoUrl"]}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 3: BUSINESS DETAILS & STORE PROFILE
        ======================================================== */}
        {currentStep === 3 && (
          <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="p-4.5 bg-white border border-neutral-200 rounded-3xl space-y-4 shadow-xs">
              <div className="pb-3 border-b border-neutral-100 flex items-start justify-between">
                <div>
                  <h3 className="text-sm font-black text-neutral-900">Step 3: Business &amp; Store Details</h3>
                </div>
                <div className="p-2 rounded-2xl bg-emerald-50 text-emerald-700">
                  <Store className="w-5 h-5" />
                </div>
              </div>

              {/* Store Name */}
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Store / Business Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="e.g. QuickPress Laundry Club"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold focus:outline-hidden focus:ring-2 transition ${fieldErrors["shopName"]
                    ? "border-red-400 bg-red-50/20"
                    : "border-neutral-200 focus:border-emerald-500 focus:ring-emerald-100"
                    }`}
                />
              </div>

              {/* Business Type / Category */}
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1.5">
                  Business Category <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {BUSINESS_TYPES.map((bt) => (
                    <button
                      key={bt.id}
                      type="button"
                      onClick={() => setBusinessType(bt.id)}
                      className={`p-2.5 rounded-xl border text-left text-xs font-bold transition flex items-center justify-between ${businessType === bt.id
                        ? "bg-emerald-50 border-emerald-500 text-emerald-900 shadow-2xs"
                        : "bg-neutral-50/60 border-neutral-200 text-neutral-600 hover:bg-neutral-100"
                        }`}
                    >
                      <span>{bt.label}</span>
                      {businessType === bt.id && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                    </button>
                  ))}
                </div>
              </div>

              {/* Experience & Optional GSTIN */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">Years in Industry</label>
                  <select
                    value={experience}
                    onChange={(e) => setExperience(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-neutral-200 text-xs font-semibold bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-100"
                  >
                    {EXPERIENCE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-neutral-700">Entity Type (Sec 194-O)</label>
                    <span className="text-[10px] text-neutral-400">TDS Compliance</span>
                  </div>
                  <select
                    value={entityType}
                    onChange={(e) => setEntityType(e.target.value as "individual_huf" | "company_llp_firm")}
                    className="w-full px-3 py-2 rounded-xl border border-neutral-200 text-xs font-semibold bg-white mb-2"
                  >
                    <option value="individual_huf">Individual / HUF (Proprietorship)</option>
                    <option value="company_llp_firm">Company / LLP / Partnership Firm</option>
                  </select>

                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-neutral-700">GST Registration Status</label>
                    <span className="text-[10px] text-neutral-400">Option A Tax Compliance</span>
                  </div>
                  <select
                    value={gstRegistrationType}
                    onChange={(e) => setGstRegistrationType(e.target.value as "unregistered" | "regular")}
                    className="w-full px-3 py-2 rounded-xl border border-neutral-200 text-xs font-semibold bg-white mb-2"
                  >
                    <option value="unregistered">Unregistered (&lt; ₹20L turnover · 0% item GST)</option>
                    <option value="regular">Regular GSTIN (18% item GST + 0.5% TCS)</option>
                  </select>
                  <p className="text-[10px] text-neutral-500 mb-2">
                    Note: Sec 10(2A) Composition dealers cannot sell services through e-commerce platforms.
                  </p>
                  {gstRegistrationType !== "unregistered" && (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        maxLength={15}
                        value={gstin}
                        onChange={(e) => {
                          setGstin(e.target.value.toUpperCase());
                          if (gstVerified) setGstVerified(false);
                        }}
                        placeholder="15-digit GSTIN"
                        className="flex-1 px-3 py-2 font-mono uppercase rounded-xl border border-neutral-200 text-xs font-semibold"
                      />
                      {gstin.length === 15 && !gstVerified && (
                        <button
                          type="button"
                          onClick={handleVerifyGst}
                          disabled={verifyingGst}
                          className="px-2.5 py-2 bg-primary hover:bg-primary-dark text-white rounded-xl text-xs font-bold cursor-pointer"
                        >
                          {verifyingGst ? <Loader2 className="w-3 h-3 animate-spin" /> : "Verify"}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Complete Store Address */}
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Full Store Address <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={2}
                  value={shopAddress}
                  onChange={(e) => setShopAddress(e.target.value)}
                  placeholder="Shop No., Ground Floor, Main Market, Landmark near Clock Tower..."
                  className={`w-full px-3.5 py-2 rounded-xl border text-xs font-medium focus:outline-hidden focus:ring-2 transition ${fieldErrors["shopAddress"]
                    ? "border-red-400 bg-red-50/20"
                    : "border-neutral-200 focus:border-emerald-500 focus:ring-emerald-100"
                    }`}
                />
              </div>

              {/* City, Area & Pincode */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    City <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-neutral-200 text-xs font-semibold bg-white"
                  >
                    <option value="">-- Select Operating City --</option>
                    {approvedCities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">Area / Sector</label>
                  <input
                    type="text"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="e.g. Gandhi Chowk"
                    className="w-full px-3 py-2 rounded-xl border border-neutral-200 text-xs font-medium"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    Pincode <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="207123"
                    className="w-full px-3 py-2 font-mono rounded-xl border border-neutral-200 text-xs font-bold text-center"
                  />
                </div>
              </div>

              {/* Pincode Serviceability Indicator */}
              {pincodeServiceability && (
                <div
                  className={`p-2.5 rounded-xl text-xs flex items-center justify-between border ${pincodeServiceability.serviceable
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-amber-50 border-amber-200 text-amber-800"
                    }`}
                >
                  <span className="font-semibold flex items-center gap-1.5">
                    {pincodeServiceability.serviceable ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    )}
                    {pincodeServiceability.serviceable
                      ? `Serviceable Territory (${pincodeServiceability.city || city})`
                      : `Service pending launch in ${pincode}`}
                  </span>
                  <span className="text-[10px] font-bold uppercase">
                    {pincodeServiceability.serviceable ? "Instant Active" : "Waitlist"}
                  </span>
                </div>
              )}

              {/* Interactive Store GPS Pinpoint Card for Rider Navigation */}
              <div className="p-3.5 bg-gradient-to-r from-emerald-500/5 via-neutral-50 to-emerald-500/5 border border-emerald-500/20 rounded-2xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="size-10 rounded-xl bg-emerald-600/10 text-emerald-600 flex items-center justify-center shrink-0 ring-4 ring-emerald-500/10">
                    <MapPin className="w-5 h-5 stroke-[2.4]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-xs font-black text-neutral-900">Store Location (Google Maps)</p>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-black bg-emerald-600/10 text-emerald-700">
                        <Check className="size-2.5 stroke-[3]" /> Pin Set on Google Maps
                      </span>
                    </div>
                    <p className="text-xs font-bold text-neutral-800 mt-0.5 line-clamp-2">
                      {shopAddress || "Location picked accurately on Google Maps"}
                    </p>
                    <p className="text-[10px] text-emerald-700 font-semibold mt-0.5 flex items-center gap-1">
                      <Check className="size-3 text-emerald-600" />
                      <span>Captains will navigate directly to your shop entrance</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMapPicker(true)}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold rounded-xl transition shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Pick on Map</span>
                </button>
              </div>

              {/* Store Timings */}
              <div className="p-3.5 bg-neutral-50/70 border border-neutral-200 rounded-2xl space-y-2.5">
                <p className="text-xs font-bold text-neutral-900 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-emerald-600" /> Store Operating Schedule
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[10px] font-bold text-neutral-500 uppercase">Opening Time</label>
                    <input
                      type="time"
                      value={openingTime}
                      onChange={(e) => setOpeningTime(e.target.value)}
                      className="w-full mt-0.5 px-2.5 py-1.5 rounded-lg border border-neutral-200 text-xs font-semibold bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-neutral-500 uppercase">Closing Time</label>
                    <input
                      type="time"
                      value={closingTime}
                      onChange={(e) => setClosingTime(e.target.value)}
                      className="w-full mt-0.5 px-2.5 py-1.5 rounded-lg border border-neutral-200 text-xs font-semibold bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-neutral-500 uppercase">Weekly Off</label>
                    <select
                      value={weeklyOff}
                      onChange={(e) => setWeeklyOff(e.target.value)}
                      className="w-full mt-0.5 px-2.5 py-1.5 rounded-lg border border-neutral-200 text-xs font-semibold bg-white"
                    >
                      {DAYS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Store Profile Photos */}
              <div className="space-y-3 pt-2">
                <DocumentUploadSlot
                  label="Shop Photo / Store Logo"
                  sublabel="Shown as your store profile photo on Customer App"
                  docType="store_logo"
                  value={logoUrl}
                  onChange={setLogoUrl}
                  isUploading={isUploadingLogo}
                  setIsUploading={setIsUploadingLogo}
                  required
                  error={fieldErrors["logoUrl"]}
                />
                <DocumentUploadSlot
                  label="Shop Cover Banner"
                  sublabel="Shown as the wide top cover banner to Customers (editable later in Outlet Edit)"
                  docType="store_banner"
                  value={bannerUrl}
                  onChange={setBannerUrl}
                  isUploading={isUploadingBanner}
                  setIsUploading={setIsUploadingBanner}
                  required
                  error={fieldErrors["bannerUrl"]}
                />

                {(logoUrl || bannerUrl) && (
                  <div className="rounded-2xl border border-neutral-200 bg-neutral-50/70 p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold text-neutral-600">
                      <span>Live Customer App Storefront Preview</span>
                      <span className="text-[10px] font-semibold text-[#0055FF]">Customer View</span>
                    </div>
                    <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
                      <div className="relative h-24 w-full bg-zinc-900 overflow-hidden">
                        {bannerUrl ? (
                          <img
                            src={bannerUrl}
                            alt="Shop banner preview"
                            className="size-full object-cover"
                          />
                        ) : (
                          <div className="size-full bg-gradient-to-br from-zinc-800 to-zinc-900" />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/15" />
                        {logoUrl && (
                          <img
                            src={logoUrl}
                            alt="Shop photo preview"
                            className="absolute bottom-2 right-2 size-10 rounded-xl border-2 border-white object-cover shadow-md bg-white"
                          />
                        )}
                      </div>
                      <div className="px-3 py-2 flex items-center justify-between">
                        <p className="truncate text-xs font-extrabold text-zinc-950">
                          {shopName.trim() || "Your Laundry Store"}
                        </p>
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                          Open
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 4: SERVICES SPECIFIC
        ======================================================== */}
        {currentStep === 4 && (
          <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="p-4.5 bg-white border border-neutral-200 rounded-3xl space-y-4 shadow-xs">
              <div className="pb-3 border-b border-neutral-100 flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-neutral-900">Step 4: Services &amp; Rate Card</h3>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    Select only the services your store offers &amp; set your exact prices — these show on your Profile.
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-800 tabular-nums">
                  {selectedServices.length} Selected
                </span>
              </div>

              {/* Category Filter Tabs (All 9 Backend Categories) */}
              <div className="flex gap-2 overflow-x-auto pb-1.5 pt-0.5 px-0.5 scrollbar-none scroll-smooth">
                {dynamicCategoryTabs.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setServiceCategoryTab(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${serviceCategoryTab === cat.id
                      ? "bg-primary text-white shadow-2xs"
                      : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200/80"
                      }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Quick Select All / Clear visible category */}
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-neutral-500">
                  Showing {filteredCatalogServices.length} services
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const ids = filteredCatalogServices.map((s) => s.id);
                      setSelectedServices((prev) => Array.from(new Set([...prev, ...ids])));
                    }}
                    className="font-bold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Select All in View
                  </button>
                  <span className="text-neutral-300">|</span>
                  <button
                    type="button"
                    onClick={() => {
                      const ids = new Set(filteredCatalogServices.map((s) => s.id));
                      setSelectedServices((prev) => prev.filter((id) => !ids.has(id)));
                    }}
                    className="font-bold text-neutral-500 hover:text-neutral-800 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {/* Search box */}
              <div className="relative">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={serviceSearchQuery}
                  onChange={(e) => setServiceSearchQuery(e.target.value)}
                  placeholder="Search service name (e.g. Suit, Saree, Shoe)..."
                  className="w-full pl-9 pr-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-medium"
                />
              </div>

              {/* Service Cards List */}
              <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1">
                {filteredCatalogServices.map((svc) => {
                  const isSelected = selectedServices.includes(svc.id);
                  const price = servicePrices[svc.id] ?? svc.price;
                  const turnaround = serviceTurnarounds[svc.id] ?? svc.defaultHours;
                  const defaultUnitFallback =
                    svc.unit?.toLowerCase().includes("kg") || svc.name.toLowerCase().includes("kg")
                      ? "kg"
                      : svc.name.toLowerCase().includes("shoe") || svc.name.toLowerCase().includes("sneaker")
                        ? "pair"
                        : svc.name.toLowerCase().includes("suit")
                          ? "set"
                          : "pc";
                  const selectedUnit = serviceUnits[svc.id] || defaultUnitFallback;
                  const cfg = serviceConfigs[svc.id];

                  return (
                    <div
                      key={svc.id}
                      className={`p-3.5 rounded-2xl border transition-all ${isSelected
                        ? "bg-emerald-500/5 border-emerald-500/40 ring-1 ring-emerald-500/20 shadow-xs"
                        : "bg-white border-neutral-200 hover:border-neutral-300"
                        }`}
                    >
                      {/* Top Row: Checkbox, Thumbnail, Title, Rates & Edit Button */}
                      <div className="flex items-start gap-3">
                        {/* Direct Checkbox to quickly toggle ON/OFF */}
                        <button
                          type="button"
                          onClick={() => toggleService(svc.id)}
                          className={`size-6 rounded-lg border flex items-center justify-center shrink-0 mt-1 transition active:scale-90 cursor-pointer ${isSelected ? "bg-emerald-600 border-emerald-600 text-white shadow-xs" : "border-neutral-300 bg-white hover:border-neutral-400"
                            }`}
                          aria-label={`Toggle ${svc.name}`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </button>

                        {/* Service Thumbnail (Master Catalog Image) */}
                        <div
                          className="size-14 sm:size-16 rounded-2xl overflow-hidden bg-neutral-100 shrink-0 border border-neutral-200 relative self-start shadow-2xs cursor-pointer active:scale-95 transition"
                          onClick={() => setEditingService(svc)}
                        >
                          {svc.image ? (
                            <img
                              src={svc.image}
                              alt={svc.name}
                              className="size-full object-cover"
                              loading="lazy"
                              onError={(e) => {
                                (e.currentTarget as HTMLElement).style.display = "none";
                              }}
                            />
                          ) : (
                            <div className="size-full flex items-center justify-center bg-primary/10 text-primary">
                              <Sparkles className="size-6" />
                            </div>
                          )}
                        </div>

                        {/* Card Body & Commercial Rates */}
                        <div
                          className="min-w-0 flex-1 cursor-pointer"
                          onClick={() => setEditingService(svc)}
                        >
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h4 className="text-xs sm:text-sm font-black text-neutral-900 leading-snug">
                              {svc.name}
                            </h4>
                            {svc.category && (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-neutral-100 text-neutral-600 uppercase tracking-wider">
                                {svc.category}
                              </span>
                            )}
                          </div>

                          <p className="text-[11px] text-neutral-500 font-medium line-clamp-1 mt-0.5 leading-relaxed">
                            {svc.desc}
                          </p>

                          {/* Commercial Rates Summary + Inline Price Input when Selected */}
                          {isSelected ? (
                            <div className="mt-2 space-y-1.5" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center gap-2 flex-wrap">
                                <label className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2 py-1 text-xs font-bold text-emerald-900">
                                  <span>₹</span>
                                  <input
                                    type="number"
                                    min={1}
                                    placeholder="Rate"
                                    value={price > 0 ? price : ""}
                                    onChange={(e) => {
                                      const raw = Number(e.target.value);
                                      const val = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
                                      setServicePrices((prev) => ({ ...prev, [svc.id]: val }));
                                      setServiceConfigs((prev) => {
                                        const existing = prev[svc.id];
                                        return existing ? { ...prev, [svc.id]: { ...existing, price: val } } : prev;
                                      });
                                    }}
                                    className="w-14 bg-transparent text-xs font-black text-neutral-900 focus:outline-hidden tabular-nums"
                                    aria-label={`Price for ${svc.name}`}
                                  />
                                  <span className="text-[10px] font-semibold text-neutral-500">
                                    / {selectedUnit}
                                  </span>
                                </label>
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-neutral-100 text-neutral-700 font-bold text-[10px]">
                                  <Clock className="size-2.5 text-neutral-500" />
                                  <span>{turnaround}h</span>
                                </span>
                                {cfg?.expressAvailable && (
                                  <span className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-amber-500/15 text-amber-800 font-black text-[10px]">
                                    <Zap className="size-2.5" />
                                    <span>Express: ₹{cfg.expressPrice}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <p className="text-[10px] text-neutral-400 font-semibold mt-1 flex items-center gap-1">
                              <SlidersHorizontal className="size-3 text-neutral-400" />
                              <span>Tap to set custom price, SLA hours &amp; express delivery</span>
                            </p>
                          )}
                        </div>

                        {/* Right: Direct Edit Rates Button */}
                        <button
                          type="button"
                          onClick={() => setEditingService(svc)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 text-[11px] font-bold text-neutral-800 transition active:scale-95 cursor-pointer shrink-0 shadow-2xs"
                          title="Edit Rates & Turnaround SLA"
                        >
                          <SlidersHorizontal className="size-3 text-emerald-600" />
                          <span className="hidden sm:inline">Set Rates</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Service Delivery Radius Controls */}
              <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-2xl space-y-3">
                <p className="text-xs font-bold text-neutral-900 flex items-center gap-1.5">
                  <Navigation className="w-4 h-4 text-emerald-600" /> Operational Territory Radius
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex justify-between text-xs font-bold mb-1">
                      <span className="text-neutral-600">Pickup Radius:</span>
                      <span className="text-emerald-700 font-black">{pickupRadius} km</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={15}
                      step={1}
                      value={pickupRadius}
                      onChange={(e) => setPickupRadius(Number(e.target.value))}
                      className="w-full accent-emerald-600 cursor-pointer"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs font-bold mb-1">
                      <span className="text-neutral-600">Delivery Radius:</span>
                      <span className="text-emerald-700 font-black">{deliveryRadius} km</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={25}
                      step={1}
                      value={deliveryRadius}
                      onChange={(e) => setDeliveryRadius(Number(e.target.value))}
                      className="w-full accent-emerald-600 cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              {/* Partner Track, Collab NOC & Dryer Verification */}
              <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-2xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-neutral-900">Store Track &amp; Express Equipment</p>
                  <span className="text-[11px] font-semibold text-neutral-500">Collab &amp; SLA</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: "independent", title: "Independent Laundromat", sub: "Standard ₹249+ MOV · 25→20% tiers" },
                    { id: "regional_chain", title: "Regional Multi-Hub", sub: "₹299+ MOV · Custom chain terms" },
                    { id: "franchise_collab", title: "Franchise Collab", sub: "₹349+/₹499+ MOV · Brand NOC required" },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPartnerType(opt.id as "independent" | "regional_chain" | "franchise_collab")}
                      className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                        partnerType === opt.id
                          ? "border-[#05AC5F] bg-emerald-50/70"
                          : "border-neutral-200 bg-white hover:border-neutral-300"
                      }`}
                    >
                      <p className="text-xs font-bold text-neutral-950">{opt.title}</p>
                      <p className="text-[10.5px] text-neutral-600 mt-0.5">{opt.sub}</p>
                    </button>
                  ))}
                </div>
                {partnerType !== "independent" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <label className="text-[11px] font-bold text-neutral-700 block mb-1">Parent Brand Name</label>
                      <input
                        type="text"
                        value={parentBrandName}
                        onChange={(e) => setParentBrandName(e.target.value)}
                        placeholder="e.g. Tumbledry / UClean"
                        className="w-full px-3 py-2 rounded-xl border border-neutral-200 text-xs font-semibold bg-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-neutral-700 block mb-1">Franchise NOC Document URL (Required for public brand badge)</label>
                      <input
                        type="text"
                        value={franchiseNocUrl}
                        onChange={(e) => setFranchiseNocUrl(e.target.value)}
                        placeholder="https://... or leave blank for non-branded listing"
                        className="w-full px-3 py-2 rounded-xl border border-neutral-200 text-xs font-semibold bg-white"
                      />
                    </div>
                  </div>
                )}
                <label className="flex items-start gap-2.5 text-xs text-neutral-800 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={hasCommercialTumbleDryer}
                    onChange={(e) => setHasCommercialTumbleDryer(e.target.checked)}
                    className="mt-0.5 size-4 accent-[#05AC5F]"
                  />
                  <span>
                    <span className="font-bold">Store has Commercial Tumble Dryers</span>
                    <span className="block text-[10.5px] text-neutral-500">
                      Required for 4-Hour Express Wash eligibility (verified by Admin during onboarding review).
                    </span>
                  </span>
                </label>
              </div>

              {/* Delivery Fleet Preference */}
              <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-2xl space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-neutral-900 flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-emerald-600" /> Delivery Fleet Preference
                  </p>
                  <span className="text-[11px] font-semibold text-neutral-500">Pickup &amp; Drop</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setDeliveryFleetMode("quickpress_fleet")}
                    className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      deliveryFleetMode === "quickpress_fleet"
                        ? "border-[#05AC5F] bg-emerald-50/70 shadow-2xs"
                        : "border-neutral-200 bg-white hover:border-neutral-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-neutral-950">QuickPress Fleet</span>
                      {deliveryFleetMode === "quickpress_fleet" && (
                        <CheckCircle2 className="w-4 h-4 text-[#05AC5F] shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-600 mt-1 leading-relaxed">
                      QuickPress Captains handle doorstep pickup &amp; delivery automatically.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeliveryFleetMode("partner_own_fleet")}
                    className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      deliveryFleetMode === "partner_own_fleet"
                        ? "border-[#05AC5F] bg-emerald-50/70 shadow-2xs"
                        : "border-neutral-200 bg-white hover:border-neutral-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-neutral-950">Own Store Riders</span>
                      {deliveryFleetMode === "partner_own_fleet" && (
                        <CheckCircle2 className="w-4 h-4 text-[#05AC5F] shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-600 mt-1 leading-relaxed">
                      Your store staff picks up &amp; delivers via customer OTP.
                    </p>
                  </button>
                </div>
                {deliveryFleetMode === "partner_own_fleet" && (
                  <div className="pt-2 border-t border-neutral-200/80">
                    <label className="block text-[11px] font-bold text-neutral-800 mb-1">
                      Free-Delivery Order Subsidy Handling
                    </label>
                    <select
                      value={deliverySubsidyOwner}
                      onChange={(e) => setDeliverySubsidyOwner(e.target.value as "partner" | "platform")}
                      className="w-full px-3 py-2 rounded-xl border border-neutral-200 text-xs font-semibold bg-white"
                    >
                      <option value="partner">Store funds Free-Delivery self-delivery trips (Recommended · Standard Commercial)</option>
                      <option value="platform">Platform funded Choice 1B self-delivery incentive</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 5: BANK DETAILS
        ======================================================== */}
        {currentStep === 5 && (
          <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="p-4.5 bg-white border border-neutral-200 rounded-3xl space-y-4 shadow-xs">
              <div className="pb-3 border-b border-neutral-100 flex items-start justify-between">
                <div>
                  <h3 className="text-sm font-black text-neutral-900">{t("Bank Details", "Step 5: Bank Account & Payouts")}</h3>
                </div>
                <div className="p-2 rounded-2xl bg-emerald-50 text-emerald-700">
                  <Landmark className="w-5 h-5" />
                </div>
              </div>

              {/* Bank Selection */}
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  {t("Select Bank Name", "Bank Name")} <span className="text-red-500">*</span>
                </label>
                <select
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 text-xs font-semibold bg-white"
                >
                  {INDIAN_BANKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
                {bankName === "Other Bank" && (
                  <input
                    type="text"
                    value={customBankName}
                    onChange={(e) => setCustomBankName(e.target.value)}
                    placeholder={t("Enter official bank name...", "Enter official bank name...")}
                    className="mt-2 w-full px-3.5 py-2 rounded-xl border border-neutral-200 text-xs font-semibold"
                  />
                )}
              </div>

              {/* Account Holder Name: READ-ONLY (Clean minimal styling, cannot be altered) */}
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  {t("Beneficiary / Account Holder Name", "Beneficiary / Account Holder Name")} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  readOnly
                  disabled
                  value={accountHolder || ownerName}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-neutral-100 text-xs font-semibold text-neutral-700 cursor-not-allowed select-none"
                />
              </div>

              {/* Account Number & Confirm Account Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    {t("Account Number", "Account Number")} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="password"
                    value={accountNumber}
                    onChange={(e) => {
                      setAccountNumber(e.target.value.replace(/\D/g, ""));
                    }}
                    placeholder={t("Bank Account Number", "Account Number")}
                    className="w-full px-3.5 py-2.5 font-mono rounded-xl border border-neutral-200 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    {t("Re-Enter Account Number", "Re-Enter Account Number")} <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={confirmAccountNumber}
                    onChange={(e) => setConfirmAccountNumber(e.target.value.replace(/\D/g, ""))}
                    placeholder={t("Re-Enter Account Number", "Confirm Account Number")}
                    className={`w-full px-3.5 py-2.5 font-mono rounded-xl border text-xs font-semibold ${confirmAccountNumber && confirmAccountNumber !== accountNumber
                      ? "border-red-400 bg-red-50/20"
                      : "border-neutral-200"
                      }`}
                  />
                </div>
              </div>

              {/* IFSC Code with Real Live RBI Verification */}
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  {t("11-Character Bank IFSC Code", "11-Character Bank IFSC Code")} <span className="text-red-500">*</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    maxLength={11}
                    value={ifsc}
                    onChange={(e) => {
                      const clean = e.target.value.toUpperCase().slice(0, 11);
                      setIfsc(clean);
                      if (clean.length === 11) {
                        autoVerifyIfscCode(clean);
                      } else if (ifscDetails) {
                        setIfscDetails(null);
                      }
                    }}
                    placeholder="e.g. SBIN0000691"
                    className={`w-full px-3.5 py-2.5 font-mono uppercase rounded-xl border text-xs font-semibold focus:outline-hidden focus:ring-2 transition ${fieldErrors["ifsc"]
                      ? "border-red-400 bg-red-50/20"
                      : "border-neutral-200 focus:border-emerald-500 focus:ring-emerald-100"
                      }`}
                  />
                  {verifyingIfsc && (
                    <div className="absolute right-3 flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                      <span>RBI Database...</span>
                    </div>
                  )}
                </div>
                {fieldErrors["ifsc"] && (
                  <p className="mt-1 text-[11px] font-semibold text-red-500">{fieldErrors["ifsc"]}</p>
                )}

                {/* Real Live Bank Details from RBI Database */}
                {ifscDetails && (
                  <div className="mt-2 p-3 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-2.5 text-xs animate-in fade-in duration-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-bold text-emerald-950 flex items-center gap-1.5">
                        <span>{ifscDetails.bank}</span>
                        <span className="text-[10px] bg-emerald-200/80 text-emerald-900 font-extrabold px-1.5 py-0.2 rounded-full">
                          {t("RBI Verified ✓", "RBI Verified ✓")}
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-800">
                        Branch: <strong>{ifscDetails.branch}</strong> · City: {ifscDetails.city}{ifscDetails.state ? `, ${ifscDetails.state}` : ""}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Cancelled Cheque / Passbook capture & verification */}
              <KycDocumentCaptureCard
                label={t("Cancelled Cheque or Bank Passbook Photo", "Cancelled Cheque or Bank Passbook Photo")}
                sublabel={t("Scan Cheque / Passbook showing Account No. & IFSC", "Scan Cheque / Passbook showing Account No. & IFSC")}
                docType="cheque"
                value={chequePhotoUrl}
                isVerified={chequeAiVerified}
                expectedNumber={ifsc}
                onChange={(url) => {
                  setChequePhotoUrlUrl(url);
                  if (fieldErrors["chequePhotoUrl"]) {
                    setFieldErrors((prev) => {
                      const next = { ...prev };
                      delete next["chequePhotoUrl"];
                      return next;
                    });
                  }
                }}
                onVerifiedChange={(verified) => setChequeAiVerified(verified)}
                required
                error={fieldErrors["chequePhotoUrl"]}
                compressImage={compressImage}
              />
            </div>
          </div>
        )}

      </main>

      {/* 4. Sticky Bottom Action Bar (Steps 1 to 5) */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-neutral-200 px-4 py-3 shadow-lg">
        <div className="max-w-xl mx-auto flex items-center gap-3">
          {currentStep > 1 && (
            <button
              type="button"
              onClick={handlePrevStep}
              className="py-3 px-4 rounded-2xl border border-neutral-200 hover:bg-neutral-100 text-neutral-700 font-bold text-xs transition active:scale-95 shrink-0 cursor-pointer"
            >
              {t("Back", "Back")}
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={currentStep === 5 ? handleSubmitRegistration : handleNextStep}
            className="flex-1 py-3.5 px-5 rounded-2xl bg-primary hover:bg-primary-dark text-white font-black text-xs shadow-md shadow-primary/20 active:scale-98 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {busy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t("Submitting...", "Submitting Registration...")}</span>
              </>
            ) : currentStep === 5 ? (
              <>
                <CheckCircle2 className="w-4 h-4 stroke-[2.5]" />
                <span>
                  {isResubmissionFlow
                    ? t("Re-Submit Application for Approval", "Re-Submit Application for Approval")
                    : t("Submit Registration for Verification", "Submit Registration for Verification")}
                </span>
              </>
            ) : (
              <>
                <span>{t("Save & Continue", `Continue to Step ${currentStep + 1}`)}</span>
                <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* 5. Modals */}
      {/* Live Selfie Capture Modal */}
      <SimpleSelfieCaptureModal
        isOpen={isCameraModalOpen}
        onClose={() => setIsCameraModalOpen(false)}
        onCapture={(dataUrl) => {
          setOwnerPhotoUrl(dataUrl);
          setIsCameraModalOpen(false);
          if (fieldErrors["ownerPhotoUrl"]) {
            setFieldErrors((prev) => {
              const next = { ...prev };
              delete next["ownerPhotoUrl"];
              return next;
            });
          }
          toast.success("Owner live photo captured successfully! ✓");
        }}
      />

      <DocumentLightboxModal
        isOpen={ownerPhotoLightboxOpen}
        title="Store Owner Live Photo"
        imageUrl={ownerPhotoUrl}
        badgeText="Captured"
        onClose={() => setOwnerPhotoLightboxOpen(false)}
      />



      {/* Step 4: Service Detail Rate Customization Modal */}
      {editingService && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingService(null);
          }}
        >
          <div className="w-full max-w-lg bg-white rounded-t-[28px] sm:rounded-3xl border border-neutral-200 shadow-2xl flex flex-col max-h-[92vh] sm:max-h-[85vh] overflow-hidden animate-in slide-in-from-bottom-4 duration-200">
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-neutral-100 flex items-start gap-3.5 bg-neutral-50/70">
              <div className="size-14 sm:size-16 rounded-2xl overflow-hidden bg-neutral-200 shrink-0 border border-neutral-300/80 shadow-2xs relative">
                {editingService.image ? (
                  <img
                    src={editingService.image}
                    alt={editingService.name}
                    className="size-full object-cover"
                  />
                ) : (
                  <div className="size-full flex items-center justify-center bg-emerald-100 text-emerald-700">
                    <Sparkles className="size-6" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-black text-neutral-900 leading-tight">
                    {editingService.name}
                  </h3>
                  {editingService.category && (
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-600/10 text-emerald-700 uppercase tracking-wider">
                      {editingService.category}
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-500 font-medium line-clamp-2 mt-1 leading-relaxed">
                  {editingService.desc || "Configure commercial rates, SLA turnaround time, and express delivery."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingService(null)}
                className="size-9 rounded-xl bg-neutral-200/70 hover:bg-neutral-200 text-neutral-700 flex items-center justify-center transition active:scale-90 shrink-0 cursor-pointer"
              >
                <X className="size-5" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
              {/* SECTION 1: Standard Service Rate & SLA */}
              <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/90 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-neutral-900 flex items-center gap-1.5">
                    <CheckCircle2 className="size-4 text-emerald-600" />
                    <span>Regular Service Rate Card</span>
                  </span>
                  <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
                    Standard Delivery
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                      Regular Price (₹) <span className="text-red-500">*</span>
                    </label>
                    <div className="relative flex items-center">
                      <span className="absolute left-3 text-xs font-bold text-neutral-400">₹</span>
                      <input
                        type="number"
                        min={5}
                        value={servicePrices[editingService.id] ?? editingService.price}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          setServicePrices((prev) => ({ ...prev, [editingService.id]: val }));
                        }}
                        className="w-full pl-7 pr-3 py-2 rounded-xl border border-neutral-200 text-xs font-black text-neutral-900 bg-white focus:outline-hidden focus:border-emerald-600"
                        placeholder="Price"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                      Billing Unit <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={serviceUnits[editingService.id] || editingService.unit || "pc"}
                      onChange={(e) => {
                        const unitVal = e.target.value;
                        setServiceUnits((prev) => ({ ...prev, [editingService.id]: unitVal }));
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-neutral-200 text-xs font-black text-neutral-900 bg-white focus:outline-hidden focus:border-emerald-600 cursor-pointer"
                    >
                      <option value="pc">Per Pc (Piece)</option>
                      <option value="kg">Per Kg</option>
                      <option value="pair">Per Pair</option>
                      <option value="set">Per Set</option>
                      <option value="panel">Per Panel</option>
                      <option value="meter">Per Meter</option>
                    </select>
                  </div>
                </div>

                {/* Regular SLA Hours Selection */}
                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 mb-1.5 flex items-center gap-1">
                    <Clock className="size-3.5 text-neutral-500" />
                    <span>Regular Turnaround Time (SLA)</span>
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[12, 24, 36, 48, 72].map((hrs) => {
                      const curSla = serviceTurnarounds[editingService.id] ?? editingService.defaultHours ?? 24;
                      const isSel = curSla === hrs;
                      return (
                        <button
                          key={hrs}
                          type="button"
                          onClick={() => {
                            setServiceTurnarounds((prev) => ({ ...prev, [editingService.id]: hrs }));
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${isSel
                            ? "bg-emerald-600 text-white shadow-xs"
                            : "bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-100"
                            }`}
                        >
                          {hrs} Hours {hrs === 24 ? "(Standard)" : hrs === 12 ? "(Fast)" : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* SECTION 2: Express Delivery Addon */}
              <div className="p-4 rounded-2xl bg-amber-50/50 border border-amber-200/80 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="size-7 rounded-xl bg-amber-500/20 text-amber-700 flex items-center justify-center font-bold">
                      <Zap className="size-4" />
                    </span>
                    <div>
                      <span className="text-xs font-black text-neutral-900 block leading-tight">
                        Offer Express Delivery (⚡)
                      </span>
                      <span className="text-[10px] text-neutral-500 font-medium">
                        Customers pay higher rate for expedited delivery
                      </span>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={serviceConfigs[editingService.id]?.expressAvailable ?? false}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        const basePrice = servicePrices[editingService.id] ?? editingService.price;
                        const baseSla = serviceTurnarounds[editingService.id] ?? editingService.defaultHours ?? 24;
                        setServiceConfigs((prev) => ({
                          ...prev,
                          [editingService.id]: {
                            price: basePrice,
                            unit: serviceUnits[editingService.id] || editingService.unit || "pc",
                            slaHours: baseSla,
                            expressAvailable: checked,
                            expressPrice: prev[editingService.id]?.expressPrice || Math.round(basePrice * 1.5),
                            expressSlaHours: prev[editingService.id]?.expressSlaHours || Math.max(4, Math.round(baseSla / 2)),
                            notes: prev[editingService.id]?.notes || "",
                          },
                        }));
                      }}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500" />
                  </label>
                </div>

                {serviceConfigs[editingService.id]?.expressAvailable && (
                  <div className="space-y-3 pt-2 border-t border-amber-200/60 animate-in fade-in duration-150">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                          Express Price (₹) <span className="text-red-500">*</span>
                        </label>
                        <div className="relative flex items-center">
                          <span className="absolute left-3 text-xs font-bold text-amber-600">₹</span>
                          <input
                            type="number"
                            min={5}
                            value={serviceConfigs[editingService.id]?.expressPrice || Math.round((servicePrices[editingService.id] ?? editingService.price) * 1.5)}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              setServiceConfigs((prev) => ({
                                ...prev,
                                [editingService.id]: {
                                  ...(prev[editingService.id] || {
                                    price: servicePrices[editingService.id] ?? editingService.price,
                                    unit: serviceUnits[editingService.id] || editingService.unit || "pc",
                                    slaHours: serviceTurnarounds[editingService.id] ?? editingService.defaultHours ?? 24,
                                    expressAvailable: true,
                                    expressSlaHours: 12,
                                  }),
                                  expressPrice: val,
                                },
                              }));
                            }}
                            className="w-full pl-7 pr-3 py-2 rounded-xl border border-amber-300 text-xs font-black text-neutral-900 bg-white focus:outline-hidden focus:border-amber-600"
                            placeholder="Express Price"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                          Express Turnaround SLA
                        </label>
                        <select
                          value={serviceConfigs[editingService.id]?.expressSlaHours || 8}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 8;
                            setServiceConfigs((prev) => ({
                              ...prev,
                              [editingService.id]: {
                                ...(prev[editingService.id] || {
                                  price: servicePrices[editingService.id] ?? editingService.price,
                                  unit: serviceUnits[editingService.id] || editingService.unit || "pc",
                                  slaHours: serviceTurnarounds[editingService.id] ?? editingService.defaultHours ?? 24,
                                  expressAvailable: true,
                                  expressPrice: Math.round((servicePrices[editingService.id] ?? editingService.price) * 1.5),
                                }),
                                expressSlaHours: val,
                              },
                            }));
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-amber-300 text-xs font-black text-neutral-900 bg-white focus:outline-hidden focus:border-amber-600 cursor-pointer"
                        >
                          <option value={4}>4 Hours (Super Express)</option>
                          <option value={6}>6 Hours (Same Day)</option>
                          <option value={8}>8 Hours (Same Day)</option>
                          <option value={12}>12 Hours (Half Day)</option>
                          <option value={18}>18 Hours (Next Morning)</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 3: Partner Processing & Care Notes */}
              <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/90 space-y-2">
                <label className="block text-xs font-black text-neutral-900">
                  Partner Processing Notes (Optional)
                </label>
                <input
                  type="text"
                  value={serviceConfigs[editingService.id]?.notes || ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    setServiceConfigs((prev) => ({
                      ...prev,
                      [editingService.id]: {
                        ...(prev[editingService.id] || {
                          price: servicePrices[editingService.id] ?? editingService.price,
                          unit: serviceUnits[editingService.id] || editingService.unit || "pc",
                          slaHours: serviceTurnarounds[editingService.id] ?? editingService.defaultHours ?? 24,
                          expressAvailable: false,
                          expressPrice: Math.round((servicePrices[editingService.id] ?? editingService.price) * 1.5),
                          expressSlaHours: 12,
                        }),
                        notes: val,
                      },
                    }));
                  }}
                  placeholder="e.g. Steam pressed with wooden hanger & dust cover included"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-200 text-xs font-medium text-neutral-900 bg-white focus:outline-hidden focus:border-emerald-600"
                />
              </div>
            </div>

            {/* Modal Footer CTA */}
            <div className="p-4 sm:p-5 border-t border-neutral-200 bg-neutral-50 flex items-center gap-2.5">
              {selectedServices.includes(editingService.id) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedServices(selectedServices.filter((id) => id !== editingService.id));
                    setEditingService(null);
                    toast.info(`Removed ${editingService.name} from offered services`);
                  }}
                  className="px-4 py-3 rounded-2xl border border-neutral-300 hover:bg-neutral-200 text-neutral-700 font-bold text-xs transition cursor-pointer"
                >
                  Remove
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (!selectedServices.includes(editingService.id)) {
                    setSelectedServices([...selectedServices, editingService.id]);
                  }
                  // Ensure serviceConfigs is stored
                  const p = servicePrices[editingService.id] ?? editingService.price;
                  const u = serviceUnits[editingService.id] || editingService.unit || "pc";
                  const s = serviceTurnarounds[editingService.id] ?? editingService.defaultHours ?? 24;
                  setServiceConfigs((prev) => ({
                    ...prev,
                    [editingService.id]: {
                      price: p,
                      unit: u,
                      slaHours: s,
                      expressAvailable: prev[editingService.id]?.expressAvailable ?? false,
                      expressPrice: prev[editingService.id]?.expressPrice || Math.round(p * 1.5),
                      expressSlaHours: prev[editingService.id]?.expressSlaHours || Math.max(4, Math.round(s / 2)),
                      notes: prev[editingService.id]?.notes || "",
                    },
                  }));
                  setEditingService(null);
                  toast.success(`${editingService.name} rate card & SLA configured! ✓`);
                }}
                className="flex-1 py-3 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md shadow-emerald-600/20 active:scale-98 transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <Check className="size-4 stroke-[2.5]" />
                <span>Save &amp; Enable Service</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Map Picker Modal */}
      {showMapPicker && (
        <MapPicker
          isOpen={showMapPicker}
          initialLat={pickedLatitude}
          initialLng={pickedLongitude}
          initialAddress={shopAddress}
          onClose={() => setShowMapPicker(false)}
          onLocationPicked={handleLocationPicked}
        />
      )}
    </div>
  );
}
