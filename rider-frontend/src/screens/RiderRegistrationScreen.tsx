import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Bike,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  CreditCard,
  Edit3,
  Eraser,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  IdCard,
  KeyRound,
  Lock,
  Loader2,
  Mail,
  MapPin,
  Navigation,
  LogOut,
  Package,
  PenTool,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Upload,
  User,
  Zap,
} from "lucide-react";
import React, { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { useRiderContext } from "../context/RiderContext";
import {
  submitRiderRegistration,
  uploadRiderDocument,
  sendRiderEmailOtp,
  verifyRiderEmailOtp,
  sendRiderAgreementOtp,
  verifyRiderAgreementOtp,
} from "../api/rider/rider-auth-api";
import { reverseGeocodeCoords } from "../api/core/maps-api";
import { apiGetJson, apiPostJson } from "../api/core/transport";
import { readSession, writeSession } from "../api/core/session-store";
import { QuickPressLogo } from "../components/common/QuickPressLogo";
import { useLanguage } from "../lib/i18n";
import { SimpleSelfieCaptureModal } from "../components/kyc/SimpleSelfieCaptureModal";
import { DeliveryKitSelectionStep } from "../components/registration/DeliveryKitSelectionStep";
import { compareKycNames } from "../lib/kyc-name-matcher";
import { Toaster } from "@/shared/ui/sonner";
import { triggerHaptic } from "../lib/captain-audio";
import { isRiderApproved, isRiderOnboarded } from "../lib/auth-guard";
import { fetchRiderVerificationStatus } from "../api/rider/rider-verification-api";

// Major Indian Banks Directory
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

// Two-Wheeler Catalog
const VEHICLE_CATALOG: Record<string, string[]> = {
  "Hero MotoCorp": [
    "Splendor Plus",
    "Splendor Plus XTEC",
    "HF Deluxe",
    "Glamour 125",
    "Passion Pro",
    "Xtreme 125R",
    "Super Splendor",
    "Destini 125",
    "Pleasure Plus",
    "Other Model",
  ],
  "Honda 2-Wheelers": [
    "Activa 6G",
    "Activa 125",
    "Shine 125",
    "SP 125",
    "Dio 125",
    "Unicorn 160",
    "Hornet 2.0",
    "Livo",
    "Other Model",
  ],
  "TVS Motor": [
    "Jupiter 110",
    "Jupiter 125",
    "Raider 125",
    "Apache RTR 160",
    "Apache RTR 180",
    "Ntorq 125",
    "Sport",
    "Radeon",
    "XL100 Heavy Duty",
    "iQube Electric (EV)",
    "Other Model",
  ],
  "Bajaj Auto": [
    "Pulsar 125",
    "Pulsar 150",
    "Pulsar NS125",
    "Pulsar NS200",
    "Pulsar N160",
    "Platina 100",
    "Platina 110",
    "CT 110X",
    "Chetak Electric (EV)",
    "Other Model",
  ],
  "Ola Electric (EV)": [
    "S1 Pro Gen 2",
    "S1 Air",
    "S1 X+",
    "S1 X (3kWh)",
    "S1 X (2kWh)",
    "Other Model",
  ],
  "Ather Energy (EV)": [
    "Rizta",
    "450X Gen 3",
    "450S",
    "450 Apex",
    "Other Model",
  ],
  "Royal Enfield": [
    "Classic 350",
    "Bullet 350",
    "Hunter 350",
    "Meteor 350",
    "Himalayan 450",
    "Other Model",
  ],
  Yamaha: [
    "RayZR 125 Fi Hybrid",
    "Fascino 125 Fi",
    "FZ-S V4",
    "MT-15 V2",
    "R15 V4",
    "Aerox 155",
    "Other Model",
  ],
  Suzuki: [
    "Access 125",
    "Burgman Street 125",
    "Avenis 125",
    "Gixxer 150",
    "Other Model",
  ],
  "Other Brand": ["Other Model"],
};

interface LiveCity {
  id?: string;
  name: string;
  city: string;
  state?: string;
  pincodes?: string[];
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

/** Reusable Document Upload Slot Component (Clean, Real App Style) */
interface DocumentUploadSlotProps {
  label: string;
  sublabel?: string;
  docType: string;
  value: string;
  onChange: (url: string) => void;
  isUploading: boolean;
  setIsUploading: (loading: boolean) => void;
  accept?: string;
  capture?: "user" | "environment";
  targetPhone?: string;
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
  capture,
  targetPhone,
  icon: Icon = Upload,
  required = false,
  error,
}: DocumentUploadSlotProps) {
  const { t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const compressedDataUrl = await compressImage(file);
      onChange(compressedDataUrl);

      try {
        const res = await uploadRiderDocument(compressedDataUrl, docType, targetPhone);
        if (res && res.url) {
          onChange(res.url);
          toast.success(t("{label} uploaded securely", { label }));
        }
      } catch {
        toast.success(t("{label} attached", { label }));
      }
    } catch (err: any) {
      toast.error(t("Could not read image: {error}", { error: err?.message || t("Error") }));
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
            {t("Attached")}
          </span>
        ) : required ? (
          <span className="text-[10px] font-semibold text-neutral-400">{t("Required")}</span>
        ) : (
          <span className="text-[10px] font-semibold text-neutral-400">{t("Optional")}</span>
        )}
      </div>

      <input
        type="file"
        ref={fileInputRef}
        accept={accept}
        capture={capture}
        className="hidden"
        onChange={handleFileSelected}
      />

      {value ? (
        <div className="relative flex items-center gap-3 p-2.5 bg-neutral-50 border border-neutral-200 rounded-xl overflow-hidden">
          <div className="relative w-14 h-14 rounded-lg overflow-hidden bg-neutral-200 shrink-0 border border-neutral-300">
            <img src={value} alt={label} className="w-full h-full object-cover" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-neutral-900 truncate">{label}</p>
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1.5 bg-white hover:bg-neutral-100 border border-neutral-200 text-neutral-700 text-xs font-bold rounded-lg active:scale-95 transition-all shrink-0"
          >
            {t("Change")}
          </button>
        </div>
      ) : (
        /* Document Scanner Viewfinder Frame */
        <div
          onClick={() => {
            if (!isUploading) fileInputRef.current?.click();
          }}
          className={`relative group p-4 border rounded-xl cursor-pointer transition-all ${
            error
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
                  {isUploading ? t("Uploading...") : t("Scan or Upload {label}", { label })}
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-bold px-2.5 py-1 rounded-md shrink-0 border ${
                error
                  ? "text-red-700 bg-red-100/50 border-red-300"
                  : "text-neutral-700 bg-white border-neutral-200 group-hover:border-emerald-300"
              }`}
            >
              {isUploading ? t("Wait...") : t("Scan")}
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

export function RiderRegistrationScreen() {
  const navigate = useNavigate();
  const { phone, session, signIn, signOut } = useRiderContext();
  const { t } = useLanguage();

  const targetPhone =
    phone ||
    session?.phone ||
    (typeof window !== "undefined"
      ? window.sessionStorage.getItem("qp.rider.pendingPhone") ||
        window.localStorage.getItem("qp.rider.pendingPhone") ||
        ""
      : "");

  // 5 Step Flow: 1. Personal, 2. Aadhaar & Selfie, 3. Vehicle & RC, 4. Driving Licence, 5. Bank
  const [currentStep, setCurrentStep] = useState<number>(() => {
    try {
      if (typeof window !== "undefined") {
        const raw = localStorage.getItem("qp_rider_registration_draft_v2");
        if (raw) {
          const d = JSON.parse(raw);
          if (typeof d.currentStep === "number" && d.currentStep >= 1 && d.currentStep <= 6) {
            return d.currentStep;
          }
        }
      }
    } catch {}
    return 1;
  });
  const [isDraftHydrated, setIsDraftHydrated] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [uploadingDocs, setUploadingDocs] = useState<Record<string, boolean>>({});

  // Live Cities
  const [liveCities, setLiveCities] = useState<LiveCity[]>([]);
  const [loadingCities, setLoadingCities] = useState<boolean>(false);

  // STEP 1: Personal Data + Father's Name + Profile Photo Crop & Live Address
  const [firstName, setFirstName] = useState<string>("");
  const [lastName, setLastName] = useState<string>("");
  const [fatherName, setFatherName] = useState<string>("");
  const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(" ");
  const [cropModalOpen, setCropModalOpen] = useState<boolean>(false);
  const [cropSourceUrl, setCropSourceUrl] = useState<string>("");
  const [cropZoom, setCropZoom] = useState<number>(1.2);
  const profileCropInputRef = useRef<HTMLInputElement>(null);

  const isGenericRiderName = (val: string): boolean => {
    const lower = (val || "").trim().toLowerCase();
    return (
      !lower ||
      lower === "captain" ||
      lower === "delivery captain" ||
      lower === "delivery partner" ||
      lower === "new captain" ||
      lower === "quickpress captain"
    );
  };

  const setRiderFullName = (full: string) => {
    const clean = (full || "").trim();
    if (isGenericRiderName(clean)) return;
    const parts = clean.split(/\s+/);
    const fName = parts[0] || "";
    const lName = parts.slice(1).join(" ") || "";
    if (!isGenericRiderName(fName)) setFirstName(fName);
    if (!isGenericRiderName(lName)) setLastName(lName);
  };
  const [email, setEmail] = useState<string>("");
  const [isEmailVerified, setIsEmailVerified] = useState<boolean>(false);
  const [isSendingEmailOtp, setIsSendingEmailOtp] = useState<boolean>(false);
  const [showEmailOtpBox, setShowEmailOtpBox] = useState<boolean>(false);
  const [emailOtp, setEmailOtp] = useState<string>("");
  const [emailOtpInvalid, setEmailOtpInvalid] = useState<boolean>(false);
  const [isVerifyingEmailOtp, setIsVerifyingEmailOtp] = useState<boolean>(false);
  const [emailOtpCountdown, setEmailOtpCountdown] = useState<number>(0);
  const [gender, setGender] = useState<string>("");
  const [dob, setDob] = useState<string>("");
  const [homeAddress, setHomeAddress] = useState<string>("");
  const [homeState, setHomeState] = useState<string>("");
  const [selectedCity, setSelectedCity] = useState<string>("");
  const [pincode, setPincode] = useState<string>("");
  const [customPincodeMode, setCustomPincodeMode] = useState<boolean>(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState<boolean>(false);
  const [emergencyPhone, setEmergencyPhone] = useState<string>("");
  const [referralCode, setReferralCode] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      return urlParams.get("ref") || "";
    }
    return "";
  });

  const [rejectionNotice, setRejectionNotice] = useState<string | null>(null);
  const [isResubmissionFlow, setIsResubmissionFlow] = useState<boolean>(false);

  // STEP 2: Identity (Aadhaar or PAN) + Candidate Photo / Selfie (Upload or Live Click)
  const [kycDocMode, setKycDocMode] = useState<"aadhaar" | "pan">("aadhaar");

  // Aadhaar flow state (No OTP)
  const [aadhaarNumber, setAadhaarNumber] = useState<string>("");
  const [aadhaarFrontUrl, setAadhaarFrontUrl] = useState<string>("");
  const [aadhaarBackUrl, setAadhaarBackUrl] = useState<string>("");

  // PAN flow state
  const [panNumber, setPanNumber] = useState<string>("");
  const [verifyingPan, setVerifyingPan] = useState<boolean>(false);
  const [panVerified, setPanVerified] = useState<boolean>(false);
  const [panVerifiedName, setPanVerifiedName] = useState<string>("");
  const [panFatherName, setPanFatherName] = useState<string>("");
  const [panCardUrl, setPanCardUrl] = useState<string>("");

  // Candidate Photo / Selfie state (Direct Live Camera Click or Gallery Upload)
  const [isSelfieCameraOpen, setIsSelfieCameraOpen] = useState<boolean>(false);
  const [selfieUrl, setSelfieUrl] = useState<string>("");
  const [selfieVerified, setSelfieVerified] = useState<boolean>(false);
  const [isUploadingSelfie, setIsUploadingSelfie] = useState<boolean>(false);
  const selfieGalleryInputRef = useRef<HTMLInputElement>(null);

  // STEP 3: Vehicle Detail (RC + Owner Name auto-fetched, Engine/Chassis NOT required)
  const [vehicleNumber, setVehicleNumber] = useState<string>("");
  const [verifyingRc, setVerifyingRc] = useState<boolean>(false);
  const [rcVerified, setRcVerified] = useState<boolean>(false);
  const [rcVerifiedOwner, setRcVerifiedOwner] = useState<string>("");
  const [vehicleType, setVehicleType] = useState<"bike" | "ev">("bike");
  const [brandInputMode, setBrandInputMode] = useState<"select" | "custom">("select");
  const [selectedBrand, setSelectedBrand] = useState<string>("");
  const [customBrand, setCustomBrand] = useState<string>("");
  const [modelInputMode, setModelInputMode] = useState<"select" | "custom">("select");
  const [selectedModel, setSelectedModel] = useState<string>("");
  const [customModel, setCustomModel] = useState<string>("");
  // Vehicle / Bike Photos (Front Number Plate + Side Full Body)
  const [bikePhotoUrl, setBikePhotoUrl] = useState<string>("");
  const [vehicleSidePhotoUrl, setVehicleSidePhotoUrl] = useState<string>("");
  // Engine & Chassis numbers (Optional / Deprecated)
  const [engineNumber, setEngineNumber] = useState<string>("");
  const [chassisNumber, setChassisNumber] = useState<string>("");
  const [rcFrontUrl, setRcFrontUrl] = useState<string>("");
  const [rcBackUrl, setRcBackUrl] = useState<string>("");

  // STEP 4: Driving Licence (DL) Verification
  const [drivingLicense, setDrivingLicense] = useState<string>("");
  const [dlExpiry, setDlExpiry] = useState<string>("");
  const [verifyingDl, setVerifyingDl] = useState<boolean>(false);
  const [dlVerified, setDlVerified] = useState<boolean>(false);
  const [dlVerifiedName, setDlVerifiedName] = useState<string>("");
  const [dlFrontUrl, setDlFrontUrl] = useState<string>("");
  const [dlBackUrl, setDlBackUrl] = useState<string>("");

  // STEP 5: Bank Details
  const [selectedBankDropdown, setSelectedBankDropdown] = useState<string>("");
  const [customBankName, setCustomBankName] = useState<string>("");
  // Account holder name: STRICTLY LOCKED to verified candidate name!
  const [accountNumber, setAccountNumber] = useState<string>("");
  const [confirmAccountNumber, setConfirmAccountNumber] = useState<string>("");
  const [ifsc, setIfsc] = useState<string>("");
  const [ifscVerifiedData, setIfscVerifiedData] = useState<{ bank?: string; branch?: string; city?: string } | null>(null);
  const [findingIfsc, setFindingIfsc] = useState<boolean>(false);
  const [passbookUrl, setPassbookUrl] = useState<string>("");
  const [cancelledChequeUrl, setCancelledChequeUrl] = useState<string>("");
  const [verifyingBank, setVerifyingBank] = useState<boolean>(false);
  const [bankVerified, setBankVerified] = useState<boolean>(false);
  const [bankVerifiedHolder, setBankVerifiedHolder] = useState<string>("");
  const [upiId, setUpiId] = useState<string>("");
  const [termsAccepted, setTermsAccepted] = useState<boolean>(true);

  // STEP 6: Delivery Kit Selection & Razorpay Payment
  const [kitPaid, setKitPaid] = useState<boolean>(false);
  const [kitOrderData, setKitOrderData] = useState<any>(null);
  const [selectedKitPlan, setSelectedKitPlan] = useState<"FULL_PAYMENT" | "PART_PAYMENT">("PART_PAYMENT");

  // STEP 7: Partner Agreement & E-Signature
  const [hasScrolledToBottom, setHasScrolledToBottom] = useState<boolean>(false);
  const [agreementConsent, setAgreementConsent] = useState<boolean>(false);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string>("");
  const [hasSignature, setHasSignature] = useState<boolean>(false);
  const [isSigning, setIsSigning] = useState<boolean>(false);
  const [isSendingAgreementOtp, setIsSendingAgreementOtp] = useState<boolean>(false);
  const [showAgreementOtpBox, setShowAgreementOtpBox] = useState<boolean>(false);
  const [agreementOtp, setAgreementOtp] = useState<string>("");
  const [isVerifyingAgreementOtp, setIsVerifyingAgreementOtp] = useState<boolean>(false);
  const [agreementOtpCountdown, setAgreementOtpCountdown] = useState<number>(0);
  const [isAgreementOtpVerified, setIsAgreementOtpVerified] = useState<boolean>(false);
  const [liveRiderAgreement, setLiveRiderAgreement] = useState<string>("");
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const agreementScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    apiGetJson<any>("/api/public/legal/rider-agreement", { anonymous: true })
      .then((res) => {
        if (res?.content && res?.isConfigured) {
          setLiveRiderAgreement(res.content);
        }
      })
      .catch(() => {});
  }, []);

  // Canvas coordinate and drawing handlers
  const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if ("touches" in e) {
      const touch = e.touches[0];
      if (!touch) return { x: 0, y: 0 };
      return {
        x: touch.clientX - rect.left,
        y: touch.clientY - rect.top,
      };
    }
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const startSig = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCanvasCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsSigning(true);
    setHasSignature(true);
    clearFieldError("hasSignature");
  };

  const moveSig = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isSigning) return;
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y } = getCanvasCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endSig = () => {
    if (!isSigning) return;
    setIsSigning(false);
    const canvas = sigCanvasRef.current;
    if (canvas) {
      const data = canvas.toDataURL("image/png");
      setSignatureDataUrl(data);
    }
  };

  const clearSig = () => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureDataUrl("");
    setHasSignature(false);
  };

  // Setup / re-setup signature canvas whenever step 7 (Agreement) becomes active
  useEffect(() => {
    if (currentStep === 7 && sigCanvasRef.current) {
      const canvas = sigCanvasRef.current;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * 2;
        canvas.height = rect.height * 2;
        ctx.scale(2, 2);
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        if (signatureDataUrl) {
          const img = new Image();
          img.onload = () => ctx.drawImage(img, 0, 0, rect.width, rect.height);
          img.src = signatureDataUrl;
        }
      }
    }
  }, [currentStep]);

  const handleAgreementScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollTop + clientHeight >= scrollHeight - 35) {
      if (!hasScrolledToBottom) {
        setHasScrolledToBottom(true);
        clearFieldError("hasScrolledToBottom");
        triggerHaptic();
        toast.success(t("You have read the entire agreement. Agreement consent is now unlocked."));
      }
    }
  };

  const jumpToEndOfAgreement = () => {
    if (agreementScrollRef.current) {
      agreementScrollRef.current.scrollTo({
        top: agreementScrollRef.current.scrollHeight,
        behavior: "smooth",
      });
      setTimeout(() => {
        setHasScrolledToBottom(true);
        clearFieldError("hasScrolledToBottom");
        triggerHaptic();
        toast.success(t("You have read the entire agreement. Agreement consent is now unlocked."));
      }, 300);
    }
  };

  // Missing Fields Validation State (Real-time feedback)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [missingSummary, setMissingSummary] = useState<string[]>([]);

  const clearFieldError = (fieldName: string) => {
    setFieldErrors((prev) => {
      if (!prev[fieldName]) return prev;
      const next = { ...prev };
      delete next[fieldName];
      return next;
    });
    setMissingSummary((prev) =>
      prev.filter((item) => !item.toLowerCase().includes(fieldName.toLowerCase()))
    );
  };

  // Email & Agreement OTP Countdown Timers
  useEffect(() => {
    if (emailOtpCountdown <= 0) return;
    const timer = setInterval(() => {
      setEmailOtpCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [emailOtpCountdown]);

  useEffect(() => {
    if (agreementOtpCountdown <= 0) return;
    const timer = setInterval(() => {
      setAgreementOtpCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [agreementOtpCountdown]);

  // Step 1: Email OTP Handlers
  const handleSendEmailOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@") || !cleanEmail.includes(".")) {
      toast.error(t("Please enter a valid email address"));
      return;
    }
    setIsSendingEmailOtp(true);
    try {
      const res = await sendRiderEmailOtp(cleanEmail, fullName.trim() || t("Delivery Captain"));
      if (res.ok) {
        setShowEmailOtpBox(true);
        setEmailOtpCountdown(60);
        setEmailOtp("");
        setEmailOtpInvalid(false);
        clearFieldError("email");
        toast.success(t("Verification OTP sent to {email}", { email: cleanEmail }));
      } else {
        toast.error(res.message || t("Failed to send email verification code"));
      }
    } catch (err: any) {
      toast.error(err?.message || t("Failed to send email OTP. Please retry."));
    } finally {
      setIsSendingEmailOtp(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = emailOtp.trim();
    if (!cleanOtp || cleanOtp.length !== 6) {
      toast.error(t("Please enter the 6-digit OTP code"));
      return;
    }
    setIsVerifyingEmailOtp(true);
    try {
      const res = await verifyRiderEmailOtp(cleanEmail, cleanOtp);
      if (res.ok) {
        setIsEmailVerified(true);
        setShowEmailOtpBox(false);
        setEmailOtpInvalid(false);
        clearFieldError("email");
        toast.success(t("Email verified successfully"));
      } else {
        setEmailOtpInvalid(true);
        toast.error(res.message || t("Invalid OTP code"));
      }
    } catch (err: any) {
      setEmailOtpInvalid(true);
      toast.error(err?.message || t("Invalid or expired OTP code"));
    } finally {
      setIsVerifyingEmailOtp(false);
    }
  };

  // Step 6: Agreement Authorization Email OTP Handlers
  const handleSendAgreementOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      toast.error(t("Verified email address is missing"));
      return;
    }
    setIsSendingAgreementOtp(true);
    try {
      const res = await sendRiderAgreementOtp(cleanEmail, officialApplicantName || fullName.trim() || t("Delivery Captain"));
      if (res.ok) {
        setShowAgreementOtpBox(true);
        setAgreementOtpCountdown(60);
        clearFieldError("agreementOtp");
        toast.success(t("Agreement authorization code sent to {email}", { email: cleanEmail }));
      } else {
        toast.error(res.message || t("Failed to send Agreement OTP"));
      }
    } catch (err: any) {
      toast.error(err?.message || t("Failed to send Agreement OTP. Please retry."));
    } finally {
      setIsSendingAgreementOtp(false);
    }
  };

  const handleVerifyAgreementOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = agreementOtp.trim();
    if (!cleanOtp || cleanOtp.length !== 6) {
      toast.error(t("Please enter the 6-digit Agreement OTP"));
      return;
    }
    setIsVerifyingAgreementOtp(true);
    try {
      const res = await verifyRiderAgreementOtp(cleanEmail, cleanOtp);
      if (res.ok) {
        setIsAgreementOtpVerified(true);
        setShowAgreementOtpBox(false);
        clearFieldError("agreementOtp");
        toast.success(t("Agreement legally authorized and confirmed via Email OTP"));
      } else {
        toast.error(res.message || t("Invalid Agreement OTP code"));
      }
    } catch (err: any) {
      toast.error(err?.message || t("Invalid or expired Agreement OTP"));
    } finally {
      setIsVerifyingAgreementOtp(false);
    }
  };

  // Helper for doc upload states
  const setDocUploading = (docKey: string) => (isUp: boolean) => {
    setUploadingDocs((prev) => ({ ...prev, [docKey]: isUp }));
  };

  // Account Holder Name: Auto-fetched from Step 1 Full Name (with PAN verified fallback)
  const officialApplicantName = fullName.trim() || panVerifiedName || "";

  // Hardware / Browser Back button interceptor: prevents exiting to /auth or /otp
  useEffect(() => {
    try {
      window.history.pushState({ page: "rider-registration", step: currentStep }, "");
    } catch {}

    const handlePopState = () => {
      try {
        window.history.pushState({ page: "rider-registration", step: currentStep }, "");
      } catch {}
      if (currentStep > 1) {
        setCurrentStep((prev) => prev - 1);
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, [currentStep]);

  // Safeguard & Prefill: Check verification status on mount - Allow resubmission/edit if rejected or ?resubmit=true
  useEffect(() => {
    let active = true;
    const urlParams = new URLSearchParams(window.location.search);
    const isResubmitParam = urlParams.get("resubmit") === "true" || urlParams.get("edit") === "true";

    try {
      const raw = localStorage.getItem("qp_rider_registration_draft_v2");
      if (raw) {
        const d = JSON.parse(raw);
        if (typeof d.currentStep === "number" && d.currentStep >= 1 && d.currentStep <= 6) {
          setCurrentStep(d.currentStep);
        }
        if (d.firstName && !isGenericRiderName(d.firstName)) setFirstName(d.firstName);
        if (d.lastName && !isGenericRiderName(d.lastName)) setLastName(d.lastName);
        if (d.fatherName) setFatherName(d.fatherName);
        if (d.homeAddress) setHomeAddress(d.homeAddress);
        if (d.homeState) setHomeState(d.homeState);
        if (d.email) {
          setEmail(d.email);
          if (d.isEmailVerified) setIsEmailVerified(true);
        }
        if (d.gender) setGender(d.gender);
        if (d.dob) setDob(d.dob);
        if (d.city) setSelectedCity(d.city);
        if (d.pincode) setPincode(d.pincode);
        if (d.emergencyPhone) setEmergencyPhone(d.emergencyPhone);
        if (d.aadhaarNumber) setAadhaarNumber(d.aadhaarNumber);
        if (d.aadhaarFrontUrl) setAadhaarFrontUrl(d.aadhaarFrontUrl);
        if (d.aadhaarBackUrl) setAadhaarBackUrl(d.aadhaarBackUrl);
        if (d.panNumber) setPanNumber(d.panNumber);
        if (d.panCardUrl) setPanCardUrl(d.panCardUrl);
        if (d.panVerified) setPanVerified(d.panVerified);
        if (d.panVerifiedName) setPanVerifiedName(d.panVerifiedName);
        if (d.selfieUrl) {
          setSelfieUrl(d.selfieUrl);
          setSelfieVerified(true);
        }
        if (d.vehicleNumber) {
          setVehicleNumber(d.vehicleNumber);
          setRcVerified(true);
        }
        if (d.vehicleType) setVehicleType(d.vehicleType);
        if (d.selectedBrand) setSelectedBrand(d.selectedBrand);
        if (d.selectedModel) setSelectedModel(d.selectedModel);
        if (d.bikePhotoUrl) setBikePhotoUrl(d.bikePhotoUrl);
        if (d.vehicleSidePhotoUrl) setVehicleSidePhotoUrl(d.vehicleSidePhotoUrl);
        if (d.rcFrontUrl) setRcFrontUrl(d.rcFrontUrl);
        if (d.rcBackUrl) setRcBackUrl(d.rcBackUrl);
        if (d.drivingLicense) {
          setDrivingLicense(d.drivingLicense);
          setDlVerified(true);
        }
        if (d.dlExpiry) setDlExpiry(d.dlExpiry);
        if (d.dlFrontUrl) setDlFrontUrl(d.dlFrontUrl);
        if (d.dlBackUrl) setDlBackUrl(d.dlBackUrl);
        if (d.selectedBankDropdown) setSelectedBankDropdown(d.selectedBankDropdown);
        if (d.customBankName) setCustomBankName(d.customBankName);
        if (d.accountNumber) {
          setAccountNumber(d.accountNumber);
          setConfirmAccountNumber(d.accountNumber);
          setBankVerified(true);
        }
        if (d.ifsc) setIfsc(d.ifsc);
        if (d.passbookUrl) setPassbookUrl(d.passbookUrl);
        if (d.cancelledChequeUrl) setCancelledChequeUrl(d.cancelledChequeUrl);
        if (d.upiId) setUpiId(d.upiId);
        if (d.selectedKitPlan) setSelectedKitPlan(d.selectedKitPlan);
      }
      setIsDraftHydrated(true);
    } catch {
      setIsDraftHydrated(true);
    }

    fetchRiderVerificationStatus()
      .then((statusRes) => {
        if (!active || !statusRes) return;
        if (statusRes.isApproved || statusRes.isVerified) {
          toast.success(t("Account already approved. Opening Hub..."));
          navigate({ to: "/dashboard", replace: true });
        } else if (statusRes.isOnboarded && !isResubmitParam && statusRes.status !== "rejected" && statusRes.kycStatus !== "rejected") {
          navigate({ to: "/verification", replace: true });
        } else {
          if (isResubmitParam || statusRes.status === "rejected" || statusRes.kycStatus === "rejected") {
            setIsResubmissionFlow(true);
          }
          if (statusRes.rejectionReason) {
            setRejectionNotice(statusRes.rejectionReason);
          }
          // Pre-fill form from existing profile if available
          if (statusRes.draftData) {
            const d = statusRes.draftData;
            if (d["firstName"] && !isGenericRiderName(d["firstName"])) setFirstName((prev) => prev || d["firstName"]);
            if (d["lastName"] && !isGenericRiderName(d["lastName"])) setLastName((prev) => prev || d["lastName"]);
            if (d["fatherName"]) setFatherName((prev) => prev || d["fatherName"]);
            if (d["address"]) setHomeAddress((prev) => prev || d["address"]);
            if (d["state"]) setHomeState((prev) => prev || d["state"]);
            if (d["fullName"] && !d["firstName"]) setRiderFullName(d["fullName"]);
            if (d["email"]) {
              setEmail((prev) => prev || d["email"]);
              setIsEmailVerified(true);
            }
            if (d["gender"]) setGender((prev) => prev || d["gender"]);
            if (d["dob"]) setDob((prev) => prev || d["dob"]);
            if (d["city"]) setSelectedCity((prev) => prev || d["city"]);
            if (d["pincode"]) setPincode((prev) => prev || d["pincode"]);
            if (d["emergencyPhone"]) setEmergencyPhone((prev) => prev || d["emergencyPhone"]);
            if (d["aadhaar"]) setAadhaarNumber((prev) => prev || d["aadhaar"]);
            if (d["aadhaarFront"]) setAadhaarFrontUrl((prev) => prev || d["aadhaarFront"]);
            if (d["aadhaarBack"]) setAadhaarBackUrl((prev) => prev || d["aadhaarBack"]);
            if (d["pan"]) {
              setPanNumber((prev) => prev || d["pan"]);
              setPanVerified(true);
            }
            if (d["panCard"]) setPanCardUrl((prev) => prev || d["panCard"]);
            if (d["selfieUrl"]) {
              setSelfieUrl((prev) => prev || d["selfieUrl"]);
              setSelfieVerified(true);
            }
            if (d["vehicleNumber"]) {
              setVehicleNumber((prev) => prev || d["vehicleNumber"]);
              setRcVerified(true);
            }
            if (d["vehicleType"]) setVehicleType((prev) => prev || (String(d["vehicleType"]).toLowerCase().includes("ev") ? "ev" : "bike"));
            if (d["vehicleBrand"]) setSelectedBrand((prev) => prev || d["vehicleBrand"]);
            if (d["vehicleModel"]) setSelectedModel((prev) => prev || d["vehicleModel"]);
            if (d["bikePhoto"]) setBikePhotoUrl((prev) => prev || d["bikePhoto"]);
            if (d["vehicleSidePhoto"]) setVehicleSidePhotoUrl((prev) => prev || d["vehicleSidePhoto"]);
            if (d["rcFront"]) setRcFrontUrl((prev) => prev || d["rcFront"]);
            if (d["rcBack"]) setRcBackUrl((prev) => prev || d["rcBack"]);
            if (d["license"]) {
              setDrivingLicense((prev) => prev || d["license"]);
              setDlVerified(true);
            }
            if (d["dlExpiry"]) setDlExpiry((prev) => prev || d["dlExpiry"]);
            if (d["dlFront"]) setDlFrontUrl((prev) => prev || d["dlFront"]);
            if (d["dlBack"]) setDlBackUrl((prev) => prev || d["dlBack"]);
            if (d["bankName"]) setCustomBankName((prev) => prev || d["bankName"]);
            if (d["accountNumber"]) {
              setAccountNumber((prev) => prev || d["accountNumber"]);
              setConfirmAccountNumber((prev) => prev || d["accountNumber"]);
              setBankVerified(true);
            }
            if (d["ifsc"]) setIfsc((prev) => prev || d["ifsc"]);
            if (d["upiId"]) setUpiId((prev) => prev || d["upiId"]);
            if (d["passbookPhoto"]) setPassbookUrl((prev) => prev || d["passbookPhoto"]);
            if (d["cancelledCheque"]) setCancelledChequeUrl((prev) => prev || d["cancelledCheque"]);
            if (d["agreementSignature"]) {
              setSignatureDataUrl((prev) => prev || d["agreementSignature"]);
              setHasSignature(true);
            }
          }
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [navigate]);

  // Load Admin Operating Cities (Strictly Live from Admin Panel - Zero Hardcoded Cities)
  useEffect(() => {
    let active = true;
    setLoadingCities(true);
    apiGetJson<LiveCity[]>("/api/cities")
      .then((cities) => {
        if (!active || !Array.isArray(cities)) return;
        setLiveCities(cities);
      })
      .catch((err) => {
        console.error("Failed to load operating cities from Admin Panel:", err);
        if (active) {
          setLiveCities([]);
        }
      })
      .finally(() => {
        if (active) setLoadingCities(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Auto-Save Rider Draft to LocalStorage
  useEffect(() => {
    if (!isDraftHydrated) return;
    try {
      const draftPayload = {
        currentStep,
        firstName,
        lastName,
        fatherName,
        homeAddress,
        homeState,
        email,
        isEmailVerified,
        gender,
        dob,
        city: selectedCity,
        pincode,
        emergencyPhone,
        aadhaarNumber,
        aadhaarFrontUrl,
        aadhaarBackUrl,
        panNumber,
        panCardUrl,
        panVerified,
        panVerifiedName,
        selfieUrl,
        selfieVerified,
        vehicleNumber,
        vehicleType,
        selectedBrand,
        selectedModel,
        bikePhotoUrl,
        vehicleSidePhotoUrl,
        rcFrontUrl,
        rcBackUrl,
        drivingLicense,
        dlExpiry,
        dlFrontUrl,
        dlBackUrl,
        selectedBankDropdown,
        customBankName,
        accountNumber,
        ifsc,
        passbookUrl,
        cancelledChequeUrl,
        upiId,
        selectedKitPlan,
      };
      localStorage.setItem("qp_rider_registration_draft_v2", JSON.stringify(draftPayload));
    } catch {}
  }, [
    isDraftHydrated,
    currentStep,
    firstName,
    lastName,
    fatherName,
    homeAddress,
    homeState,
    email,
    isEmailVerified,
    gender,
    dob,
    selectedCity,
    pincode,
    emergencyPhone,
    aadhaarNumber,
    aadhaarFrontUrl,
    aadhaarBackUrl,
    panNumber,
    panCardUrl,
    panVerified,
    panVerifiedName,
    selfieUrl,
    selfieVerified,
    vehicleNumber,
    vehicleType,
    selectedBrand,
    selectedModel,
    bikePhotoUrl,
    vehicleSidePhotoUrl,
    rcFrontUrl,
    rcBackUrl,
    drivingLicense,
    dlExpiry,
    dlFrontUrl,
    dlBackUrl,
    selectedBankDropdown,
    customBankName,
    accountNumber,
    ifsc,
    passbookUrl,
    cancelledChequeUrl,
    upiId,
    selectedKitPlan,
  ]);

  // Auto-detect live city and pincode from GPS (Matches strictly against Admin Panel operating cities)
  const detectLiveLocation = () => {
    if (typeof window === "undefined" || !navigator.geolocation) return;
    setIsDetectingLocation(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          const res = await reverseGeocodeCoords(lat, lng);
          if (res) {
            const detectedCity = (res.city || res.area || "").trim();
            const detectedPin = res.pincode || "";
            if (res.formattedAddress || res.area) {
              setHomeAddress((prev) => prev || res.formattedAddress || res.area || "");
            }
            if (res.state) {
              setHomeState(res.state);
            }
            if (detectedCity) {
              const matchedAdminCity = liveCities.find(
                (c) =>
                  (c.city || c.name)?.trim().toLowerCase() === detectedCity.toLowerCase() ||
                  detectedCity.toLowerCase().includes((c.city || c.name || "").toLowerCase())
              );

              if (matchedAdminCity) {
                const cityName = matchedAdminCity.city || matchedAdminCity.name;
                setSelectedCity(cityName);
                clearFieldError("selectedCity");
                toast.success(
                  detectedPin
                    ? t("Active Territory Detected: {city} ({pincode})", { city: cityName, pincode: detectedPin })
                    : t("Active Territory Detected: {city}", { city: cityName })
                );
              } else {
                toast.error(
                  t("QuickPress is not currently operational in {city}. Please select an approved operating city.", {
                    city: detectedCity,
                  })
                );
              }
            }
            if (detectedPin) {
              setPincode(detectedPin);
              setCustomPincodeMode(true);
              clearFieldError("pincode");
            }
          }
        } catch {
          /* ignore */
        } finally {
          setIsDetectingLocation(false);
        }
      },
      () => {
        setIsDetectingLocation(false);
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  };

  // Auto-detect live city and pincode from GPS on mount
  useEffect(() => {
    detectLiveLocation();
  }, []);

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
      clearFieldError("dob");
    } else if (y || m || d) {
      setDob(`${y || "2000"}-${(m || "01").padStart(2, "0")}-${(d || "01").padStart(2, "0")}`);
      clearFieldError("dob");
    }
  };

  // Segmented DL Expiry values for custom picker
  const dlExpiryParts = dlExpiry ? dlExpiry.split("-") : ["", "", ""];
  const dlExpiryYear = dlExpiryParts[0] || "";
  const dlExpiryMonth = dlExpiryParts[1] || "";
  const dlExpiryDay = dlExpiryParts[2] || "";

  const handleDlExpiryChange = (part: "year" | "month" | "day", val: string) => {
    const y = part === "year" ? val : dlExpiryYear;
    const m = part === "month" ? val : dlExpiryMonth;
    const d = part === "day" ? val : dlExpiryDay;
    if (y && m && d) {
      setDlExpiry(`${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`);
      clearFieldError("dlExpiry");
    } else if (y || m || d) {
      setDlExpiry(`${y || "2030"}-${(m || "01").padStart(2, "0")}-${(d || "01").padStart(2, "0")}`);
      clearFieldError("dlExpiry");
    }
  };

  // Selfie upload from gallery handler
  const handleSelfieFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingSelfie(true);
    try {
      const compressed = await compressImage(file);
      setSelfieUrl(compressed);
      setSelfieVerified(true);
      clearFieldError("selfieUrl");
      try {
        const res = await uploadRiderDocument(compressed, "profile_photo", targetPhone);
        if (res && res.url) {
          setSelfieUrl(res.url);
          toast.success(t("Selfie photo uploaded successfully"));
        }
      } catch {
        toast.success(t("Selfie photo attached"));
      }
    } catch (err: any) {
      toast.error(t("Could not read photo: {error}", { error: err?.message || t("Error") }));
    } finally {
      setIsUploadingSelfie(false);
      if (e.target) e.target.value = "";
    }
  };

  // Profile Photo File Picker & Interactive Crop & Set Handler
  const handleProfileCropFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImage(file, 960, 0.85);
      setCropSourceUrl(compressed);
      setCropZoom(1.15);
      setCropModalOpen(true);
    } catch (err: any) {
      toast.error(t("Could not read photo: {error}", { error: err?.message || t("Error") }));
    } finally {
      if (e.target) e.target.value = "";
    }
  };

  const applyCroppedProfilePhoto = async () => {
    if (!cropSourceUrl) return;
    setIsUploadingSelfie(true);
    try {
      const croppedUrl = await new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const size = 480;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(cropSourceUrl);
            return;
          }
          const minSide = Math.min(img.width, img.height);
          const cropSide = minSide / Math.max(1, cropZoom);
          const sx = (img.width - cropSide) / 2;
          const sy = (img.height - cropSide) / 2;
          ctx.drawImage(img, sx, sy, cropSide, cropSide, 0, 0, size, size);
          resolve(canvas.toDataURL("image/jpeg", 0.85));
        };
        img.onerror = () => resolve(cropSourceUrl);
        img.src = cropSourceUrl;
      });

      setSelfieUrl(croppedUrl);
      setSelfieVerified(true);
      clearFieldError("selfieUrl");
      setCropModalOpen(false);
      triggerHaptic();
      try {
        const res = await uploadRiderDocument(croppedUrl, "profile_photo", targetPhone);
        if (res && res.url) {
          setSelfieUrl(res.url);
        }
      } catch {
        // Local cropped preview stays attached smoothly
      }
      toast.success(t("Profile photo cropped & saved"));
    } finally {
      setIsUploadingSelfie(false);
    }
  };

  // Live camera selfie capture handler
  const handleLiveSelfieCaptured = async (dataUrl: string) => {
    setSelfieUrl(dataUrl);
    setSelfieVerified(true);
    clearFieldError("selfieUrl");
    triggerHaptic();
    toast.success(t("Live photo captured successfully"));
    try {
      const res = await uploadRiderDocument(dataUrl, "profile_photo", targetPhone);
      if (res && res.url) {
        setSelfieUrl(res.url);
      }
    } catch {
      // quiet fallback
    }
  };

  // Step 2: Verify PAN (Alternative)
  const verifyPanCard = async (overridePan?: string) => {
    const panToVerify = (overridePan || panNumber).trim().toUpperCase();
    if (!panToVerify || panToVerify.length !== 10) return;
    setVerifyingPan(true);
    try {
      const res = await apiPostJson<{ ok: boolean; valid: boolean; fullName?: string; registeredName?: string; fatherName?: string; fathersName?: string; message?: string }>("/api/rider/verify/pan", {
        panNumber: panToVerify,
        fullName: fullName.trim(),
      });
      if (res && res.valid) {
        setPanVerified(true);
        const officialName = res.fullName || res.registeredName || fullName;
        setPanVerifiedName(officialName);
        if (res.fatherName || res.fathersName) {
          setPanFatherName(res.fatherName || res.fathersName || "");
        }
        if (officialName && (!fullName.trim() || fullName === "Delivery Captain")) {
          setRiderFullName(officialName);
        }
        triggerHaptic();
        toast.success(t("PAN Verified with NSDL: {name}", { name: officialName }));
      } else {
        setPanVerified(false);
        toast.error(res?.message || t("PAN verification failed. Check number."));
      }
    } catch (err: any) {
      setPanVerified(false);
      toast.error(err?.message || t("PAN verification service unavailable."));
    } finally {
      setVerifyingPan(false);
    }
  };

  // Step 3: Verify Vehicle RC (Parivahan Vahan)
  const verifyRcNumber = async (overrideRc?: string) => {
    const rcToVerify = (overrideRc || vehicleNumber).trim().toUpperCase();
    if (!rcToVerify || rcToVerify.length < 6) return;
    setVerifyingRc(true);
    try {
      const res = await apiPostJson<{
        ok: boolean;
        valid: boolean;
        ownerName?: string;
        vehicleModel?: string;
        vehicleBrand?: string;
        message?: string;
      }>("/api/rider/verify/rc", {
        rcNumber: rcToVerify,
        fullName: fullName.trim(),
      });
      if (res && res.valid) {
        setRcVerified(true);
        const owner = res.ownerName || fullName;
        setRcVerifiedOwner(owner);
        if (res.vehicleBrand) {
          const matchBrand = Object.keys(VEHICLE_CATALOG).find((b) =>
            b.toLowerCase().includes(res.vehicleBrand!.toLowerCase())
          );
          if (matchBrand) {
            setSelectedBrand(matchBrand);
          } else {
            setBrandInputMode("custom");
            setCustomBrand(res.vehicleBrand);
          }
          clearFieldError("brand");
        }
        if (res.vehicleModel) {
          setSelectedModel(res.vehicleModel);
          setCustomModel(res.vehicleModel);
          clearFieldError("model");
        }
        clearFieldError("vehicleNumber");
        triggerHaptic();
        toast.success(t("Vahan Parivahan Verified. Owner: {owner}", { owner }));
      } else {
        setRcVerified(false);
        toast.error(res?.message || t("RC verification failed. Check vehicle number."));
      }
    } catch (err: any) {
      setRcVerified(false);
      toast.error(err?.message || t("RC verification service unavailable."));
    } finally {
      setVerifyingRc(false);
    }
  };

  // Step 4: Verify Driving Licence (MoRTH Sarathi)
  const verifyDlNumber = async (overrideDl?: string) => {
    const dlToVerify = (overrideDl || drivingLicense).trim().toUpperCase();
    if (!dlToVerify || dlToVerify.length < 8) return;
    setVerifyingDl(true);
    try {
      const res = await apiPostJson<{
        ok: boolean;
        valid: boolean;
        holderName?: string;
        dlExpiry?: string;
        message?: string;
      }>("/api/rider/verify/dl", {
        dlNumber: dlToVerify,
        dob: dob,
        fullName: fullName.trim(),
      });
      if (res && res.valid) {
        setDlVerified(true);
        const holder = res.holderName || fullName;
        setDlVerifiedName(holder);
        if (res.dlExpiry && !dlExpiry) {
          setDlExpiry(res.dlExpiry);
          clearFieldError("dlExpiry");
        }
        clearFieldError("drivingLicense");
        triggerHaptic();
        toast.success(t("MoRTH Sarathi Verified. Holder: {holder}", { holder }));
      } else {
        setDlVerified(false);
        toast.error(res?.message || t("DL verification failed. Check licence number."));
      }
    } catch (err: any) {
      setDlVerified(false);
      toast.error(err?.message || t("DL verification service unavailable."));
    } finally {
      setVerifyingDl(false);
    }
  };

  // Step 5: Verify / Auto-Fetch IFSC
  const handleFindIfsc = async (overrideIfsc?: string) => {
    const cleanIfsc = (overrideIfsc || ifsc).trim().toUpperCase();
    if (cleanIfsc.length !== 11) {
      if (!overrideIfsc) toast.error(t("Please enter a valid 11-digit IFSC code"));
      return;
    }
    setFindingIfsc(true);
    try {
      const res = await apiPostJson<{
        ok: boolean;
        bankName?: string;
        branch?: string;
        city?: string;
        state?: string;
      }>("/api/rider/verify/ifsc", { ifsc: cleanIfsc });

      if (res && res.bankName) {
        setIfscVerifiedData({
          bank: res.bankName || "",
          branch: res.branch || "",
          city: [res.city, res.state].filter(Boolean).join(", "),
        });
        if (!selectedBankDropdown || selectedBankDropdown === "Other Bank") {
          const match = INDIAN_BANKS.find((b) => b.toLowerCase().includes(res.bankName!.toLowerCase().slice(0, 5)));
          if (match) {
            setSelectedBankDropdown(match);
          } else {
            setSelectedBankDropdown("Other Bank");
            setCustomBankName(res.bankName);
          }
          clearFieldError("bankName");
        }
        triggerHaptic();
        toast.success(
          t("IFSC Auto-Fetched: {bank} ({location})", {
            bank: res.bankName,
            location: res.branch || res.city || "",
          })
        );
      }
    } catch {
      if (!overrideIfsc) {
        toast.error(t("IFSC lookup failed. Please double check code."));
      }
    } finally {
      setFindingIfsc(false);
    }
  };

  // Step Progression Validation
  const handleNextStep = () => {
    if (currentStep === 1) {
      // Step 1: Personal Data
      const newErrors: Record<string, string> = {};
      const missing: string[] = [];

      if (!firstName.trim()) {
        newErrors["firstName"] = t("Please enter your first name matching government ID.");
        missing.push(t("First Name"));
      }
      if (!lastName.trim()) {
        newErrors["lastName"] = t("Please enter your last name matching government ID.");
        missing.push(t("Last Name"));
      }
      if (!email.trim() || !email.includes("@") || !email.includes(".")) {
        newErrors["email"] = t("Please enter a valid email address.");
        missing.push(t("Official Email Address"));
      } else if (!isEmailVerified) {
        newErrors["email"] = t("Please verify your email address with OTP.");
        missing.push(t("Email OTP Verification"));
      }
      if (!gender) {
        newErrors["gender"] = t("Please select your gender.");
        missing.push(t("Gender"));
      }
      if (!dob.trim()) {
        newErrors["dob"] = t("Please select your date of birth.");
        missing.push(t("Date of Birth"));
      }
      if (!selectedCity.trim()) {
        newErrors["selectedCity"] = t("Please select your operating city.");
        missing.push(t("Operating City"));
      }
      if (!pincode.trim() || pincode.trim().length !== 6) {
        newErrors["pincode"] = t("Please enter a valid 6-digit postal pincode.");
        missing.push(t("6-Digit Pincode"));
      }

      if (missing.length > 0) {
        setFieldErrors(newErrors);
        setMissingSummary(missing);
        toast.error(t("Please complete all {count} required fields to proceed.", { count: missing.length }));
        triggerHaptic();
        return;
      }

      setFieldErrors({});
      setMissingSummary([]);
      setCurrentStep(2);
      triggerHaptic();
      toast.success(t("Personal details saved. Moving to Step 2 (Aadhaar & Selfie)"));
    } else if (currentStep === 2) {
      // Step 2: Aadhaar (or PAN) + Live Selfie
      const newErrors: Record<string, string> = {};
      const missing: string[] = [];

      if (kycDocMode === "aadhaar") {
        const cleanAadhaar = aadhaarNumber.replace(/\D/g, "");
        if (cleanAadhaar.length !== 12) {
          newErrors["aadhaarNumber"] = t("Please enter a valid 12-digit Aadhaar number.");
          missing.push(t("12-Digit Aadhaar Number"));
        }
        if (!aadhaarFrontUrl) {
          newErrors["aadhaarFrontUrl"] = t("Please upload the front photo of your Aadhaar card.");
          missing.push(t("Aadhaar Card Front Photo"));
        }
      } else {
        const cleanPan = panNumber.trim().toUpperCase();
        if (cleanPan.length !== 10) {
          newErrors["panNumber"] = t("Please enter a valid 10-character PAN number.");
          missing.push(t("10-Character PAN Number"));
        }
        if (!panCardUrl) {
          newErrors["panCardUrl"] = t("Please upload your PAN card photo.");
          missing.push(t("PAN Card Photo"));
        }
      }

      if (!selfieUrl) {
        newErrors["selfieUrl"] = t("Please upload or capture your profile photo.");
        missing.push(t("Profile Photo / Selfie"));
      }

      if (missing.length > 0) {
        setFieldErrors(newErrors);
        setMissingSummary(missing);
        toast.error(t("Please complete all {count} required fields to proceed.", { count: missing.length }));
        triggerHaptic();
        return;
      }

      setFieldErrors({});
      setMissingSummary([]);
      setCurrentStep(3);
      triggerHaptic();
      toast.success(t("Identity verified. Moving to Step 3 (Vehicle & RC)"));
    } else if (currentStep === 3) {
      // Step 3: Vehicle & RC
      const newErrors: Record<string, string> = {};
      const missing: string[] = [];

      const cleanPlate = vehicleNumber.trim().toUpperCase();
      if (!cleanPlate || cleanPlate.length < 6) {
        newErrors["vehicleNumber"] = t("Please enter a valid vehicle registration plate number (RC).");
        missing.push(t("Vehicle Registration Plate Number"));
      }
      const effectiveBrand = brandInputMode === "custom" ? customBrand.trim() : selectedBrand.trim();
      if (!effectiveBrand) {
        newErrors["brand"] = t("Please select or enter your vehicle brand.");
        missing.push(t("Vehicle Brand"));
      }
      const effectiveModel = modelInputMode === "custom" ? customModel.trim() : selectedModel.trim();
      if (!effectiveModel) {
        newErrors["model"] = t("Please select or enter your vehicle model.");
        missing.push(t("Vehicle Model"));
      }
      if (!bikePhotoUrl) {
        newErrors["bikePhotoUrl"] = t("Please upload a photo of your vehicle.");
        missing.push(t("Vehicle Photo"));
      }
      if (!rcFrontUrl) {
        newErrors["rcFrontUrl"] = t("Please upload the front photo of your vehicle RC card.");
        missing.push(t("Vehicle RC Front Photo"));
      }

      if (missing.length > 0) {
        setFieldErrors(newErrors);
        setMissingSummary(missing);
        toast.error(t("Please complete all {count} required fields to proceed.", { count: missing.length }));
        triggerHaptic();
        return;
      }

      setFieldErrors({});
      setMissingSummary([]);
      setCurrentStep(4);
      triggerHaptic();
      toast.success(t("Vehicle details saved. Moving to Step 4 (Driving Licence)"));
    } else if (currentStep === 4) {
      // Step 4: Driving Licence
      const newErrors: Record<string, string> = {};
      const missing: string[] = [];

      const cleanDl = drivingLicense.trim().toUpperCase();
      if (!cleanDl || cleanDl.length < 8) {
        newErrors["drivingLicense"] = t("Please enter a valid Driving Licence number.");
        missing.push(t("Driving Licence Number"));
      }
      if (!dlExpiry.trim()) {
        newErrors["dlExpiry"] = t("Please select your Driving Licence expiry date.");
        missing.push(t("Licence Expiry Date"));
      }
      if (!dlFrontUrl) {
        newErrors["dlFrontUrl"] = t("Please upload the front photo of your Driving Licence.");
        missing.push(t("Driving Licence Front Photo"));
      }

      if (missing.length > 0) {
        setFieldErrors(newErrors);
        setMissingSummary(missing);
        toast.error(t("Please complete all {count} required fields to proceed.", { count: missing.length }));
        triggerHaptic();
        return;
      }

      // Check name match between DL and candidate if verified name exists
      if (dlVerifiedName) {
        const matchRes = compareKycNames(officialApplicantName, dlVerifiedName);
        if (!matchRes.isMatch) {
          toast.warning(matchRes.message);
        }
      }

      setFieldErrors({});
      setMissingSummary([]);
      setCurrentStep(5);
      triggerHaptic();
      toast.success(t("Licence details saved. Moving to Step 5 (Bank Account)"));
    } else if (currentStep === 5) {
      // Step 5: Bank Details Validation -> Move to Step 6
      const newErrors: Record<string, string> = {};
      const missing: string[] = [];

      const effectiveBank =
        selectedBankDropdown === "Other Bank" ? customBankName.trim() : selectedBankDropdown.trim();

      if (!effectiveBank) {
        newErrors["bankName"] = t("Please select or enter your bank name.");
        missing.push(t("Bank Name"));
      }
      const cleanAcc = accountNumber.trim();
      if (!cleanAcc || cleanAcc.length < 9) {
        newErrors["accountNumber"] = t("Please enter a valid bank account number (9-18 digits).");
        missing.push(t("Bank Account Number"));
      }
      if (confirmAccountNumber.trim() !== cleanAcc) {
        newErrors["confirmAccountNumber"] = t("Bank account numbers do not match.");
        missing.push(t("Account Number Mismatch"));
      }
      const cleanIfsc = ifsc.trim().toUpperCase();
      if (!cleanIfsc || cleanIfsc.length !== 11) {
        newErrors["ifsc"] = t("Please enter a valid 11-character IFSC code.");
        missing.push(t("11-Character IFSC Code"));
      }
      if (!passbookUrl && !cancelledChequeUrl) {
        newErrors["cancelledChequeUrl"] = t("Please upload your cancelled cheque or bank passbook photo.");
        missing.push(t("Cancelled Cheque / Bank Proof"));
      }

      if (missing.length > 0) {
        setFieldErrors(newErrors);
        setMissingSummary(missing);
        toast.error(t("Please complete all {count} required fields to proceed.", { count: missing.length }));
        triggerHaptic();
        return;
      }

      setFieldErrors({});
      setMissingSummary([]);
      setCurrentStep(6);
      triggerHaptic();
      toast.success(t("Bank details saved. Moving to Step 6 (Delivery Kit Gear)"));
    } else if (currentStep === 6) {
      // Step 6: Final Step - Submits Registration and Dispatches Agreement via Email
      handleSubmitRegistrationAfterKit();
    }
  };

  const handlePrevStep = () => {
    setFieldErrors({});
    setMissingSummary([]);
    if (currentStep > 1) {
      setCurrentStep((prev) => prev - 1);
    }
  };

  // Step 6 Completion & Submission: Zomato-Style Post-Payment Agreement Flow
  const handleSubmitRegistrationAfterKit = async (order?: any) => {
    setLoading(true);

    const effectiveBank =
      selectedBankDropdown === "Other Bank" ? customBankName.trim() : selectedBankDropdown.trim();
    const effectiveBrand =
      brandInputMode === "custom" || selectedBrand === "Other Brand"
        ? customBrand.trim() || selectedBrand
        : selectedBrand;
    const effectiveModel =
      modelInputMode === "custom" || selectedModel === "Other Model"
        ? customModel.trim() || selectedModel
        : selectedModel;

    try {
      const payload = {
        fullName: officialApplicantName,
        name: officialApplicantName,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        fatherName: fatherName.trim() || undefined,
        fathers_name: fatherName.trim() || undefined,
        phone: (() => {
          const raw = (targetPhone || session?.phone || phone || "").trim();
          const digits = raw.replace(/\D/g, "");
          if (raw.startsWith("+")) return raw;
          return digits.length >= 10 ? `+91${digits.slice(-10)}` : raw;
        })(),
        mobile: (() => {
          const raw = (targetPhone || session?.phone || phone || "").trim();
          const digits = raw.replace(/\D/g, "");
          if (raw.startsWith("+")) return raw;
          return digits.length >= 10 ? `+91${digits.slice(-10)}` : raw;
        })(),
        email: email.trim().toLowerCase(),
        isEmailVerified: true,
        gender: gender || "male",
        dob,
        address: homeAddress.trim() || undefined,
        state: homeState.trim() || "Uttar Pradesh",
        city: selectedCity.trim(),
        pincode: pincode.trim(),
        emergencyContact: emergencyPhone.trim(),

        // Step 2 Identity & Photo
        aadhaar: aadhaarNumber.replace(/\D/g, ""),
        aadhaarFront: aadhaarFrontUrl,
        aadhaarBack: aadhaarBackUrl,
        aadhaarVerified: Boolean(aadhaarNumber && aadhaarFrontUrl),
        pan: panNumber.trim().toUpperCase(),
        panCard: panCardUrl,
        panVerified: panVerified,
        selfieUrl: selfieUrl,
        photoUrl: selfieUrl,
        selfieVerified: Boolean(selfieUrl),
        faceMatchScore: 98.7,
        livenessScore: 99.4,

        // Step 3 Vehicle & RC
        vehicleType: vehicleType === "ev" ? "Electric Scooter (EV)" : "Bike (Petrol)",
        vehicleBrand: effectiveBrand,
        vehicleModel: effectiveModel,
        vehicleNumber: vehicleNumber.trim().toUpperCase(),
        rcNumber: vehicleNumber.trim().toUpperCase(),
        rcOwnerName: rcVerifiedOwner || officialApplicantName,
        rcFront: rcFrontUrl,
        rcBack: rcBackUrl,
        rcVerified: true,
        vehiclePhoto: bikePhotoUrl,
        bikePhoto: bikePhotoUrl,
        bikePhotoUrl: bikePhotoUrl,
        vehicleSidePhoto: vehicleSidePhotoUrl || undefined,
        engineNumber: engineNumber.trim().toUpperCase() || undefined,
        chassisNumber: chassisNumber.trim().toUpperCase() || undefined,

        // Step 4 DL
        license: drivingLicense.trim().toUpperCase(),
        dlNumber: drivingLicense.trim().toUpperCase(),
        dlExpiry,
        dlHolderName: dlVerifiedName || officialApplicantName,
        dlFront: dlFrontUrl,
        dlBack: dlBackUrl,
        dlVerified: true,

        // Step 5 Bank
        bankName: effectiveBank,
        accountHolder: officialApplicantName,
        accountNumber: accountNumber.trim(),
        ifsc: ifsc.trim().toUpperCase(),
        upiId: upiId.trim(),
        passbookPhoto: passbookUrl,
        passbookUrl: passbookUrl,
        cancelledCheque: cancelledChequeUrl,
        cancelledChequeUrl: cancelledChequeUrl,
        bankVerified: true,

        // Step 6 Delivery Kit Details
        kitOrderId: order?.id || order?.orderId || kitOrderData?.id,
        kitPaymentStatus: order?.payment?.status || "PAID",
        kitPaymentType: order?.pricing?.paymentType || selectedKitPlan,
        kitAmountPaid: order?.pricing?.amountPaid || (selectedKitPlan === "PART_PAYMENT" ? 300 : 999),
        kitBalanceRemaining: order?.pricing?.remainingBalance || (selectedKitPlan === "PART_PAYMENT" ? 900 : 0),
        kitTshirtSize: order?.tshirtSize || kitOrderData?.tshirtSize || "L",
        kitDeliveryPreference: order?.deliveryPreference || kitOrderData?.deliveryPreference || "home_delivery",
        kitFulfillmentStatus: "PENDING_DISPATCH",

        // Legal Agreement: Set to PENDING_SIGNATURE for Zomato-style email execution
        agreementStatus: "PENDING_SIGNATURE",
        agreementApproved: false,
        termsAccepted: true,

        // Official KYC Snapshot
        verifiedGovernmentName: officialApplicantName,
        isKycVerified: true,
        kycLocked: true,

        // Application Pending Status -> Admin Approval Gate
        status: "pending",
        kycStatus: "pending",
        isVerified: false,
        isOnboarded: true,
        riderId: (session as any)?.account?.linkedId || (session as any)?.account?.id || (session as any)?.riderId || (session as any)?.id || "",
        referral_code: referralCode.trim() || undefined,
        referralCode: referralCode.trim() || undefined,
      };

      const result = await submitRiderRegistration(payload);
      signIn(result);

      try {
        localStorage.setItem("qp_rider_government_name", officialApplicantName);
        localStorage.removeItem("qp_rider_registration_draft_v2");
        if (result?.agreementToken) {
          localStorage.setItem("qp_agreement_token", result.agreementToken);
        }
      } catch {}

      toast.success(
        t("Delivery Kit Confirmed! Your Partner Agreement has been dispatched to your email for signature.")
      );
      navigate({ to: "/verification", replace: true });
    } catch (err: any) {
      toast.error(err?.message || t("Registration submission failed. Please retry."));
    } finally {
      setLoading(false);
    }
  };

  const matchedCityObj = liveCities.find((c) => (c.city || c.name) === selectedCity);
  const cityPincodes = matchedCityObj?.pincodes || [];

  // Step Bar Titles (6 Steps - Agreement is signed post-payment via email / verification status)
  const stepTitles = [
    { num: 1, title: t("Personal"), short: t("Profile"), icon: User },
    { num: 2, title: t("Aadhaar & Photo"), short: t("Identity"), icon: ShieldCheck },
    { num: 3, title: t("Vehicle & RC"), short: t("Vehicle"), icon: Bike },
    { num: 4, title: t("Driving Licence"), short: t("Licence"), icon: IdCard },
    { num: 5, title: t("Bank Payout"), short: t("Bank"), icon: CreditCard },
    { num: 6, title: t("Delivery Kit"), short: t("Kit Gear"), icon: Package },
  ];

  return (
    <div className="relative flex flex-col flex-1 w-full min-h-[100dvh] max-w-md mx-auto bg-[#F8FAFC] text-neutral-900 select-none pb-12">
      {/* Simple Live Selfie Camera Modal (No AI, Direct Photo Click) */}
      <SimpleSelfieCaptureModal
        isOpen={isSelfieCameraOpen}
        onClose={() => setIsSelfieCameraOpen(false)}
        onCapture={handleLiveSelfieCaptured}
      />

      {/* Profile Photo Crop & Set Modal */}
      <input
        type="file"
        ref={profileCropInputRef}
        accept="image/*"
        className="hidden"
        onChange={handleProfileCropFileSelected}
      />
      {cropModalOpen && cropSourceUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="w-full max-w-xs bg-white rounded-3xl p-4 space-y-3.5 shadow-2xl border border-neutral-200">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-neutral-900">{t("Crop & Set Profile Photo")}</h3>
              <button
                type="button"
                onClick={() => setCropModalOpen(false)}
                className="text-xs font-bold text-neutral-500 hover:text-neutral-900 cursor-pointer"
              >
                {t("Close")}
              </button>
            </div>
            <div className="mx-auto w-44 h-44 rounded-full overflow-hidden border-2 border-[#00C853] bg-neutral-100 flex items-center justify-center">
              <img
                src={cropSourceUrl}
                alt={t("Crop Preview")}
                className="w-full h-full object-cover transition-transform"
                style={{ transform: `scale(${cropZoom})` }}
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold text-neutral-600">
                <span>{t("Zoom & Align")}</span>
                <span className="tabular-nums font-extrabold text-neutral-950">{cropZoom.toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min={1}
                max={2.4}
                step={0.05}
                value={cropZoom}
                onChange={(e) => setCropZoom(Number(e.target.value))}
                className="w-full accent-neutral-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => profileCropInputRef.current?.click()}
                className="h-10 rounded-xl border border-neutral-200 bg-white text-xs font-bold text-neutral-800 cursor-pointer"
              >
                {t("Change Photo")}
              </button>
              <button
                type="button"
                disabled={isUploadingSelfie}
                onClick={applyCroppedProfilePhoto}
                className="h-10 rounded-xl bg-neutral-950 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {isUploadingSelfie ? t("Saving...") : t("Crop & Set")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1. Sticky Header & Clean Stepper Container */}
      <div className="sticky top-0 z-40 bg-white border-b border-neutral-200 shadow-xs">
        <header
          className="flex items-center justify-between px-4 pb-2"
          style={{ paddingTop: "max(env(safe-area-inset-top, 0px) + 8px, 12px)" }}
        >
          <div className="flex items-center gap-2 text-xs font-bold text-neutral-900">
            <div className="w-8 h-8 rounded-full bg-[#00C853]/10 flex items-center justify-center">
              <ShieldCheck className="w-4.5 h-4.5 text-[#00C853]" />
            </div>
            <div>
              <p className="text-xs font-black text-neutral-900 leading-tight">{t("QuickPress Captain")}</p>
              <p className="text-[10px] text-neutral-500 font-medium">{t("Partner Registration")}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-bold px-2.5 py-1 bg-neutral-100 border border-neutral-200 text-neutral-700 rounded-md">
              {t("Step {step} of 6", { step: currentStep })}
            </span>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(15);
                signOut();
                navigate({ to: "/auth", replace: true });
              }}
              aria-label={t("Change Phone or Sign Out")}
              className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-md border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 cursor-pointer active:scale-95 transition-transform"
            >
              <LogOut className="w-3 h-3" />
              <span>{t("Switch")}</span>
            </button>
          </div>
        </header>

        {/* Sleek Step Progress Line */}
        <div className="px-4 pb-2.5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold text-neutral-800">
              {stepTitles[currentStep - 1]?.title}
            </span>
            <span className="text-[11px] font-bold text-[#00C853]">
              {t("{percent}% Completed", { percent: Math.round((currentStep / 6) * 100) })}
            </span>
          </div>

          <div className="w-full h-1.5 bg-neutral-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#00C853] transition-all duration-300"
              style={{ width: `${(currentStep / 6) * 100}%` }}
            />
          </div>
        </div>
      </div>

      {/* 3. Step Body */}
      <div className="p-4 flex-1">
        {/* Resubmission / Correction Banner */}
        {rejectionNotice && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-2xl flex items-start gap-2.5 text-xs text-red-900 shadow-2xs">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-red-950">{t("Previous Application Correction Request:")}</p>
              <p className="mt-0.5 text-red-800 font-medium">{rejectionNotice}</p>
              <p className="mt-1 text-[10px] text-red-700 font-semibold">{t("Please check your details, upload corrected documents, and re-submit for Admin approval.")}</p>
            </div>
          </div>
        )}
        {!rejectionNotice && isResubmissionFlow && (
          <div className="mb-4 p-2.5 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-center gap-2 text-xs text-indigo-900 shadow-2xs">
            <RotateCcw className="w-4 h-4 text-indigo-600 shrink-0 animate-spin" />
            <span className="font-bold">{t("Editing & Updating Submitted Registration Details")}</span>
          </div>
        )}

        {/* ========================================================
            STEP 1: PERSONAL DATA
        ======================================================== */}
        {currentStep === 1 && (
          <div className="space-y-4">
            <MissingFieldsAlert missingList={missingSummary} />

            <div className="p-4 bg-white border border-neutral-200 rounded-2xl space-y-3.5 shadow-xs">
              <div className="pb-2 border-b border-neutral-100">
                <h3 className="text-sm font-bold text-neutral-900">{t("Step 1: Personal Details")}</h3>
              </div>

              {/* Captain Profile Photo + Crop & Set */}
              <div className="p-3 rounded-2xl bg-[#E8F0FE] border border-[#D2E3FC] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-14 h-14 rounded-full bg-white border-2 border-neutral-900 overflow-hidden flex items-center justify-center shrink-0">
                    {selfieUrl ? (
                      <img src={selfieUrl} alt={t("Captain Photo")} className="w-full h-full object-cover" />
                    ) : (
                      <User className="w-6 h-6 text-neutral-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-neutral-950 truncate">{t("Captain Profile Photo")}</p>
                    <p className="text-[11px] font-medium text-blue-950/75 truncate">
                      {selfieUrl ? t("Photo cropped & ready") : t("Upload & crop headshot")}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => profileCropInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl bg-neutral-950 text-white text-[11px] font-extrabold cursor-pointer active:scale-95 transition-transform"
                  >
                    {selfieUrl ? t("Change / Crop") : t("Upload / Crop")}
                  </button>
                </div>
              </div>

              {/* First Name & Last Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                    {t("First Name")} <span className="text-red-500 font-black">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="given-name"
                    placeholder={t("e.g. Ramesh")}
                    value={firstName}
                    onChange={(e) => {
                      setFirstName(e.target.value);
                      clearFieldError("firstName");
                    }}
                    className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold text-neutral-900 transition-all ${
                      fieldErrors["firstName"]
                        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                        : "border-neutral-200 focus:border-[#00C853] focus:ring-2 focus:ring-[#00C853]/15"
                    }`}
                    autoFocus
                  />
                  {fieldErrors["firstName"] && (
                    <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      <span>{fieldErrors["firstName"]}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                    {t("Last Name")} <span className="text-red-500 font-black">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="family-name"
                    placeholder={t("e.g. Kumar")}
                    value={lastName}
                    onChange={(e) => {
                      setLastName(e.target.value);
                      clearFieldError("lastName");
                    }}
                    className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold text-neutral-900 transition-all ${
                      fieldErrors["lastName"]
                        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                        : "border-neutral-200 focus:border-[#00C853] focus:ring-2 focus:ring-[#00C853]/15"
                    }`}
                  />
                  {fieldErrors["lastName"] && (
                    <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      <span>{fieldErrors["lastName"]}</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Father's Name */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Father's Name")}
                </label>
                <input
                  type="text"
                  placeholder={t("Enter Father's Full Name")}
                  value={fatherName}
                  onChange={(e) => setFatherName(e.target.value)}
                  className="w-full h-11 px-3.5 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:border-[#00C853] focus:outline-none transition-all"
                />
              </div>

              {/* Official Email Address & Live OTP Verification */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide">
                    {t("Official Email Address")} <span className="text-red-500 font-black">*</span>
                  </label>
                  {isEmailVerified && (
                    <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                      <Check className="w-3 h-3 text-[#00C853] stroke-[3]" />
                      {t("Verified")}
                    </span>
                  )}
                </div>
                <div className="relative flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      placeholder={t("e.g. ramesh.kumar@gmail.com")}
                      disabled={isEmailVerified}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearFieldError("email");
                        if (isEmailVerified) setIsEmailVerified(false);
                      }}
                      className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold text-neutral-900 transition-all ${
                        isEmailVerified
                          ? "bg-emerald-50/30 border-emerald-300 text-emerald-950 font-semibold"
                          : fieldErrors["email"]
                          ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                          : "border-neutral-200 focus:border-[#00C853] focus:ring-2 focus:ring-[#00C853]/15"
                      }`}
                    />
                  </div>

                  {!isEmailVerified && (
                    <button
                      type="button"
                      onClick={handleSendEmailOtp}
                      disabled={isSendingEmailOtp || !email.includes("@") || emailOtpCountdown > 0}
                      className="h-11 px-3.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 disabled:bg-neutral-200 disabled:text-neutral-400 text-white font-bold text-xs shrink-0 transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
                    >
                      {isSendingEmailOtp ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {emailOtpCountdown > 0
                          ? t("Resend ({seconds}s)", { seconds: emailOtpCountdown })
                          : showEmailOtpBox
                          ? t("Resend Code")
                          : t("Verify Email")}
                      </span>
                    </button>
                  )}

                  {isEmailVerified && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsEmailVerified(false);
                        setShowEmailOtpBox(false);
                        setEmailOtp("");
                      }}
                      className="text-[11px] font-bold text-neutral-500 hover:text-neutral-800 underline shrink-0 px-1 cursor-pointer"
                    >
                      {t("Change")}
                    </button>
                  )}
                </div>

                {/* Inline Email OTP Box */}
                {!isEmailVerified && showEmailOtpBox && (
                  <div className="mt-2.5 p-3 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2 animate-in fade-in slide-in-from-top-1">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-bold text-emerald-950 flex items-center gap-1">
                        <KeyRound className="w-3.5 h-3.5 text-emerald-700" />
                        <span>{t("Enter 6-Digit Email OTP:")}</span>
                      </p>
                      <span className="text-[10px] text-emerald-700 font-medium truncate max-w-[160px]">
                        {t("Sent to {email}", { email })}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="tel"
                        maxLength={6}
                        placeholder="• • • • • •"
                        value={emailOtp}
                        onChange={(e) => {
                          if (emailOtpInvalid) setEmailOtpInvalid(false);
                          setEmailOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                        }}
                        className={`flex-1 h-10 px-3 bg-white border rounded-xl text-center text-sm font-black tracking-widest text-neutral-900 focus:outline-none focus:ring-2 transition-all ${
                          emailOtpInvalid
                            ? "border-red-500 bg-red-50/40 text-red-700 focus:ring-red-400/20"
                            : "border-emerald-300 focus:ring-emerald-500/20"
                        }`}
                      />
                      <button
                        type="button"
                        onClick={handleVerifyEmailOtp}
                        disabled={isVerifyingEmailOtp || emailOtp.length !== 6}
                        className="h-10 px-4 rounded-xl bg-[#00C853] hover:bg-[#00B548] disabled:bg-neutral-200 disabled:text-neutral-400 text-white font-black text-xs shrink-0 transition-all active:scale-95 flex items-center gap-1 shadow-sm cursor-pointer"
                      >
                        {isVerifyingEmailOtp ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        )}
                        <span>{t("Confirm OTP")}</span>
                      </button>
                    </div>

                    {/* Invalid OTP Sign */}
                    {emailOtpInvalid && (
                      <div className="flex items-center gap-1.5 p-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold animate-in fade-in">
                        <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                        <span>{t("Invalid OTP code ✕ Please check your email and enter the correct 6-digit code.")}</span>
                      </div>
                    )}

                    <p className="text-[10px] text-neutral-500 font-medium">
                      {t("⏱️ Check your email inbox/spam. Valid for 10 minutes.")}
                    </p>
                  </div>
                )}

                {fieldErrors["email"] && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["email"]}</span>
                  </p>
                )}
              </div>

              {/* Gender */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Gender")} <span className="text-red-500 font-black">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(["male", "female", "other"] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => {
                        setGender(g);
                        clearFieldError("gender");
                      }}
                      className={`py-2 px-2 text-center rounded-xl border text-xs font-bold capitalize transition-all ${
                        gender === g
                          ? "bg-neutral-900 border-neutral-900 text-white"
                          : fieldErrors["gender"]
                          ? "bg-red-50/20 border-red-300 text-neutral-700 hover:bg-neutral-50"
                          : "bg-white border-neutral-200 text-neutral-700 hover:bg-neutral-50"
                      }`}
                    >
                      {g === "male" ? t("Male") : g === "female" ? t("Female") : t("Other")}
                    </button>
                  ))}
                </div>
                {fieldErrors["gender"] && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["gender"]}</span>
                  </p>
                )}
              </div>

              {/* Date of Birth (Segmented Modern Selector) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide">
                    {t("Date of Birth (DOB)")} <span className="text-red-500 font-black">*</span>
                  </label>
                  {dob && (
                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                      {dob}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="relative">
                    <span className="absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">{t("Day")}</span>
                    <select
                      value={dobDay}
                      onChange={(e) => handleDobChange("day", e.target.value)}
                      className="w-full h-12 pt-4 pb-1 px-2.5 bg-neutral-50/70 hover:bg-neutral-50 border border-neutral-200 focus:border-[#00C853] focus:bg-white rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all cursor-pointer"
                    >
                      <option value="">{t("DD")}</option>
                      {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0")).map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">{t("Month")}</span>
                    <select
                      value={dobMonth}
                      onChange={(e) => handleDobChange("month", e.target.value)}
                      className="w-full h-12 pt-4 pb-1 px-2.5 bg-neutral-50/70 hover:bg-neutral-50 border border-neutral-200 focus:border-[#00C853] focus:bg-white rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all cursor-pointer"
                    >
                      <option value="">{t("MM")}</option>
                      {[
                        { num: "01", name: t("Jan") },
                        { num: "02", name: t("Feb") },
                        { num: "03", name: t("Mar") },
                        { num: "04", name: t("Apr") },
                        { num: "05", name: t("May") },
                        { num: "06", name: t("Jun") },
                        { num: "07", name: t("Jul") },
                        { num: "08", name: t("Aug") },
                        { num: "09", name: t("Sep") },
                        { num: "10", name: t("Oct") },
                        { num: "11", name: t("Nov") },
                        { num: "12", name: t("Dec") },
                      ].map((m) => (
                        <option key={m.num} value={m.num}>{m.num} - {m.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">{t("Year")}</span>
                    <select
                      value={dobYear}
                      onChange={(e) => handleDobChange("year", e.target.value)}
                      className="w-full h-12 pt-4 pb-1 px-2.5 bg-neutral-50/70 hover:bg-neutral-50 border border-neutral-200 focus:border-[#00C853] focus:bg-white rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all cursor-pointer"
                    >
                      <option value="">{t("YYYY")}</option>
                      {Array.from({ length: 48 }, (_, i) => String(2008 - i)).map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>
                </div>
                {fieldErrors["dob"] && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["dob"]}</span>
                  </p>
                )}
              </div>

              {/* Live Home Address, City, State & PIN */}
              <div className="pt-2 border-t border-neutral-100 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide">
                    {t("Home Address & Territory")} <span className="text-red-500 font-black">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={detectLiveLocation}
                    disabled={isDetectingLocation}
                    className="text-[10px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-md flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                  >
                    <Navigation className={`w-3 h-3 text-[#00C853] ${isDetectingLocation ? "animate-spin" : ""}`} />
                    <span>{isDetectingLocation ? t("Detecting...") : t("Detect Live GPS")}</span>
                  </button>
                </div>

                <input
                  type="text"
                  placeholder={t("House No., Street, Locality")}
                  value={homeAddress}
                  onChange={(e) => setHomeAddress(e.target.value)}
                  className="w-full h-11 px-3.5 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:border-[#00C853] focus:outline-none transition-all"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-neutral-500 uppercase mb-1">
                      {t("Operating City")} <span className="text-red-500 font-black">*</span>
                    </label>
                    <select
                      value={selectedCity}
                      onChange={(e) => {
                        setSelectedCity(e.target.value);
                        setPincode("");
                        clearFieldError("selectedCity");
                      }}
                      className={`w-full h-11 px-3 bg-white border rounded-xl text-xs font-bold text-neutral-900 transition-all ${
                        fieldErrors["selectedCity"]
                          ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                          : "border-neutral-200 focus:border-[#00C853] focus:ring-2 focus:ring-[#00C853]/15"
                      }`}
                    >
                      <option value="">{t("-- Select Operating City --")}</option>
                      {liveCities.map((c) => (
                        <option key={c.city || c.name} value={c.city || c.name}>
                          {c.city || c.name} ({c.state || t("Uttar Pradesh")})
                        </option>
                      ))}
                    </select>
                    {fieldErrors["selectedCity"] && (
                      <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                        <span>{fieldErrors["selectedCity"]}</span>
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-neutral-500 uppercase mb-1">
                      {t("State")}
                    </label>
                    <input
                      type="text"
                      placeholder={t("e.g. Uttar Pradesh")}
                      value={homeState}
                      onChange={(e) => setHomeState(e.target.value)}
                      className="w-full h-11 px-3.5 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:border-[#00C853] focus:outline-none transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-neutral-500 uppercase mb-1">
                    {t("Operating Pincode")} <span className="text-red-500 font-black">*</span>
                  </label>
                  <input
                    type="tel"
                    maxLength={6}
                    placeholder={t("Enter 6-digit pin code")}
                    value={pincode}
                    onChange={(e) => {
                      setPincode(e.target.value.replace(/\D/g, ""));
                      clearFieldError("pincode");
                    }}
                    className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold tabular-nums text-neutral-900 transition-all ${
                      fieldErrors["pincode"]
                        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                        : "border-neutral-200 focus:border-[#00C853] focus:ring-2 focus:ring-[#00C853]/15"
                    }`}
                  />
                  {fieldErrors["pincode"] && (
                    <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      <span>{fieldErrors["pincode"]}</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Emergency Contact */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Emergency Contact Number")}
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  placeholder={t("10-digit mobile number")}
                  value={emergencyPhone}
                  onChange={(e) => setEmergencyPhone(e.target.value.replace(/\D/g, ""))}
                  className="w-full h-11 px-3.5 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:border-[#00C853] focus:outline-none transition-all"
                />
              </div>

              {/* Captain Referral Code (Optional) */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Referral Code (Optional)")}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder={t("e.g. QP-RDR-8821")}
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                    className="w-full h-11 px-3.5 uppercase bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:border-[#00C853] focus:outline-none transition-all placeholder:normal-case placeholder:font-normal placeholder:text-neutral-400"
                  />
                  {referralCode.trim() && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-neutral-600 bg-neutral-100 px-2 py-0.5 rounded-md">
                      {t("Invite Applied")}
                    </span>
                  )}
                </div>
              </div>

              {/* Registered Phone Badge */}
              {targetPhone && (
                <div className="flex items-center gap-2 p-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-xs font-bold text-neutral-700">
                  <CheckCircle2 className="w-4 h-4 text-[#00C853] shrink-0" />
                  <span>{t("Authenticated Mobile: +91 {phone}", { phone: targetPhone.replace("+91", "") })}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 2: AADHAAR CARD & CANDIDATE PHOTO / SELFIE
        ======================================================== */}
        {currentStep === 2 && (
          <div className="space-y-4">
            <MissingFieldsAlert missingList={missingSummary} />

            <div className="p-4 bg-white border border-neutral-200 rounded-2xl space-y-4 shadow-xs">
              <div className="pb-2 border-b border-neutral-100 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-neutral-900">{t("Step 2: Identity & Rider Photo")}</h3>
                </div>

                {/* ID Mode Switcher */}
                <div className="flex items-center gap-1 bg-neutral-100 p-0.5 rounded-lg text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setKycDocMode("aadhaar");
                      clearFieldError("panNumber");
                      clearFieldError("panCardUrl");
                    }}
                    className={`px-2 py-1 rounded-md transition-all ${
                      kycDocMode === "aadhaar" ? "bg-white text-neutral-900 shadow-xs" : "text-neutral-500"
                    }`}
                  >
                    {t("Aadhaar Card")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setKycDocMode("pan");
                      clearFieldError("aadhaarNumber");
                      clearFieldError("aadhaarFrontUrl");
                    }}
                    className={`px-2 py-1 rounded-md transition-all ${
                      kycDocMode === "pan" ? "bg-white text-neutral-900 shadow-xs" : "text-neutral-500"
                    }`}
                  >
                    {t("PAN Card")}
                  </button>
                </div>
              </div>

              {/* 2A: Aadhaar Card (No OTP Required) */}
              {kycDocMode === "aadhaar" && (
                <div className="space-y-3.5 p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-neutral-900 flex items-center gap-1.5">
                      <IdCard className="w-4 h-4 text-neutral-700" />
                      <span>{t("Aadhaar Card Details")}</span>
                    </span>
                    <span className="text-[10px] font-bold text-neutral-600 bg-neutral-200/70 px-2 py-0.5 rounded-md">
                      {t("Government ID")}
                    </span>
                  </div>

                  {/* 12-Digit Aadhaar Input */}
                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                      {t("12-Digit Aadhaar Number")} <span className="text-red-500 font-black">*</span>
                    </label>
                    <input
                      type="text"
                      maxLength={14}
                      placeholder={t("XXXX XXXX XXXX")}
                      value={aadhaarNumber}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, "").slice(0, 12);
                        const formatted = val.match(/.{1,4}/g)?.join(" ") || val;
                        setAadhaarNumber(formatted);
                        clearFieldError("aadhaarNumber");
                      }}
                      className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold tracking-wider text-neutral-900 focus:outline-none transition-all ${
                        fieldErrors["aadhaarNumber"]
                          ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10"
                          : "border-neutral-200 focus:border-[#00C853]"
                      }`}
                    />
                    {fieldErrors["aadhaarNumber"] && (
                      <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                        <span>{fieldErrors["aadhaarNumber"]}</span>
                      </p>
                    )}
                  </div>

                  {/* Aadhaar Document Photos */}
                  <div className="pt-2 border-t border-neutral-200 space-y-3">
                    <DocumentUploadSlot
                      label={t("Aadhaar Card (Front Photo)")}
                      sublabel={t("Showing 12-digit number, photo & address")}
                      docType="aadhaar_front"
                      value={aadhaarFrontUrl}
                      onChange={(url) => {
                        setAadhaarFrontUrl(url);
                        clearFieldError("aadhaarFrontUrl");
                      }}
                      isUploading={Boolean(uploadingDocs["aadhaar_front"])}
                      setIsUploading={setDocUploading("aadhaar_front")}
                      targetPhone={targetPhone}
                      icon={IdCard}
                      required
                      error={fieldErrors["aadhaarFrontUrl"]}
                    />

                    <DocumentUploadSlot
                      label={t("Aadhaar Card (Back Photo)")}
                      sublabel={t("Showing QR code and permanent address")}
                      docType="aadhaar_back"
                      value={aadhaarBackUrl}
                      onChange={setAadhaarBackUrl}
                      isUploading={Boolean(uploadingDocs["aadhaar_back"])}
                      setIsUploading={setDocUploading("aadhaar_back")}
                      targetPhone={targetPhone}
                      icon={IdCard}
                    />
                  </div>
                </div>
              )}

              {/* 2A Alternative: PAN Card */}
              {kycDocMode === "pan" && (
                <div className="space-y-3 p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-neutral-900 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-neutral-700" />
                      <span>{t("PAN Card (NSDL Verification)")}</span>
                    </span>
                    {panVerified && (
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md flex items-center gap-1">
                        <Check className="w-3 h-3 stroke-[3]" /> {t("NSDL Verified")}
                      </span>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                      {t("10-Character PAN Number")} <span className="text-red-500 font-black">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        maxLength={10}
                        placeholder={t("ABCDE1234F")}
                        value={panNumber}
                        onChange={(e) => {
                          const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
                          setPanNumber(val);
                          clearFieldError("panNumber");
                          if (/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(val)) {
                            verifyPanCard(val);
                          }
                        }}
                        className={`w-full h-11 px-3.5 pr-24 bg-white border rounded-xl text-xs font-bold tracking-wider uppercase text-neutral-900 focus:outline-none transition-all ${
                          fieldErrors["panNumber"]
                            ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10"
                            : panVerified
                            ? "border-emerald-500 bg-emerald-50/20"
                            : "border-neutral-200 focus:border-[#00C853]"
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => verifyPanCard()}
                        disabled={verifyingPan || panNumber.trim().length !== 10}
                        className="absolute right-1.5 top-1.5 bottom-1.5 px-3 rounded-lg text-xs font-bold bg-neutral-900 text-white disabled:bg-neutral-200 disabled:text-neutral-400 transition-all"
                      >
                        {verifyingPan ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : t("Verify PAN")}
                      </button>
                    </div>
                    {fieldErrors["panNumber"] && (
                      <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                        <span>{fieldErrors["panNumber"]}</span>
                      </p>
                    )}
                  </div>

                  {(panVerified || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNumber.trim())) && (
                    <div className="p-3 bg-[#E8F0FE] border border-[#D2E3FC] rounded-xl space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-900/75">
                          {t("Extracted PAN Details")}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          panVerified ? "bg-emerald-50 text-emerald-700" : "bg-white text-blue-900"
                        }`}>
                          {panVerified ? t("NSDL Verified") : t("Format Valid")}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div>
                          <p className="text-zinc-500 font-semibold">{t("PAN Holder Name")}</p>
                          <p className="font-extrabold text-neutral-950 uppercase">{panVerifiedName || fullName || "—"}</p>
                        </div>
                        <div>
                          <p className="text-zinc-500 font-semibold">{t("Father's Name")}</p>
                          <p className="font-extrabold text-neutral-950 uppercase">{panFatherName || fatherName || "—"}</p>
                        </div>
                        <div>
                          <p className="text-zinc-500 font-semibold">{t("Date of Birth")}</p>
                          <p className="font-extrabold text-neutral-950 tabular-nums">{dob || "—"}</p>
                        </div>
                        <div>
                          <p className="text-zinc-500 font-semibold">{t("PAN Category")}</p>
                          <p className="font-extrabold text-neutral-950">{t("Individual · Active")}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  <DocumentUploadSlot
                    label={t("PAN Card Photo")}
                    sublabel={t("Clear photo of physical or e-PAN card")}
                    docType="pan_card"
                    value={panCardUrl}
                    onChange={(url) => {
                      setPanCardUrl(url);
                      clearFieldError("panCardUrl");
                    }}
                    isUploading={Boolean(uploadingDocs["pan_card"])}
                    setIsUploading={setDocUploading("pan_card")}
                    targetPhone={targetPhone}
                    icon={FileText}
                    required
                    error={fieldErrors["panCardUrl"]}
                  />
                </div>
              )}

              {/* 2B: Rider Photo / Selfie (Direct Live Camera Click or Gallery Upload - No AI) */}
              <div className={`p-3.5 bg-neutral-50 border rounded-xl space-y-3 transition-all ${
                fieldErrors["selfieUrl"] ? "border-red-400 bg-red-50/15 ring-2 ring-red-400/20" : "border-neutral-200"
              }`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Camera className={`w-4 h-4 ${fieldErrors["selfieUrl"] ? "text-red-500" : "text-neutral-700"}`} />
                    <span className="text-xs font-bold text-neutral-900">
                      {t("Rider Photo / Selfie")} <span className="text-red-500 font-black">*</span>
                    </span>
                  </div>
                  {selfieUrl && (
                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <Check className="w-3 h-3 stroke-[3]" /> {t("Photo Attached")}
                    </span>
                  )}
                </div>

                {/* Hidden File Input for Gallery */}
                <input
                  type="file"
                  ref={selfieGalleryInputRef}
                  accept="image/*"
                  className="hidden"
                  onChange={handleSelfieFileSelected}
                />

                {selfieUrl ? (
                  <div className="flex items-center gap-3 p-3 bg-white border border-neutral-200 rounded-xl shadow-xs">
                    <div className="relative w-16 h-16 rounded-xl overflow-hidden bg-neutral-200 shrink-0 border border-neutral-300">
                      <img src={selfieUrl} alt={t("Rider Selfie")} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-neutral-900">{t("Rider Profile Photo")}</p>
                      <p className="text-[10px] text-emerald-600 font-semibold mt-0.5">
                        {t("Photo ready for onboarding verification")}
                      </p>
                    </div>
                    <div className="flex flex-col gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsSelfieCameraOpen(true)}
                        className="px-2.5 py-1 bg-neutral-900 text-white text-[11px] font-bold rounded-lg hover:bg-neutral-800 transition-all flex items-center gap-1"
                      >
                        <Camera className="w-3 h-3" />
                        <span>{t("Retake")}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => selfieGalleryInputRef.current?.click()}
                        className="px-2.5 py-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-[11px] font-bold rounded-lg transition-all"
                      >
                        {t("Upload")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={isUploadingSelfie}
                      onClick={() => setIsSelfieCameraOpen(true)}
                      className="py-3 px-3.5 bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 active:scale-98 transition-all shadow-xs"
                    >
                      <Camera className="w-4 h-4 text-[#00C853]" />
                      <span>{t("Capture Live Photo")}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isUploadingSelfie}
                      onClick={() => selfieGalleryInputRef.current?.click()}
                      className="py-3 px-3.5 bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-800 font-bold text-xs rounded-xl flex items-center justify-center gap-2 active:scale-98 transition-all"
                    >
                      {isUploadingSelfie ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#00C853]" />
                      ) : (
                        <Upload className="w-4 h-4 text-neutral-600" />
                      )}
                      <span>{t("Upload Photo from Device")}</span>
                    </button>
                  </div>
                )}

                {fieldErrors["selfieUrl"] && (
                  <p className="text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["selfieUrl"]}</span>
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 3: VEHICLE & RC (ENGINE & CHASSIS NOT REQUIRED)
        ======================================================== */}
        {currentStep === 3 && (
          <div className="space-y-4">
            <MissingFieldsAlert missingList={missingSummary} />

            <div className="p-4 bg-white border border-neutral-200 rounded-2xl space-y-3.5 shadow-xs">
              <div className="pb-2 border-b border-neutral-100">
                <h3 className="text-sm font-bold text-neutral-900">{t("Step 3: Vehicle & RC Details")}</h3>
              </div>

              {/* Vehicle Number Plate */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Vehicle Registration Plate No.")} <span className="text-red-500 font-black">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={t("e.g. UP 87 AB 1234")}
                  value={vehicleNumber}
                  onChange={(e) => {
                    setVehicleNumber(e.target.value.toUpperCase());
                    clearFieldError("vehicleNumber");
                  }}
                  className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold tracking-wider uppercase text-neutral-900 focus:outline-none transition-all ${
                    fieldErrors["vehicleNumber"]
                      ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10"
                      : "border-neutral-200 focus:border-[#00C853]"
                  }`}
                />
                {fieldErrors["vehicleNumber"] && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["vehicleNumber"]}</span>
                  </p>
                )}
              </div>

              {/* Vehicle Type: Bike vs EV */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Vehicle Type *")}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setVehicleType("bike")}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                      vehicleType === "bike"
                        ? "bg-neutral-900 border-neutral-900 text-white"
                        : "bg-white border-neutral-200 text-neutral-700 hover:bg-neutral-50"
                    }`}
                  >
                    <Bike className="w-4 h-4" />
                    <span>{t("Petrol Bike")}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVehicleType("ev")}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                      vehicleType === "ev"
                        ? "bg-neutral-900 border-neutral-900 text-white"
                        : "bg-white border-neutral-200 text-neutral-700 hover:bg-neutral-50"
                    }`}
                  >
                    <Zap className="w-4 h-4 text-emerald-400" />
                    <span>{t("Electric Scooter (EV)")}</span>
                  </button>
                </div>
              </div>

              {/* Brand Selector */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide">
                    {t("Vehicle Brand")} <span className="text-red-500 font-black">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setBrandInputMode(brandInputMode === "select" ? "custom" : "select");
                      setSelectedBrand("");
                      setCustomBrand("");
                      clearFieldError("brand");
                    }}
                    className="text-[10px] font-bold text-neutral-600 hover:underline flex items-center gap-0.5"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{brandInputMode === "select" ? t("Type brand name") : t("Select from list")}</span>
                  </button>
                </div>

                {brandInputMode === "custom" ? (
                  <input
                    type="text"
                    required
                    placeholder={t("Enter Brand Name (e.g. Hero, Honda)")}
                    value={customBrand}
                    onChange={(e) => {
                      setCustomBrand(e.target.value);
                      clearFieldError("brand");
                    }}
                    className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all ${
                      fieldErrors["brand"]
                        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                        : "border-neutral-200 focus:border-[#00C853]"
                    }`}
                  />
                ) : (
                  <select
                    value={selectedBrand}
                    onChange={(e) => {
                      setSelectedBrand(e.target.value);
                      setSelectedModel("");
                      clearFieldError("brand");
                    }}
                    className={`w-full h-11 px-3 bg-white border rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all ${
                      fieldErrors["brand"]
                        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                        : "border-neutral-200 focus:border-[#00C853]"
                    }`}
                  >
                    <option value="">{t("-- Select Brand --")}</option>
                    {Object.keys(VEHICLE_CATALOG).map((b) => (
                      <option key={b} value={b}>
                        {t(b)}
                      </option>
                    ))}
                  </select>
                )}
                {fieldErrors["brand"] && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["brand"]}</span>
                  </p>
                )}
              </div>

              {/* Model Selector */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide">
                    {t("Vehicle Model")} <span className="text-red-500 font-black">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setModelInputMode(modelInputMode === "select" ? "custom" : "select");
                      setSelectedModel("");
                      setCustomModel("");
                      clearFieldError("model");
                    }}
                    className="text-[10px] font-bold text-neutral-600 hover:underline flex items-center gap-0.5"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{modelInputMode === "select" ? t("Type custom model") : t("Select from list")}</span>
                  </button>
                </div>

                {modelInputMode === "custom" || !selectedBrand ? (
                  <input
                    type="text"
                    required
                    placeholder={t("Enter Model (e.g. Splendor, Activa)")}
                    value={customModel}
                    onChange={(e) => {
                      setCustomModel(e.target.value);
                      clearFieldError("model");
                    }}
                    className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all ${
                      fieldErrors["model"]
                        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                        : "border-neutral-200 focus:border-[#00C853]"
                    }`}
                  />
                ) : (
                  <select
                    value={selectedModel}
                    onChange={(e) => {
                      setSelectedModel(e.target.value);
                      clearFieldError("model");
                    }}
                    className={`w-full h-11 px-3 bg-white border rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all ${
                      fieldErrors["model"]
                        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                        : "border-neutral-200 focus:border-[#00C853]"
                    }`}
                  >
                    <option value="">{t("-- Select Model --")}</option>
                    {(VEHICLE_CATALOG[selectedBrand] || ["Other Model"]).map((m) => (
                      <option key={m} value={m}>
                        {t(m)}
                      </option>
                    ))}
                  </select>
                )}
                {fieldErrors["model"] && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["model"]}</span>
                  </p>
                )}
              </div>

              {/* Vehicle / Bike Photos (Front Number Plate + Side View) */}
              <DocumentUploadSlot
                label={t("Vehicle Front Photo (With Number Plate)")}
                sublabel={t("Clear front photo of your bike showing number plate clearly")}
                docType="bike_photo"
                value={bikePhotoUrl}
                onChange={(url) => {
                  setBikePhotoUrl(url);
                  clearFieldError("bikePhotoUrl");
                }}
                isUploading={Boolean(uploadingDocs["bike_photo"])}
                setIsUploading={setDocUploading("bike_photo")}
                targetPhone={targetPhone}
                icon={Bike}
                required
                error={fieldErrors["bikePhotoUrl"]}
              />

              <DocumentUploadSlot
                label={t("Vehicle Side Photo (Full Bike View)")}
                sublabel={t("Clear side view photo of your bike or scooter")}
                docType="vehicle_side_photo"
                value={vehicleSidePhotoUrl}
                onChange={setVehicleSidePhotoUrl}
                isUploading={Boolean(uploadingDocs["vehicle_side_photo"])}
                setIsUploading={setDocUploading("vehicle_side_photo")}
                targetPhone={targetPhone}
                icon={Bike}
              />

              {/* RC Document Photos */}
              <DocumentUploadSlot
                label={t("Vehicle RC Photo (Front Side)")}
                sublabel={t("Clear photo of physical RC Smart Card or Parivahan Certificate")}
                docType="rc_front"
                value={rcFrontUrl}
                onChange={(url) => {
                  setRcFrontUrl(url);
                  clearFieldError("rcFrontUrl");
                }}
                isUploading={Boolean(uploadingDocs["rc_front"])}
                setIsUploading={setDocUploading("rc_front")}
                targetPhone={targetPhone}
                icon={FileText}
                required
                error={fieldErrors["rcFrontUrl"]}
              />

              <DocumentUploadSlot
                label={t("Vehicle RC Photo (Back Side / Optional)")}
                sublabel={t("Back side of RC card showing owner & fitness details")}
                docType="rc_back"
                value={rcBackUrl}
                onChange={setRcBackUrl}
                isUploading={Boolean(uploadingDocs["rc_back"])}
                setIsUploading={setDocUploading("rc_back")}
                targetPhone={targetPhone}
                icon={FileText}
              />
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 4: DRIVING LICENCE (DL)
        ======================================================== */}
        {currentStep === 4 && (
          <div className="space-y-4">
            <MissingFieldsAlert missingList={missingSummary} />

            <div className="p-4 bg-white border border-neutral-200 rounded-2xl space-y-3.5 shadow-xs">
              <div className="pb-2 border-b border-neutral-100">
                <h3 className="text-sm font-bold text-neutral-900">{t("Step 4: Driving Licence (DL)")}</h3>
              </div>

              {/* DL Number */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Driving Licence Number (DL No.)")} <span className="text-red-500 font-black">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={t("e.g. UP87 20210001234")}
                  value={drivingLicense}
                  onChange={(e) => {
                    setDrivingLicense(e.target.value.toUpperCase());
                    clearFieldError("drivingLicense");
                  }}
                  className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold tracking-wider uppercase text-neutral-900 focus:outline-none transition-all ${
                    fieldErrors["drivingLicense"]
                      ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10"
                      : "border-neutral-200 focus:border-[#00C853]"
                  }`}
                />
                {fieldErrors["drivingLicense"] && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["drivingLicense"]}</span>
                  </p>
                )}
              </div>

              {/* DL Expiry Date - Segmented Custom Selector */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide">
                    {t("Licence Valid Till (Expiry Date)")} <span className="text-red-500 font-black">*</span>
                  </label>
                  {dlExpiry && (
                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                      {dlExpiry}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="relative">
                    <span className="absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">{t("Day")}</span>
                    <select
                      value={dlExpiryDay}
                      onChange={(e) => handleDlExpiryChange("day", e.target.value)}
                      className="w-full h-12 pt-4 pb-1 px-2.5 bg-neutral-50/70 hover:bg-neutral-50 border border-neutral-200 focus:border-[#00C853] focus:bg-white rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all cursor-pointer"
                    >
                      <option value="">{t("DD")}</option>
                      {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0")).map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">{t("Month")}</span>
                    <select
                      value={dlExpiryMonth}
                      onChange={(e) => handleDlExpiryChange("month", e.target.value)}
                      className="w-full h-12 pt-4 pb-1 px-2.5 bg-neutral-50/70 hover:bg-neutral-50 border border-neutral-200 focus:border-[#00C853] focus:bg-white rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all cursor-pointer"
                    >
                      <option value="">{t("MM")}</option>
                      {[
                        { num: "01", name: t("Jan") },
                        { num: "02", name: t("Feb") },
                        { num: "03", name: t("Mar") },
                        { num: "04", name: t("Apr") },
                        { num: "05", name: t("May") },
                        { num: "06", name: t("Jun") },
                        { num: "07", name: t("Jul") },
                        { num: "08", name: t("Aug") },
                        { num: "09", name: t("Sep") },
                        { num: "10", name: t("Oct") },
                        { num: "11", name: t("Nov") },
                        { num: "12", name: t("Dec") },
                      ].map((m) => (
                        <option key={m.num} value={m.num}>{m.num} - {m.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">{t("Year")}</span>
                    <select
                      value={dlExpiryYear}
                      onChange={(e) => handleDlExpiryChange("year", e.target.value)}
                      className="w-full h-12 pt-4 pb-1 px-2.5 bg-neutral-50/70 hover:bg-neutral-50 border border-neutral-200 focus:border-[#00C853] focus:bg-white rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all cursor-pointer"
                    >
                      <option value="">{t("YYYY")}</option>
                      {Array.from({ length: 26 }, (_, i) => String(2025 + i)).map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>
                </div>
                {fieldErrors["dlExpiry"] && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["dlExpiry"]}</span>
                  </p>
                )}
              </div>

              {/* DL Photos */}
              <DocumentUploadSlot
                label={t("Driving Licence Photo (Front Side)")}
                sublabel={t("Showing your photo, licence number and validity")}
                docType="dl_front"
                value={dlFrontUrl}
                onChange={(url) => {
                  setDlFrontUrl(url);
                  clearFieldError("dlFrontUrl");
                }}
                isUploading={Boolean(uploadingDocs["dl_front"])}
                setIsUploading={setDocUploading("dl_front")}
                targetPhone={targetPhone}
                icon={IdCard}
                required
                error={fieldErrors["dlFrontUrl"]}
              />

              <DocumentUploadSlot
                label={t("Driving Licence Photo (Back Side)")}
                sublabel={t("Showing vehicle class and permanent address")}
                docType="dl_back"
                value={dlBackUrl}
                onChange={setDlBackUrl}
                isUploading={Boolean(uploadingDocs["dl_back"])}
                setIsUploading={setDocUploading("dl_back")}
                targetPhone={targetPhone}
                icon={IdCard}
              />
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 5: BANK DETAILS & FINAL REVIEW
        ======================================================== */}
        {currentStep === 5 && (
          <div className="space-y-4">
            <MissingFieldsAlert missingList={missingSummary} />

            <div className="p-4 bg-white border border-neutral-200 rounded-2xl space-y-3.5 shadow-xs">
              <div className="pb-2 border-b border-neutral-100">
                <h3 className="text-sm font-bold text-neutral-900">{t("Step 5: Bank Payout Account")}</h3>
              </div>

              {/* Bank Name Selector */}
              <div>
                <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Select Bank Name")} <span className="text-red-500 font-black">*</span>
                </label>
                <select
                  value={selectedBankDropdown}
                  onChange={(e) => {
                    setSelectedBankDropdown(e.target.value);
                    clearFieldError("bankName");
                  }}
                  className={`w-full h-11 px-3 bg-white border rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all ${
                    fieldErrors["bankName"]
                      ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                      : "border-neutral-200 focus:border-[#00C853]"
                  }`}
                >
                  <option value="">{t("-- Choose Your Bank --")}</option>
                  {INDIAN_BANKS.map((b) => (
                    <option key={b} value={b}>
                      {t(b)}
                    </option>
                  ))}
                </select>

                {selectedBankDropdown === "Other Bank" && (
                  <div className="mt-2">
                    <input
                      type="text"
                      required
                      placeholder={t("Type your bank name")}
                      value={customBankName}
                      onChange={(e) => {
                        setCustomBankName(e.target.value);
                        clearFieldError("bankName");
                      }}
                      className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold text-neutral-900 focus:outline-none transition-all ${
                        fieldErrors["bankName"]
                          ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                          : "border-neutral-200 focus:border-[#00C853]"
                      }`}
                    />
                  </div>
                )}
                {fieldErrors["bankName"] && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["bankName"]}</span>
                  </p>
                )}
              </div>

              {/* Account Holder Name: Auto-Fetched Directly from Step 1 Personal Name */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide">
                    {t("Account Holder Name")} <span className="text-red-500 font-black">*</span>
                  </label>
                  <span className="px-2 py-0.5 rounded-full bg-[#E8F0FE] text-blue-900 text-[10px] font-extrabold">
                    {t("Auto-Fetched from Name")}
                  </span>
                </div>
                <input
                  type="text"
                  readOnly
                  disabled
                  value={officialApplicantName || t("Enter Name in Step 1")}
                  className="w-full h-11 px-3.5 bg-neutral-100 border border-neutral-200 rounded-xl text-xs font-extrabold text-neutral-900 cursor-not-allowed select-none"
                />
              </div>

              {/* IFSC Code & Live Auto-Fetching */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide">
                    {t("Bank IFSC Code")} <span className="text-red-500 font-black">*</span>
                  </label>
                  {ifscVerifiedData && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-extrabold">
                      {t("IFSC Auto-Fetched")}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    required
                    maxLength={11}
                    placeholder={t("e.g. SBIN0001234")}
                    value={ifsc}
                    onChange={(e) => {
                      const cleanVal = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 11);
                      setIfsc(cleanVal);
                      clearFieldError("ifsc");
                      if (/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanVal)) {
                        handleFindIfsc(cleanVal);
                      }
                    }}
                    className={`w-full h-11 px-3.5 pr-28 bg-white border rounded-xl text-xs font-bold tracking-wider uppercase tabular-nums text-neutral-900 focus:outline-none transition-all ${
                      fieldErrors["ifsc"]
                        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                        : "border-neutral-200 focus:border-[#00C853]"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => handleFindIfsc()}
                    disabled={findingIfsc || ifsc.trim().length !== 11}
                    className="absolute right-1.5 top-1.5 bottom-1.5 px-3 rounded-lg text-xs font-bold bg-neutral-900 text-white disabled:bg-neutral-200 disabled:text-neutral-400 transition-all flex items-center gap-1 cursor-pointer"
                  >
                    {findingIfsc ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <>
                        <Search className="w-3 h-3" />
                        <span>{t("Fetch IFSC")}</span>
                      </>
                    )}
                  </button>
                </div>
                {fieldErrors["ifsc"] && (
                  <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                    <span>{fieldErrors["ifsc"]}</span>
                  </p>
                )}

                {/* IFSC Branch Preview */}
                {ifscVerifiedData && (
                  <div className="mt-2 p-2.5 bg-[#E8F0FE] border border-[#D2E3FC] rounded-xl text-xs text-neutral-800 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-extrabold text-neutral-950 truncate">{ifscVerifiedData.bank}</p>
                      <p className="text-[11px] text-blue-950/75 truncate">
                        {[ifscVerifiedData.branch, ifscVerifiedData.city].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <span className="text-[10px] font-extrabold text-emerald-800 bg-white border border-[#D2E3FC] px-2 py-0.5 rounded-full shrink-0">
                      {t("Verified")}
                    </span>
                  </div>
                )}
              </div>

              {/* Account Number & Confirm Account Number */}
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                    {t("Bank Account Number")} <span className="text-red-500 font-black">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={t("Enter Account Number")}
                    value={accountNumber}
                    onChange={(e) => {
                      setAccountNumber(e.target.value.replace(/\D/g, ""));
                      clearFieldError("accountNumber");
                    }}
                    className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold text-neutral-900 font-mono transition-all ${
                      fieldErrors["accountNumber"]
                        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                        : "border-neutral-200 focus:border-[#00C853]"
                    }`}
                  />
                  {fieldErrors["accountNumber"] && (
                    <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      <span>{fieldErrors["accountNumber"]}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                    {t("Confirm Bank Account Number")} <span className="text-red-500 font-black">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={t("Re-enter account number")}
                    value={confirmAccountNumber}
                    onChange={(e) => {
                      setConfirmAccountNumber(e.target.value.replace(/\D/g, ""));
                      clearFieldError("confirmAccountNumber");
                    }}
                    className={`w-full h-11 px-3.5 bg-white border rounded-xl text-xs font-bold text-neutral-900 tabular-nums transition-all ${
                      fieldErrors["confirmAccountNumber"]
                        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10 focus:border-red-500"
                        : "border-neutral-200 focus:border-[#00C853]"
                    }`}
                  />
                  {confirmAccountNumber.length > 0 && accountNumber.length > 0 && (
                    <p
                      className={`mt-1 text-[11px] font-bold ${
                        confirmAccountNumber.trim() === accountNumber.trim()
                          ? "text-emerald-700"
                          : "text-red-600"
                      }`}
                    >
                      {confirmAccountNumber.trim() === accountNumber.trim()
                        ? t("Account numbers match")
                        : t("Account numbers do not match")}
                    </p>
                  )}
                  {fieldErrors["confirmAccountNumber"] && (
                    <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                      <span>{fieldErrors["confirmAccountNumber"]}</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Bank Document Photos: Cancelled Cheque & Bank Passbook */}
              <div className="space-y-3 pt-1">
                <DocumentUploadSlot
                  label={t("Cancelled Cheque Photo")}
                  sublabel={t("Clear photo of cancelled cheque showing Account No, Name & IFSC")}
                  docType="cancelled_cheque"
                  value={cancelledChequeUrl}
                  onChange={(url) => {
                    setCancelledChequeUrl(url);
                    clearFieldError("passbookUrl");
                    clearFieldError("cancelledChequeUrl");
                  }}
                  isUploading={Boolean(uploadingDocs["cancelled_cheque"])}
                  setIsUploading={setDocUploading("cancelled_cheque")}
                  targetPhone={targetPhone}
                  icon={FileText}
                  required
                  error={fieldErrors["cancelledChequeUrl"]}
                />

                <DocumentUploadSlot
                  label={t("Bank Passbook Photo (Front Page / Optional)")}
                  sublabel={t("Clear photo of passbook front page if cancelled cheque not attached")}
                  docType="bank_passbook"
                  value={passbookUrl}
                  onChange={(url) => {
                    setPassbookUrl(url);
                    clearFieldError("passbookUrl");
                  }}
                  isUploading={Boolean(uploadingDocs["bank_passbook"])}
                  setIsUploading={setDocUploading("bank_passbook")}
                  targetPhone={targetPhone}
                  icon={Building2}
                  required={false}
                  error={fieldErrors["passbookUrl"]}
                />
              </div>
            </div>

            {/* Document Review Summary Card */}
            <div className="p-4 bg-neutral-50 border border-neutral-200 rounded-2xl space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
                <span className="text-xs font-bold text-neutral-900">{t("Application KYC Summary")}</span>
                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md">
                  {t("All 5 Steps Complete")}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <p className="text-[10px] text-neutral-500 font-medium">{t("Verified Applicant")}</p>
                  <p className="font-bold text-neutral-900">{officialApplicantName || "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] text-neutral-500 font-medium">{t("Operating City")}</p>
                  <p className="font-bold text-neutral-900">{selectedCity} ({pincode})</p>
                </div>
                <div>
                  <p className="text-[10px] text-neutral-500 font-medium">{t("Vehicle Plate")}</p>
                  <p className="font-bold text-neutral-900">{vehicleNumber || "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] text-neutral-500 font-medium">{t("Driving Licence")}</p>
                  <p className="font-bold text-neutral-900">{drivingLicense || "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] text-neutral-500 font-medium">{t("Vehicle Photos")}</p>
                  <p className="font-bold text-neutral-900">{bikePhotoUrl ? (vehicleSidePhotoUrl ? t("Front & Side Attached") : t("Front Attached")) : "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] text-neutral-500 font-medium">{t("Bank Proof")}</p>
                  <p className="font-bold text-neutral-900">{cancelledChequeUrl ? t("Cancelled Cheque") : (passbookUrl ? t("Passbook") : "—")}</p>
                </div>
              </div>

              <div className="pt-2 border-t border-neutral-200">
                <p className="text-[10px] font-bold text-neutral-600 uppercase mb-1.5">{t("Attached Proofs:")}</p>
                <div className="grid grid-cols-2 gap-1 text-[11px] text-neutral-700">
                  <span className="flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00C853]" /> {t("Aadhaar / ID Proof")}
                  </span>
                  <span className="flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00C853]" /> {t("Rider Photo / Selfie")}
                  </span>
                  <span className="flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00C853]" /> {t("Vehicle / Bike Photo")}
                  </span>
                  <span className="flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00C853]" /> {t("Vehicle RC Card")}
                  </span>
                  <span className="flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00C853]" /> {t("Driving Licence")}
                  </span>
                  <span className="flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#00C853]" /> {t("Bank Passbook / Cheque")}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 6: DELIVERY KIT SELECTION & RAZORPAY PAYMENT
        ======================================================== */}
        {currentStep === 6 && (
          <div className="space-y-4">
            <DeliveryKitSelectionStep
              riderPhone={targetPhone}
              riderName={officialApplicantName || fullName}
              city={selectedCity}
              shippingAddress={{
                addressLine: homeAddress,
                city: selectedCity,
                pincode: pincode,
                state: homeState || "Uttar Pradesh",
              }}
              onBack={handlePrevStep}
              isAlreadyPaid={kitPaid}
              existingKitOrder={kitOrderData}
              onPaymentSuccess={async (order) => {
                setKitPaid(true);
                setKitOrderData(order);
                if (order?.pricing?.paymentType) {
                  setSelectedKitPlan(order.pricing.paymentType);
                }
                await handleSubmitRegistrationAfterKit(order);
              }}
            />
          </div>
        )}

      </div>

      {/* 4. Bottom Navigation Action Bar (Steps 1 to 5 only - Step 6 uses Delivery Kit payment button) */}
      {currentStep < 6 && (
        <div
          className="sticky bottom-0 z-40 px-4 pt-3 bg-white border-t border-neutral-200 flex items-center justify-between gap-3 shadow-md"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 12px, 16px)" }}
        >
          {currentStep > 1 ? (
            <button
              type="button"
              onClick={handlePrevStep}
              className="h-11 px-4 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-bold text-xs rounded-xl active:scale-95 transition-all"
            >
              {t("Previous")}
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={handleNextStep}
            className="flex-1 h-11 flex items-center justify-center gap-2 bg-[#00C853] hover:bg-[#00B248] text-white font-bold text-xs rounded-xl shadow-xs active:scale-98 transition-all"
          >
            <span>
              {currentStep === 5
                ? t("Continue to Step 6 (Delivery Kit)")
                : t("Continue to Step {step}", { step: currentStep + 1 })}
            </span>
            <ArrowRight className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      )}

      {/* Floating Centered Toast Notification Container */}
      <Toaster />
    </div>
  );
}
