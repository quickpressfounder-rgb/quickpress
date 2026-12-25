import React, { useEffect, useState, useRef } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Building2,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  QrCode,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  detectInstalledUpiApps,
  generateUpiQrDataUrl,
  type InstalledUpiApp,
} from "@/lib/upi-intent";
import {
  createCheckoutRazorpayQr,
  createRazorpayOrder,
  deleteSavedRazorpayToken,
  fetchSavedRazorpayTokens,
  payWithRazorpay,
  pollCheckoutRazorpayStatus,
  type PayResult,
} from "@/api/payments/razorpay-api";
import { onRealtimeEvent } from "@/api/core/socket-client";
import type { CheckoutCardDetails } from "@/api/core/razorpay";
import {
  fetchPaymentMethods,
  addPaymentMethod,
  removePaymentMethod,
  type PaymentMethod,
} from "@/api/customer/payments-api";
import type { RememberedPaymentPreference } from "@/api/customer/payment-preference";
import type { RazorpayToken } from "@/shared/types/payment";
import {
  AmexNetworkBadge,
  AmazonPayLogo,
  BankLogo,
  BhimUpiLogo,
  GooglePayLogo,
  MastercardNetworkBadge,
  MobikwikLogo,
  PhonePeLogo,
  PluxeeLogo,
  RuPayNetworkBadge,
  UpiBrandIcon,
  VisaNetworkBadge,
} from "./UpiLogos";

export type PaymentView = "main" | "card" | "upi_id" | "netbanking";

export const POPULAR_BANKS = [
  { name: "HDFC Bank", code: "HDFC", short: "HDFC" },
  { name: "ICICI Bank", code: "ICICI", short: "ICICI" },
  { name: "State Bank of India", code: "SBI", short: "SBI" },
  { name: "Axis Bank", code: "AXIS", short: "Axis" },
  { name: "Kotak Mahindra Bank", code: "KOTAK", short: "Kotak" },
  { name: "Punjab National Bank", code: "PNB", short: "PNB" },
];

export const ALL_OTHER_BANKS = [
  "Bank of Baroda",
  "Bank of India",
  "Canara Bank",
  "Central Bank of India",
  "City Union Bank",
  "Federal Bank",
  "IDFC FIRST Bank",
  "Indian Bank",
  "Indian Overseas Bank",
  "IndusInd Bank",
  "Jammu & Kashmir Bank",
  "Karur Vysya Bank",
  "RBL Bank",
  "South Indian Bank",
  "UCO Bank",
  "Union Bank of India",
  "Yes Bank",
];

export const BANK_CODE_MAP: Record<string, string> = {
  "HDFC Bank": "HDFC",
  "ICICI Bank": "ICIC",
  "State Bank of India": "SBIN",
  "Axis Bank": "UTIB",
  "Kotak Mahindra Bank": "KKBK",
  "Punjab National Bank": "PUNB_R",
  "Bank of Baroda": "BARB_R",
  "Bank of India": "BKID",
  "Canara Bank": "CNRB",
  "Central Bank of India": "CBIN",
  "City Union Bank": "CIUB",
  "Federal Bank": "FDRL",
  "IDFC FIRST Bank": "IDFB",
  "Indian Bank": "IDIB",
  "Indian Overseas Bank": "IOBA",
  "IndusInd Bank": "INDB",
  "Jammu & Kashmir Bank": "JAKA",
  "Karur Vysya Bank": "KVBL",
  "RBL Bank": "RATN",
  "South Indian Bank": "SIBL",
  "UCO Bank": "UCBA",
  "Union Bank of India": "UBIN",
  "Yes Bank": "YESB",
};

const DEFAULT_UPI_APPS: InstalledUpiApp[] = [
  { packageName: "com.google.android.apps.nbu.paisa.user", appName: "GPay", appId: "gpay" },
  { packageName: "com.phonepe.app", appName: "PhonePe", appId: "phonepe" },
  { packageName: "net.one97.paytm", appName: "Paytm", appId: "paytm" },
  { packageName: "com.dreamplug.androidapp", appName: "CRED", appId: "cred" },
  { packageName: "in.org.npci.upiapp", appName: "BHIM", appId: "bhim" },
  { packageName: "in.supermoney.android", appName: "super.money", appId: "supermoney" },
  { packageName: "in.amazon.mShop.android.shopping", appName: "Amazon", appId: "amazonpay" },
  { packageName: "com.whatsapp", appName: "WhatsApp", appId: "whatsapp" },
  { packageName: "com.famorganizer", appName: "FamApp", appId: "famapp" },
  { packageName: "com.naviapp", appName: "Navi", appId: "navi" },
];

export const getCardBrandMeta = (num: string) => {
  const lower = (num || "").toLowerCase().trim();
  if (lower.includes("visa")) return { brand: "visa", label: "VISA" };
  if (lower.includes("master") || lower === "mc") return { brand: "mastercard", label: "Mastercard" };
  if (lower.includes("rupay")) return { brand: "rupay", label: "RuPay" };
  if (lower.includes("amex") || lower.includes("american express")) return { brand: "amex", label: "AMEX" };

  const clean = num.replace(/\D/g, "");
  if (/^4/.test(clean)) return { brand: "visa", label: "VISA" };
  if (/^(5[1-5]|2[2-7])/.test(clean)) return { brand: "mastercard", label: "Mastercard" };
  if (/^(60|65|81|82|508)/.test(clean)) return { brand: "rupay", label: "RuPay" };
  if (/^3[47]/.test(clean)) return { brand: "amex", label: "AMEX" };
  return { brand: "generic", label: "CARD" };
};

function renderSavedUpiIcon(vpa: string) {
  const lower = vpa.toLowerCase();
  if (lower.includes("@ybl") || lower.includes("@ibl") || lower.includes("@axl")) {
    return <PhonePeLogo className="size-10" />;
  }
  if (lower.includes("@ok")) {
    return <GooglePayLogo className="size-10" />;
  }
  if (lower.includes("@paytm") || lower.includes("@ptyes")) {
    return <UpiBrandIcon appId="paytm" className="size-10" />;
  }
  if (lower.includes("@upi")) {
    return <BhimUpiLogo className="size-10" />;
  }
  return <UpiBrandIcon appId="bhim" className="size-10" />;
}

function renderSavedCardNetwork(masked: string) {
  const brand = getCardBrandMeta(masked).brand;
  if (brand === "visa") return <VisaNetworkBadge />;
  if (brand === "mastercard") return <MastercardNetworkBadge />;
  if (brand === "rupay") return <RuPayNetworkBadge />;
  if (brand === "amex") return <AmexNetworkBadge />;
  return <CreditCard className="size-5 text-slate-600" />;
}

type ActiveSelection =
  | { type: "upi_app"; packageName: string; name: string }
  | { type: "saved_upi"; method: PaymentMethod }
  | { type: "saved_card"; method: PaymentMethod }
  | { type: "tokenized_card"; token: RazorpayToken }
  | { type: "wallet"; walletCode: "amazonpay" | "mobikwik"; name: string }
  | { type: "cod" };

export type CustomOrderPayParams = {
  preferredMethod?: "upi" | "card" | "netbanking" | "wallet" | undefined;
  upiAppPackage?: string | undefined;
  vpa?: string | undefined;
  bank?: string | undefined;
  wallet?: string | undefined;
  card?: CheckoutCardDetails | undefined;
  customerId?: string | undefined;
  tokenId?: string | undefined;
  saveCard?: boolean | undefined;
};

export interface BlinkitPaymentDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  grandTotal: number;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | undefined;
  purpose?: string | undefined;
  walletBalance: number;
  hideWalletAndCod?: boolean | undefined;
  initialPreference?: RememberedPaymentPreference | null | undefined;
  onRememberOnlineMethod?: (preference: RememberedPaymentPreference) => void;
  customOrderRunner?: ((params: CustomOrderPayParams) => Promise<PayResult>) | undefined;
  onPaymentSuccess: (method: string, paymentId: string) => Promise<void>;
  onSelectCod: () => Promise<void>;
  onPaymentModeChange?: (mode: "upi" | "cod" | "wallet") => void;
}

export function BlinkitPaymentDrawer({
  isOpen,
  onClose,
  grandTotal,
  customerName,
  customerPhone,
  customerEmail,
  purpose,
  walletBalance,
  hideWalletAndCod = false,
  initialPreference,
  onRememberOnlineMethod,
  customOrderRunner,
  onPaymentSuccess,
  onSelectCod,
  onPaymentModeChange,
}: BlinkitPaymentDrawerProps) {
  const [currentView, setCurrentView] = useState<PaymentView>("main");
  const [busyMethod, setBusyMethod] = useState<string | null>(null);
  const isProcessingRef = useRef<boolean>(false);
  const [installedUpiApps, setInstalledUpiApps] = useState<InstalledUpiApp[]>([]);
  const [hasNativeBridge, setHasNativeBridge] = useState<boolean>(false);
  const [showAllUpiApps, setShowAllUpiApps] = useState<boolean>(false);
  const [useWallet, setUseWallet] = useState<boolean>(false);

  const [selected, setSelected] = useState<ActiveSelection>({
    type: "upi_app",
    packageName: "com.google.android.apps.nbu.paisa.user",
    name: "Google Pay",
  });

  const [paymentFailure, setPaymentFailure] = useState<{
    failedMethod: string;
    preferredMethod: "upi" | "card" | "netbanking" | "wallet";
    reason: string;
    isUserCancelled?: boolean;
  } | null>(null);

  // Card sub-screen state
  const [cardNumber, setCardNumber] = useState<string>("");
  const [cardExpiry, setCardExpiry] = useState<string>("");
  const [cardCvv, setCardCvv] = useState<string>("");
  const [cardHolder, setCardHolder] = useState<string>(customerName || "");
  const [saveCard, setSaveCard] = useState<boolean>(true);
  const [showCvv, setShowCvv] = useState<boolean>(false);

  // UPI ID / QR sub-screen state
  const [upiTab, setUpiTab] = useState<"id" | "qr">("id");
  const [customVpa, setCustomVpa] = useState<string>("");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [liveQrPaymentId, setLiveQrPaymentId] = useState<string | null>(null);
  const [liveQrLinkUrl, setLiveQrLinkUrl] = useState<string | null>(null);
  const [liveQrError, setLiveQrError] = useState<string | null>(null);
  const [isGeneratingQr, setIsGeneratingQr] = useState<boolean>(false);
  const [qrRetryCount, setQrRetryCount] = useState<number>(0);
  const [saveUpiForFuture, setSaveUpiForFuture] = useState<boolean>(true);
  const [upiCollectState, setUpiCollectState] = useState<{
    vpa: string;
    paymentId: string | null;
    secondsLeft: number;
  } | null>(null);
  const collectSettledRef = useRef<boolean>(false);

  // Net Banking sub-screen state
  const [selectedBank, setSelectedBank] = useState<string>("HDFC Bank");
  const [searchBankQuery, setSearchBankQuery] = useState<string>("");

  // Saved Payment Methods & Razorpay Customer Tokens
  const [savedMethods, setSavedMethods] = useState<PaymentMethod[]>([]);
  const [savedTokens, setSavedTokens] = useState<RazorpayToken[]>([]);
  const [rzpCustomerId, setRzpCustomerId] = useState<string | null>(null);
  const [savedCardCvv, setSavedCardCvv] = useState<Record<string, string>>({});

  const loadSavedMethods = async () => {
    try {
      const [res, tokenRes] = await Promise.all([
        fetchPaymentMethods({ forceRefresh: true }),
        fetchSavedRazorpayTokens().catch(() => ({ customerId: null, items: [] })),
      ]);
      const list = (res.methods || []).filter((m) => m.kind !== "credit-card" && m.kind !== "debit-card");
      setSavedMethods(list);
      setSavedTokens(tokenRes.items || []);
      setRzpCustomerId(tokenRes.customerId || null);

      if (initialPreference?.type === "saved_upi") {
        const matched = list.find(
          (m) => m.id === initialPreference.methodId || m.masked === initialPreference.vpa,
        );
        if (matched) setSelected({ type: "saved_upi", method: matched });
      } else if (initialPreference?.type === "saved_card") {
        const tokMatched = (tokenRes.items || []).find(
          (t) => t.tokenId === initialPreference.methodId || t.label === initialPreference.masked,
        );
        if (tokMatched) setSelected({ type: "tokenized_card", token: tokMatched });
      }
    } catch {
      setSavedMethods([]);
      setSavedTokens([]);
    }
  };

  const wasOpenRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;
    if (!justOpened) return;

    setCurrentView("main");
    setShowAllUpiApps(false);
    setPaymentFailure(null);
    setQrDataUrl("");
    setLiveQrPaymentId(null);
    setLiveQrLinkUrl(null);
    setLiveQrError(null);
    setUpiCollectState(null);
    collectSettledRef.current = false;
    setCardHolder(customerName || "");
    if (hideWalletAndCod) {
      setUseWallet(false);
    }
    void loadSavedMethods();

    const syncInstalledApps = () => {
      const isBridge = Boolean(window.NativeRazorpayCustom || window.AndroidUpiLauncher || window.NativeRazorpay);
      setHasNativeBridge(isBridge);
      const apps = detectInstalledUpiApps();
      setInstalledUpiApps(apps);
      const firstApp = apps[0];
      if (firstApp) {
        setSelected((prev) => {
          const isValidInitialUpi =
            initialPreference?.type === "upi_app" &&
            apps.some((a) => a.packageName === initialPreference.packageName);
          if (prev.type === "upi_app" && !isValidInitialUpi) {
            return { type: "upi_app", packageName: firstApp.packageName, name: firstApp.appName };
          }
          return prev;
        });
      }
    };

    syncInstalledApps();
    const timer = setTimeout(syncInstalledApps, 350);
    return () => clearTimeout(timer);
  }, [isOpen, customerName, initialPreference, walletBalance, grandTotal]);

  useEffect(() => {
    if (!onPaymentModeChange) return;
    if (!isOpen) {
      onPaymentModeChange("upi");
      return;
    }
    const mode: "upi" | "cod" | "wallet" =
      selected.type === "cod"
        ? "cod"
        : useWallet && walletBalance >= grandTotal
          ? "wallet"
          : "upi";
    onPaymentModeChange(mode);
  }, [isOpen, selected.type, useWallet, walletBalance, grandTotal, onPaymentModeChange]);

  const rawDigits = (customerPhone || "").replace(/\D/g, "");
  const cleanPhone =
    rawDigits.length === 12 && rawDigits.startsWith("91")
      ? rawDigits.slice(2)
      : rawDigits.length > 10
        ? rawDigits.slice(-10)
        : rawDigits;

  useEffect(() => {
    if (!isOpen) return;
    if (initialPreference) {
      if (initialPreference.type === "upi_app") {
        setSelected({
          type: "upi_app",
          packageName: initialPreference.packageName,
          name: initialPreference.name,
        });
      } else if (initialPreference.type === "wallet") {
        setSelected({
          type: "wallet",
          walletCode: initialPreference.walletCode,
          name: initialPreference.name,
        });
      } else if (initialPreference.type === "qp_wallet" && !hideWalletAndCod && walletBalance >= grandTotal) {
        setUseWallet(true);
      } else if (initialPreference.type === "netbanking") {
        setSelectedBank(initialPreference.bankName);
      } else if (initialPreference.type === "upi_id") {
        setCustomVpa(initialPreference.vpa);
      }
    }
  }, [isOpen, initialPreference, hideWalletAndCod, walletBalance, grandTotal]);

  // Live Razorpay Dynamic UPI QR Generation + Auto-Verification Poll (Zero Redirect, No Unverified Fallback QR)
  useEffect(() => {
    if (!isOpen || currentView !== "upi_id" || upiTab !== "qr" || customOrderRunner) {
      return;
    }
    if (qrDataUrl && liveQrPaymentId) return;

    let cancelled = false;
    setIsGeneratingQr(true);
    setLiveQrError(null);

    const initLiveQr = async () => {
      try {
        const walletAlloc = !hideWalletAndCod && useWallet ? appliedWalletAmount : 0;
        const order = await createRazorpayOrder({
          amount: grandTotal,
          walletAmount: walletAlloc,
          purpose: purpose || "QuickPress UPI QR Payment",
        });
        if (cancelled) return;
        if (order.fullyPaidByWallet || order.payableAmount <= 0) {
          await onPaymentSuccess("wallet", order.paymentId);
          onClose();
          return;
        }
        const qrRes = await createCheckoutRazorpayQr(order.paymentId);
        if (cancelled) return;
        if (!qrRes.qrId || (!qrRes.imageUrl && !qrRes.qrString)) {
          throw new Error("Razorpay QR could not be initialized. Please retry or use UPI App.");
        }
        setLiveQrPaymentId(qrRes.paymentId);
        setLiveQrLinkUrl(qrRes.qrString && qrRes.qrString.startsWith("http") ? qrRes.qrString : null);
        if (qrRes.qrString) {
          const rendered = await generateUpiQrDataUrl(qrRes.qrString);
          if (!cancelled) setQrDataUrl(rendered);
        } else if (qrRes.imageUrl) {
          setQrDataUrl(qrRes.imageUrl);
        }
      } catch (err) {
        if (cancelled) return;
        setQrDataUrl("");
        setLiveQrPaymentId(null);
        setLiveQrLinkUrl(null);
        setLiveQrError(
          err instanceof Error
            ? err.message
            : "Could not generate verified Razorpay QR. Please retry or select a UPI app."
        );
      } finally {
        if (!cancelled) setIsGeneratingQr(false);
      }
    };

    void initLiveQr();
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentView, upiTab, customOrderRunner, grandTotal, useWallet, hideWalletAndCod, purpose, qrRetryCount]);

  useEffect(() => {
    if (!isOpen || currentView !== "upi_id" || upiTab !== "qr" || !liveQrPaymentId) {
      return;
    }
    let settled = false;
    const handleConfirmed = async (pid: string) => {
      if (settled || isProcessingRef.current) return;
      settled = true;
      isProcessingRef.current = true;
      try {
        toast.success("UPI QR Payment Verified!");
        await onPaymentSuccess("upi", pid);
        onClose();
      } finally {
        isProcessingRef.current = false;
      }
    };

    const unsubSocket = onRealtimeEvent("checkout.payment_confirmed", (ev: Record<string, unknown>) => {
      if (String(ev["paymentId"] || "") === liveQrPaymentId && ev["verified"]) {
        void handleConfirmed(liveQrPaymentId);
      }
    });

    const interval = setInterval(() => {
      if (settled) return;
      void pollCheckoutRazorpayStatus(liveQrPaymentId)
        .then((res) => {
          if (res.verified) {
            void handleConfirmed(res.paymentId);
          }
        })
        .catch(() => { });
    }, 2500);

    return () => {
      unsubSocket();
      clearInterval(interval);
    };
  }, [isOpen, currentView, upiTab, liveQrPaymentId, onPaymentSuccess, onClose]);

  const hasActiveCollect = Boolean(upiCollectState);
  const activeCollectPaymentId = upiCollectState?.paymentId ?? null;

  // Countdown + secondary live status poll for customized in-app UPI Collect screen
  useEffect(() => {
    if (!isOpen || !hasActiveCollect) return;
    const countdown = setInterval(() => {
      setUpiCollectState((prev) => {
        if (!prev) return null;
        return { ...prev, secondsLeft: Math.max(0, prev.secondsLeft - 1) };
      });
    }, 1000);

    const pid = activeCollectPaymentId;
    if (!pid) {
      return () => clearInterval(countdown);
    }

    const completeCollect = async () => {
      if (collectSettledRef.current) return;
      collectSettledRef.current = true;
      setUpiCollectState(null);
      setBusyMethod(null);
      isProcessingRef.current = false;
      toast.success("UPI Payment Verified!");
      await onPaymentSuccess("upi", pid);
      onClose();
    };

    const unsubSocket = onRealtimeEvent("checkout.payment_confirmed", (ev: Record<string, unknown>) => {
      if (String(ev["paymentId"] || "") === pid && ev["verified"]) {
        void completeCollect();
      }
    });

    const poll = setInterval(() => {
      if (collectSettledRef.current) return;
      void pollCheckoutRazorpayStatus(pid)
        .then((res) => {
          if (res.verified) {
            void completeCollect();
          }
        })
        .catch(() => { });
    }, 2500);

    return () => {
      clearInterval(countdown);
      unsubSocket();
      clearInterval(poll);
    };
  }, [isOpen, hasActiveCollect, activeCollectPaymentId, onPaymentSuccess, onClose]);

  if (!isOpen) return null;

  // Derived Wallet split math (real server allocation via Razorpay `walletAmount`)
  const canUseWallet = !hideWalletAndCod && walletBalance > 0 && grandTotal > 0;
  const appliedWalletAmount = useWallet && canUseWallet ? Math.min(walletBalance, grandTotal) : 0;
  const remainingPayable = Math.max(0, Number((grandTotal - appliedWalletAmount).toFixed(2)));
  const isFullWalletCover = !hideWalletAndCod && useWallet && appliedWalletAmount >= grandTotal && grandTotal > 0;

  const displayedUpiApps: InstalledUpiApp[] =
    hasNativeBridge && installedUpiApps.length > 0 ? installedUpiApps : DEFAULT_UPI_APPS;
  const topUpiApps = displayedUpiApps.slice(0, 4);
  const extraUpiApps = displayedUpiApps.slice(4);

  const cardBrandMeta = getCardBrandMeta(cardNumber);

  const handleCardNumberChange = (val: string) => {
    const digits = val.replace(/\D/g, "").slice(0, 16);
    setCardNumber(digits.replace(/(\d{4})(?=\d)/g, "$1 "));
  };

  const handleExpiryChange = (val: string) => {
    const digits = val.replace(/\D/g, "").slice(0, 4);
    setCardExpiry(digits.length <= 2 ? digits : `${digits.slice(0, 2)}/${digits.slice(2)}`);
  };

  const executeOnlinePayment = async (
    methodLabel: string,
    preferredMethod: "upi" | "card" | "netbanking" | "wallet" = "upi",
    vpa?: string,
    bank?: string,
    card?: CheckoutCardDetails,
    upiAppPackage?: string,
    wallet?: string,
    walletAllocAmount?: number,
    rememberedPref?: RememberedPaymentPreference,
    tokenId?: string,
    saveCardToken?: boolean
  ) => {
    if (isProcessingRef.current || busyMethod) return;
    isProcessingRef.current = true;

    if (grandTotal <= 0) {
      toast.success("100% Promo discount applied. Placing your order...");
      await onPaymentSuccess("free_promo", `promo_free_${Date.now()}`);
      onClose();
      isProcessingRef.current = false;
      return;
    }

    setBusyMethod(methodLabel);
    setPaymentFailure(null);

    const isCollectFlow = preferredMethod === "upi" && Boolean(vpa);
    collectSettledRef.current = false;
    if (isCollectFlow && vpa) {
      setUpiCollectState({ vpa, paymentId: null, secondsLeft: 300 });
    }

    try {
      if (!isCollectFlow) {
        toast.info(`Connecting to ${methodLabel}...`);
      }

      const outcome: PayResult = customOrderRunner
        ? await customOrderRunner({
          preferredMethod,
          upiAppPackage,
          vpa,
          bank,
          wallet,
          card,
          customerId: rzpCustomerId || undefined,
          tokenId,
          saveCard: saveCardToken,
        })
        : await payWithRazorpay({
          amount: grandTotal,
          walletAmount: walletAllocAmount && walletAllocAmount > 0 ? walletAllocAmount : undefined,
          purpose: purpose || `QuickPress Laundry (${methodLabel})`,
          customerName: (card?.name || cardHolder).trim() || customerName.trim() || "QuickPress Customer",
          customerPhone: cleanPhone || "9999999999",
          customerEmail: customerEmail || undefined,
          preferredMethod,
          upiAppPackage,
          vpa,
          bank,
          wallet,
          card,
          customerId: rzpCustomerId || undefined,
          tokenId,
          saveCard: saveCardToken,
          onOrderCreated: isCollectFlow
            ? (ord) => {
                setUpiCollectState((prev) =>
                  prev ? { ...prev, paymentId: ord.paymentId } : { vpa: vpa || "", paymentId: ord.paymentId, secondsLeft: 300 }
                );
              }
            : undefined,
        });

      if (collectSettledRef.current) {
        return;
      }

      if (outcome.status === "success") {
        collectSettledRef.current = true;
        setUpiCollectState(null);
        if (rememberedPref) {
          onRememberOnlineMethod?.(rememberedPref);
        }
        toast.success(`Payment via ${methodLabel} confirmed`);
        await onPaymentSuccess(outcome.fullyPaidByWallet ? "wallet" : preferredMethod, outcome.paymentId);
        onClose();
      } else if (outcome.status === "user_dropped") {
        setUpiCollectState(null);
        toast.info("Payment cancelled");
        setPaymentFailure({
          failedMethod: methodLabel,
          preferredMethod,
          reason: outcome.reason || "Payment was cancelled. Retry or pick another option.",
          isUserCancelled: true,
        });
      } else {
        setUpiCollectState(null);
        toast.error(outcome.reason || "Payment failed");
        setPaymentFailure({
          failedMethod: methodLabel,
          preferredMethod,
          reason: outcome.reason || "Transaction failed at gateway. Please retry.",
          isUserCancelled: false,
        });
      }
    } catch (err: unknown) {
      if (collectSettledRef.current) return;
      setUpiCollectState(null);
      const msg = err instanceof Error ? err.message : "Payment could not be completed.";
      toast.error(msg);
      setPaymentFailure({
        failedMethod: methodLabel,
        preferredMethod,
        reason: msg,
        isUserCancelled: false,
      });
    } finally {
      isProcessingRef.current = false;
      setBusyMethod(null);
    }
  };

  const handleWalletPay = async () => {
    if (isProcessingRef.current || busyMethod) return;
    if (grandTotal <= 0) {
      await onPaymentSuccess("free_promo", `promo_free_${Date.now()}`);
      onClose();
      return;
    }
    if (walletBalance < grandTotal) {
      toast.error(`Insufficient wallet balance: ₹${walletBalance} available, ₹${grandTotal} required.`);
      return;
    }

    isProcessingRef.current = true;
    setBusyMethod("QuickPress Wallet");
    setPaymentFailure(null);
    try {
      toast.info("Deducting from QuickPress Wallet...");
      onRememberOnlineMethod?.({ type: "qp_wallet", label: "QuickPress Wallet" });
      await onPaymentSuccess("wallet", `wallet_${Date.now()}`);
      toast.success("Paid via QuickPress Wallet");
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Wallet payment failed.";
      toast.error(msg);
      setPaymentFailure({
        failedMethod: "QuickPress Wallet",
        preferredMethod: "wallet",
        reason: msg,
      });
    } finally {
      isProcessingRef.current = false;
      setBusyMethod(null);
    }
  };

  const handleCodPay = async () => {
    if (isProcessingRef.current || busyMethod) return;
    if (grandTotal <= 0) {
      await onPaymentSuccess("free_promo", `promo_free_${Date.now()}`);
      onClose();
      return;
    }
    if (grandTotal < 50) {
      toast.error("Cash on delivery is available for orders ₹50 and above.");
      return;
    }

    isProcessingRef.current = true;
    setBusyMethod("cod");
    setPaymentFailure(null);
    try {
      await onSelectCod();
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to place COD order.");
    } finally {
      isProcessingRef.current = false;
      setBusyMethod(null);
    }
  };

  const handleMainCtaClick = async () => {
    if (busyMethod) return;
    if (grandTotal <= 0) {
      setBusyMethod("free_promo");
      try {
        await onPaymentSuccess("free_promo", `promo_free_${Date.now()}`);
        onClose();
      } finally {
        setBusyMethod(null);
      }
      return;
    }

    if (isFullWalletCover) {
      await handleWalletPay();
      return;
    }

    const walletAlloc = useWallet ? appliedWalletAmount : undefined;

    if (selected.type === "cod") {
      await handleCodPay();
      return;
    }

    if (selected.type === "upi_app") {
      await executeOnlinePayment(
        selected.name,
        "upi",
        undefined,
        undefined,
        undefined,
        selected.packageName,
        undefined,
        walletAlloc,
        { type: "upi_app", packageName: selected.packageName, name: selected.name }
      );
      return;
    }

    if (selected.type === "saved_upi") {
      await executeOnlinePayment(
        selected.method.masked,
        "upi",
        selected.method.masked,
        undefined,
        undefined,
        undefined,
        undefined,
        walletAlloc,
        {
          type: "saved_upi",
          vpa: selected.method.masked,
          label: selected.method.masked,
          methodId: selected.method.id,
        }
      );
      return;
    }

    if (selected.type === "tokenized_card") {
      const cvv = (savedCardCvv[selected.token.tokenId] || "").trim();
      if (cvv.length < 3) {
        toast.info("Please enter your 3 or 4 digit CVV");
        return;
      }
      await executeOnlinePayment(
        selected.token.label || "Saved Card",
        "card",
        undefined,
        undefined,
        {
          cvv,
          name: selected.token.holderName || customerName || "Cardholder",
        },
        undefined,
        undefined,
        walletAlloc,
        {
          type: "saved_card",
          methodId: selected.token.tokenId,
          name: selected.token.label,
          masked: `${selected.token.network} •••• ${selected.token.last4}`,
        },
        selected.token.tokenId,
        false
      );
      return;
    }

    if (selected.type === "saved_card") {
      setCurrentView("card");
      toast.info("Please enter your card once to save it with RBI tokenization.");
      return;
    }

    if (selected.type === "wallet") {
      await executeOnlinePayment(
        selected.name,
        "wallet",
        undefined,
        undefined,
        undefined,
        undefined,
        selected.walletCode,
        walletAlloc,
        { type: "wallet", walletCode: selected.walletCode, name: selected.name }
      );
    }
  };

  const handleCardSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const rawNumber = cardNumber.replace(/\D/g, "");
    if (rawNumber.length < 13 || rawNumber.length > 19) {
      toast.error("Enter a valid card number (13 to 19 digits)");
      return;
    }
    if (!cardExpiry || !/^\d{2}\/\d{2}$/.test(cardExpiry)) {
      toast.error("Enter expiry in MM/YY format");
      return;
    }
    const [mmStr = "", yyStr = ""] = cardExpiry.split("/");
    const mm = parseInt(mmStr, 10);
    if (mm < 1 || mm > 12) {
      toast.error("Expiry month must be between 01 and 12");
      return;
    }
    const cleanCvv = cardCvv.replace(/\D/g, "");
    if (cleanCvv.length < 3 || cleanCvv.length > 4) {
      toast.error("Enter valid 3 or 4 digit CVV");
      return;
    }
    const cleanHolder = cardHolder.replace(/[^a-zA-Z. ]/g, "").trim() || cardHolder.trim();
    if (!cleanHolder) {
      toast.error("Enter name on card");
      return;
    }

    await executeOnlinePayment(
      "Credit / Debit Card",
      "card",
      undefined,
      undefined,
      {
        number: rawNumber,
        expiryMonth: mmStr,
        expiryYear: yyStr,
        cvv: cleanCvv,
        name: cleanHolder,
      },
      undefined,
      undefined,
      useWallet ? appliedWalletAmount : undefined,
      undefined,
      undefined,
      saveCard
    );
  };

  const handleUpiIdSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const vpa = customVpa.trim();
    if (!vpa || !vpa.includes("@") || vpa.length < 4) {
      toast.error("Enter a valid UPI ID (e.g. name@okhdfcbank)");
      return;
    }

    if (saveUpiForFuture) {
      try {
        await addPaymentMethod({
          kind: "upi",
          name: `UPI (${vpa})`,
          masked: vpa,
          isDefault: true,
        });
        void loadSavedMethods();
      } catch {
        // Non-blocking save failure
      }
    }

    await executeOnlinePayment(
      `UPI (${vpa})`,
      "upi",
      vpa,
      undefined,
      undefined,
      undefined,
      undefined,
      useWallet ? appliedWalletAmount : undefined,
      { type: "upi_id", vpa, label: vpa }
    );
  };

  const handleRemoveSavedToken = async (tokenId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await deleteSavedRazorpayToken(tokenId);
      setSavedTokens((prev) => prev.filter((t) => t.tokenId !== tokenId));
      if (selected.type === "tokenized_card" && selected.token.tokenId === tokenId) {
        setSelected({
          type: "upi_app",
          packageName: topUpiApps[0]?.packageName || "com.google.android.apps.nbu.paisa.user",
          name: topUpiApps[0]?.appName || "Google Pay",
        });
      }
      toast.success("Saved card removed");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to remove saved card");
    }
  };

  const handleRemoveSavedMethod = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await removePaymentMethod(id);
      setSavedMethods((prev) => prev.filter((m) => m.id !== id));
      if (
        (selected.type === "saved_upi" || selected.type === "saved_card") &&
        selected.method.id === id
      ) {
        setSelected({
          type: "upi_app",
          packageName: topUpiApps[0]?.packageName || "com.google.android.apps.nbu.paisa.user",
          name: topUpiApps[0]?.appName || "Google Pay",
        });
      }
      toast.success("Saved method removed");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to remove method");
    }
  };

  const handleNetBankingSubmit = async () => {
    if (!selectedBank) {
      toast.error("Select a bank to continue");
      return;
    }
    const bankCode = BANK_CODE_MAP[selectedBank] || "HDFC";
    await executeOnlinePayment(
      `Net Banking (${selectedBank})`,
      "netbanking",
      undefined,
      bankCode,
      undefined,
      undefined,
      undefined,
      useWallet ? appliedWalletAmount : undefined,
      { type: "netbanking", bankName: selectedBank, bankCode }
    );
  };

  const mainCtaLabel = (() => {
    if (grandTotal <= 0) return "Place Free Order";
    if (isFullWalletCover) return `Pay ₹${grandTotal} via QuickPress Wallet`;
    const payAmt = remainingPayable;
    if (selected.type === "cod") return `Place Order • Pay on Delivery (₹${grandTotal})`;
    if (selected.type === "upi_app") return `Pay ₹${payAmt} with ${selected.name}`;
    if (selected.type === "saved_upi") return `Pay ₹${payAmt} via ${selected.method.masked}`;
    if (selected.type === "tokenized_card") return `Pay ₹${payAmt} with ${selected.token.label}`;
    if (selected.type === "saved_card") return `Pay ₹${payAmt} with Card`;
    return `Pay ₹${payAmt} with ${selected.name}`;
  })();

  const isMainCtaDisabled =
    Boolean(busyMethod) ||
    (selected.type === "tokenized_card" &&
      !isFullWalletCover &&
      (savedCardCvv[selected.token.tokenId] || "").length < 3) ||
    (selected.type === "saved_card" &&
      !isFullWalletCover &&
      (savedCardCvv[selected.method.id] || "").length < 3);

  const formatCountdown = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const handleCancelUpiCollect = () => {
    collectSettledRef.current = true;
    try {
      window.NativeRazorpayCustom?.cancelActivePayment?.();
    } catch {
      // Ignore bridge cancellation errors
    }
    setUpiCollectState(null);
    setBusyMethod(null);
    isProcessingRef.current = false;
    toast.info("UPI request cancelled");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busyMethod && !upiCollectState) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] animate-in fade-in duration-200"
    >
      <div
        className={`w-full sm:max-w-[420px] max-h-[93dvh] bg-[#f8fafc] text-slate-900 rounded-t-[28px] sm:rounded-[28px] shadow-2xl flex flex-col overflow-hidden select-none ${
          busyMethod && !upiCollectState ? "pointer-events-none opacity-90" : ""
        }`}
      >
        {/* CLEAN STICKY HEADER */}
        <header className="sticky top-0 z-10 flex items-center justify-between px-4 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top,0px))] bg-white border-b border-zinc-200/80">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={Boolean(busyMethod) && !upiCollectState}
              onClick={() => {
                if (upiCollectState) {
                  handleCancelUpiCollect();
                  return;
                }
                if (busyMethod) return;
                if (currentView !== "main") {
                  setCurrentView("main");
                } else {
                  onClose();
                }
              }}
              className="size-9 rounded-xl bg-slate-50 border border-zinc-200/90 flex items-center justify-center text-slate-800 hover:bg-slate-100 active:scale-95 transition cursor-pointer disabled:opacity-40"
              aria-label="Back"
            >
              <ArrowLeft className="size-4.5 stroke-[2.2]" />
            </button>
            <div>
              <h2 className="text-[15px] font-bold text-slate-900 leading-tight">
                {upiCollectState
                  ? "Approve UPI Payment"
                  : currentView === "main"
                    ? "Payment"
                    : currentView === "card"
                      ? "Credit or Debit Card"
                      : currentView === "upi_id"
                        ? "UPI ID or QR"
                        : "Net Banking"}
              </h2>
              <p className="text-[12px] font-medium text-slate-500">
                {upiCollectState
                  ? "QuickPress Secure Collect"
                  : currentView === "main"
                    ? "QuickPress Order"
                    : currentView === "card"
                      ? "Visa, Mastercard, RuPay & Amex"
                      : currentView === "upi_id"
                        ? "Instant Verification"
                        : "50+ Indian Banks"}
              </p>
            </div>
          </div>

          <div className="text-right">
            <p className="text-[17px] font-extrabold text-slate-900 tabular-nums leading-tight">
              ₹{currentView === "main" || upiCollectState ? remainingPayable : grandTotal}
            </p>
            <p className="text-[11px] font-semibold text-[#0c831f] flex items-center justify-end gap-1">
              <Lock className="size-3 stroke-[2.4]" />
              <span>Secured</span>
            </p>
          </div>
        </header>

        {/* SCROLLABLE BODY */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {upiCollectState ? (
            <div className="rounded-[22px] bg-white border border-zinc-200/90 p-5 text-center space-y-5 shadow-xs">
              <div className="mx-auto relative size-24 flex items-center justify-center">
                <span className="absolute inset-0 rounded-full border-4 border-emerald-100" />
                <span className="absolute inset-0 rounded-full border-4 border-[#0c831f] border-t-transparent animate-spin" />
                <div className="size-16 rounded-full bg-emerald-50 border border-emerald-200/80 flex flex-col items-center justify-center">
                  <Smartphone className="size-5 text-[#0c831f]" />
                  <span className="text-[12px] font-black text-slate-900 tabular-nums mt-0.5">
                    {formatCountdown(upiCollectState.secondsLeft)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base font-extrabold text-slate-900">
                  Open your UPI app to approve ₹{remainingPayable}
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed">
                  We&apos;ve sent a collect request to your UPI ID
                </p>
                <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3.5 py-1.5 text-xs font-bold text-[#0c831f]">
                  <CheckCircle2 className="size-3.5" />
                  <span>{upiCollectState.vpa}</span>
                </div>
              </div>

              <div className="rounded-2xl bg-slate-50 border border-zinc-200/80 p-3.5 text-left space-y-2.5 text-xs text-slate-700">
                <div className="flex items-start gap-2.5">
                  <span className="size-5 rounded-full bg-white border border-zinc-200 text-[11px] font-bold text-slate-900 flex items-center justify-center shrink-0">
                    1
                  </span>
                  <p>Check your Google Pay, PhonePe, Paytm, or BHIM notification.</p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="size-5 rounded-full bg-white border border-zinc-200 text-[11px] font-bold text-slate-900 flex items-center justify-center shrink-0">
                    2
                  </span>
                  <p>Verify QuickPress Technologies Pvt Ltd and enter your UPI PIN.</p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="size-5 rounded-full bg-white border border-zinc-200 text-[11px] font-bold text-slate-900 flex items-center justify-center shrink-0">
                    3
                  </span>
                  <p>Stay on this screen — your payment confirms automatically.</p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCancelUpiCollect}
                className="w-full h-11 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs transition cursor-pointer"
              >
                Cancel Request
              </button>
            </div>
          ) : (
            <>
          {/* FAILURE / RETRY BANNER */}
          {paymentFailure && currentView === "main" && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/90 p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="size-4.5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold text-rose-950">
                      {paymentFailure.isUserCancelled ? "Payment Cancelled" : "Payment Failed"}
                    </p>
                    <p className="text-[11.5px] text-rose-800 mt-0.5 leading-snug">
                      {paymentFailure.reason}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPaymentFailure(null)}
                  className="text-rose-400 hover:text-rose-700 p-1 cursor-pointer"
                >
                  <X className="size-4" />
                </button>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentFailure(null);
                    void handleMainCtaClick();
                  }}
                  className="flex-1 h-9 rounded-xl bg-rose-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="size-3.5" />
                  <span>Retry</span>
                </button>
                {!hideWalletAndCod && grandTotal >= 50 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentFailure(null);
                      setUseWallet(false);
                      setSelected({ type: "cod" });
                    }}
                    className="flex-1 h-9 rounded-xl bg-white border border-rose-200 text-rose-900 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Banknote className="size-3.5 text-[#0c831f]" />
                    <span>Switch to COD</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ==================== VIEW: MAIN ==================== */}
          {currentView === "main" && (
            <>
              {/* QUICKPRESS WALLET CLEAN TOGGLE */}
              {!hideWalletAndCod && (
                <button
                  type="button"
                  disabled={!canUseWallet}
                  onClick={() => {
                    if (!canUseWallet) return;
                    const next = !useWallet;
                    setUseWallet(next);
                    if (next && selected.type === "cod") {
                      setSelected({
                        type: "upi_app",
                        packageName: topUpiApps[0]?.packageName || "com.google.android.apps.nbu.paisa.user",
                        name: topUpiApps[0]?.appName || "Google Pay",
                      });
                    }
                  }}
                  className={`w-full rounded-[18px] border p-3.5 flex items-center justify-between gap-3 text-left transition cursor-pointer disabled:opacity-60 disabled:cursor-default ${useWallet
                    ? "bg-[#f0fdf4] border-[#0c831f]"
                    : "bg-white border-zinc-200/90 hover:border-zinc-300"
                    }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="size-[42px] rounded-[13px] bg-emerald-50 border border-emerald-200/80 flex items-center justify-center shrink-0">
                      <Wallet className="size-5 text-[#0c831f]" />
                    </div>
                    <div>
                      <p className="text-[14px] font-semibold text-slate-900 leading-tight">
                        QuickPress Wallet
                      </p>
                      <p className="text-[12px] font-medium text-[#0c831f] mt-0.5">
                        Available ₹{walletBalance}
                        {useWallet && appliedWalletAmount > 0 ? ` · Using ₹${appliedWalletAmount}` : ""}
                      </p>
                    </div>
                  </div>

                  <div
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${useWallet ? "bg-[#0c831f] justify-end" : "bg-zinc-300 justify-start"
                      }`}
                  >
                    <span className="size-5 rounded-full bg-white shadow-xs" />
                  </div>
                </button>
              )}

              {/* UPI QUICK DOCK + ALL REAL LOGOS */}
              {!isFullWalletCover && (
                <div>
                  <div className="flex items-center justify-between px-1 pb-2">
                    <span className="text-[12.5px] font-semibold text-slate-500">
                      UPI Apps
                    </span>
                    {extraUpiApps.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAllUpiApps((v) => !v)}
                        className="text-[12px] font-semibold text-[#0c831f] cursor-pointer"
                      >
                        {showAllUpiApps ? "Less" : `All Apps (${displayedUpiApps.length})`}
                      </button>
                    )}
                  </div>

                  <div className="rounded-[18px] bg-white border border-zinc-200/90 p-3.5 space-y-3">
                    <div className="grid grid-cols-4 gap-2">
                      {topUpiApps.map((app) => {
                        const isSel =
                          selected.type === "upi_app" && selected.packageName === app.packageName;
                        return (
                          <button
                            key={app.packageName}
                            type="button"
                            onClick={() =>
                              setSelected({
                                type: "upi_app",
                                packageName: app.packageName,
                                name: app.appName,
                              })
                            }
                            className={`flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-[14px] border transition cursor-pointer ${isSel
                              ? "bg-[#f0fdf4] border-[#0c831f]"
                              : "bg-slate-50/80 border-transparent hover:bg-slate-100/80"
                              }`}
                          >
                            <UpiBrandIcon
                              packageName={app.packageName}
                              appId={app.appId}
                              nativeIcon={app.icon}
                              appName={app.appName}
                              className="size-[42px]"
                            />
                            <span className="text-[11.5px] font-semibold text-slate-800 truncate max-w-full">
                              {app.appName}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {showAllUpiApps && extraUpiApps.length > 0 && (
                      <div className="grid grid-cols-4 gap-2 pt-1">
                        {extraUpiApps.map((app) => {
                          const isSel =
                            selected.type === "upi_app" && selected.packageName === app.packageName;
                          return (
                            <button
                              key={app.packageName}
                              type="button"
                              onClick={() =>
                                setSelected({
                                  type: "upi_app",
                                  packageName: app.packageName,
                                  name: app.appName,
                                })
                              }
                              className={`flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-[14px] border transition cursor-pointer ${isSel
                                ? "bg-[#f0fdf4] border-[#0c831f]"
                                : "bg-slate-50/80 border-transparent hover:bg-slate-100/80"
                                }`}
                            >
                              <UpiBrandIcon
                                packageName={app.packageName}
                                appId={app.appId}
                                nativeIcon={app.icon}
                                appName={app.appName}
                                className="size-[42px]"
                              />
                              <span className="text-[11.5px] font-semibold text-slate-800 truncate max-w-full">
                                {app.appName}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="h-px bg-zinc-100 -mx-3.5" />

                    <button
                      type="button"
                      onClick={() => setCurrentView("upi_id")}
                      className="w-full flex items-center justify-between pt-0.5 text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-3">
                        <div className="size-9 rounded-[11px] bg-slate-50 border border-zinc-200/80 flex items-center justify-center text-[#0c831f] font-bold text-sm">
                          @
                        </div>
                        <span className="text-[13.5px] font-semibold text-slate-900">
                          Add UPI ID or Scan QR
                        </span>
                      </div>
                      <ChevronRight className="size-4 text-slate-400 group-hover:text-slate-600" />
                    </button>
                  </div>
                </div>
              )}

              {/* SAVED TOKENIZED CARDS & UPI */}
              {!isFullWalletCover && (savedTokens.length > 0 || savedMethods.length > 0) && (
                <div>
                  <div className="px-1 pb-2">
                    <span className="text-[12.5px] font-semibold text-slate-500">
                      Saved Cards &amp; UPI
                    </span>
                  </div>
                  <div className="rounded-[18px] bg-white border border-zinc-200/90 overflow-hidden divide-y divide-zinc-100">
                    {savedTokens.map((tok) => {
                      const isSel =
                        selected.type === "tokenized_card" && selected.token.tokenId === tok.tokenId;
                      return (
                        <div key={tok.tokenId} className={isSel ? "bg-[#f0fdf4]/70" : ""}>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelected({ type: "tokenized_card", token: tok })}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                setSelected({ type: "tokenized_card", token: tok });
                              }
                            }}
                            className="p-3.5 px-4 flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="size-10 rounded-[13px] bg-slate-50 border border-zinc-200/80 flex items-center justify-center shrink-0">
                                {renderSavedCardNetwork(tok.network)}
                              </div>
                              <div className="min-w-0">
                                <p className="text-[14px] font-semibold text-slate-900 truncate">
                                  {tok.label}
                                </p>
                                <p className="text-[12px] font-medium text-slate-500 truncate">
                                  Tokenized {tok.cardType} · Exp {tok.expiryMonth}/{tok.expiryYear}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => void handleRemoveSavedToken(tok.tokenId, e)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                                aria-label="Remove tokenized card"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                              <span
                                className={`size-5 rounded-full transition-all ${isSel
                                  ? "border-[6px] border-[#0c831f] bg-white"
                                  : "border border-zinc-300 bg-white"
                                  }`}
                              />
                            </div>
                          </div>

                          {isSel && (
                            <div className="px-4 pb-3.5 pl-[68px] flex items-center gap-2.5">
                              <input
                                type="password"
                                inputMode="numeric"
                                maxLength={4}
                                placeholder="CVV"
                                value={savedCardCvv[tok.tokenId] || ""}
                                onChange={(e) =>
                                  setSavedCardCvv((prev) => ({
                                    ...prev,
                                    [tok.tokenId]: e.target.value.replace(/\D/g, ""),
                                  }))
                                }
                                className="w-20 h-9 rounded-xl border border-zinc-300 bg-white text-center font-mono text-sm font-bold tracking-widest focus:border-[#0c831f] focus:outline-none"
                              />
                              <span className="text-xs font-medium text-slate-500">
                                Enter CVV for 1-tap pay
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {savedMethods.map((method) => {
                      const isUpi = method.kind === "upi";
                      const isSel =
                        (isUpi && selected.type === "saved_upi" && selected.method.id === method.id) ||
                        (!isUpi && selected.type === "saved_card" && selected.method.id === method.id);

                      return (
                        <div
                          key={method.id}
                          className={isSel ? "bg-[#f0fdf4]/70" : ""}
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              setSelected(
                                isUpi
                                  ? { type: "saved_upi", method }
                                  : { type: "saved_card", method }
                              )
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                setSelected(
                                  isUpi
                                    ? { type: "saved_upi", method }
                                    : { type: "saved_card", method }
                                );
                              }
                            }}
                            className="p-3.5 px-4 flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {isUpi ? (
                                renderSavedUpiIcon(method.masked)
                              ) : (
                                <div className="size-10 rounded-[13px] bg-slate-50 border border-zinc-200/80 flex items-center justify-center shrink-0">
                                  {renderSavedCardNetwork(method.masked)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-[14px] font-semibold text-slate-900 truncate">
                                  {isUpi ? method.masked : method.name}
                                </p>
                                <p className="text-[12px] font-medium text-slate-500 truncate">
                                  {isUpi ? "Saved UPI" : method.masked}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => void handleRemoveSavedMethod(method.id, e)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                                aria-label="Remove saved method"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                              <span
                                className={`size-5 rounded-full transition-all ${isSel
                                  ? "border-[6px] border-[#0c831f] bg-white"
                                  : "border border-zinc-300 bg-white"
                                  }`}
                              />
                            </div>
                          </div>

                          {!isUpi && isSel && (
                            <div className="px-4 pb-3.5 pl-[68px] flex items-center gap-2.5">
                              <input
                                type="password"
                                inputMode="numeric"
                                maxLength={4}
                                placeholder="CVV"
                                value={savedCardCvv[method.id] || ""}
                                onChange={(e) =>
                                  setSavedCardCvv((prev) => ({
                                    ...prev,
                                    [method.id]: e.target.value.replace(/\D/g, ""),
                                  }))
                                }
                                className="w-20 h-9 rounded-xl border border-zinc-300 bg-white text-center font-mono text-sm font-bold tracking-widest focus:border-[#0c831f] focus:outline-none"
                              />
                              <span className="text-xs font-medium text-slate-500">
                                Enter 3-digit CVV
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* MORE PAYMENT OPTIONS */}
              {!isFullWalletCover && (
                <div>
                  <div className="px-1 pb-2">
                    <span className="text-[12.5px] font-semibold text-slate-500">
                      More Options
                    </span>
                  </div>

                  <div className="rounded-[18px] bg-white border border-zinc-200/90 overflow-hidden divide-y divide-zinc-100">
                    {/* Credit / Debit Cards */}
                    <button
                      type="button"
                      onClick={() => setCurrentView("card")}
                      className="w-full p-3.5 px-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <div className="size-10 rounded-[13px] bg-slate-50 border border-zinc-200/80 flex items-center justify-center shrink-0">
                          <CreditCard className="size-5 text-slate-700" />
                        </div>
                        <div>
                          <p className="text-[14px] font-semibold text-slate-900 leading-tight">
                            Credit or Debit Card
                          </p>
                          <div className="flex items-center gap-1 mt-1">
                            <VisaNetworkBadge />
                            <MastercardNetworkBadge />
                            <RuPayNetworkBadge />
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="size-4 text-slate-400" />
                    </button>

                    {/* Pluxee */}
                    <button
                      type="button"
                      onClick={() => setCurrentView("card")}
                      className="w-full p-3.5 px-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <PluxeeLogo className="size-10" />
                        <div>
                          <p className="text-[14px] font-semibold text-slate-900 leading-tight">
                            Pluxee Meal Card
                          </p>
                          <p className="text-[12px] text-slate-500 mt-0.5">Sodexo benefit card</p>
                        </div>
                      </div>
                      <ChevronRight className="size-4 text-slate-400" />
                    </button>

                    {/* Net Banking */}
                    <button
                      type="button"
                      onClick={() => setCurrentView("netbanking")}
                      className="w-full p-3.5 px-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <div className="size-10 rounded-[13px] bg-blue-50 border border-blue-200/70 flex items-center justify-center shrink-0">
                          <Building2 className="size-5 text-[#004c8f]" />
                        </div>
                        <div>
                          <p className="text-[14px] font-semibold text-slate-900 leading-tight">
                            Net Banking
                          </p>
                          <p className="text-[12px] text-slate-500 mt-0.5">
                            HDFC, ICICI, SBI, Axis &amp; 50+ banks
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="size-4 text-slate-400" />
                    </button>

                    {/* Amazon Pay Balance */}
                    <button
                      type="button"
                      onClick={() =>
                        setSelected({ type: "wallet", walletCode: "amazonpay", name: "Amazon Pay" })
                      }
                      className={`w-full p-3.5 px-4 flex items-center justify-between gap-3 transition text-left cursor-pointer ${selected.type === "wallet" && selected.walletCode === "amazonpay"
                        ? "bg-[#f0fdf4]"
                        : "hover:bg-slate-50"
                        }`}
                    >
                      <div className="flex items-center gap-3">
                        <AmazonPayLogo className="size-10" />
                        <div>
                          <p className="text-[14px] font-semibold text-slate-900 leading-tight">
                            Amazon Pay Balance
                          </p>
                          <p className="text-[12px] text-slate-500 mt-0.5">Wallet payment</p>
                        </div>
                      </div>
                      <span
                        className={`size-5 rounded-full transition-all ${selected.type === "wallet" && selected.walletCode === "amazonpay"
                          ? "border-[6px] border-[#0c831f] bg-white"
                          : "border border-zinc-300 bg-white"
                          }`}
                      />
                    </button>

                    {/* MobiKwik */}
                    <button
                      type="button"
                      onClick={() =>
                        setSelected({ type: "wallet", walletCode: "mobikwik", name: "MobiKwik" })
                      }
                      className={`w-full p-3.5 px-4 flex items-center justify-between gap-3 transition text-left cursor-pointer ${selected.type === "wallet" && selected.walletCode === "mobikwik"
                        ? "bg-[#f0fdf4]"
                        : "hover:bg-slate-50"
                        }`}
                    >
                      <div className="flex items-center gap-3">
                        <MobikwikLogo className="size-10" />
                        <div>
                          <p className="text-[14px] font-semibold text-slate-900 leading-tight">
                            MobiKwik
                          </p>
                          <p className="text-[12px] text-slate-500 mt-0.5">Wallet &amp; ZIP</p>
                        </div>
                      </div>
                      <span
                        className={`size-5 rounded-full transition-all ${selected.type === "wallet" && selected.walletCode === "mobikwik"
                          ? "border-[6px] border-[#0c831f] bg-white"
                          : "border border-zinc-300 bg-white"
                          }`}
                      />
                    </button>

                    {/* Pay on Delivery */}
                    {!hideWalletAndCod && (
                      <button
                        type="button"
                        onClick={() => {
                          setUseWallet(false);
                          setSelected({ type: "cod" });
                        }}
                        className={`w-full p-3.5 px-4 flex items-center justify-between gap-3 transition text-left cursor-pointer ${selected.type === "cod" ? "bg-[#f0fdf4]" : "hover:bg-slate-50"
                          }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="size-10 rounded-[13px] bg-emerald-50 border border-emerald-200/80 flex items-center justify-center shrink-0">
                            <Banknote className="size-5 text-[#0c831f]" />
                          </div>
                          <div>
                            <p className="text-[14px] font-semibold text-slate-900 leading-tight">
                              Pay on Delivery
                            </p>
                            <p className="text-[12px] text-slate-500 mt-0.5">
                              {grandTotal < 50
                                ? "Available for orders ₹50 & above"
                                : "Cash or UPI QR at doorstep"}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`size-5 rounded-full transition-all ${selected.type === "cod"
                            ? "border-[6px] border-[#0c831f] bg-white"
                            : "border border-zinc-300 bg-white"
                            }`}
                        />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* ==================== VIEW: UPI ID / QR ==================== */}
          {!upiCollectState && currentView === "upi_id" && (
            <div className="space-y-4">
              {!customOrderRunner && (
                <div className="flex p-1 bg-slate-200/80 rounded-[14px] gap-1">
                  <button
                    type="button"
                    onClick={() => setUpiTab("id")}
                    className={`flex-1 py-2.5 rounded-[10px] text-xs font-bold transition cursor-pointer ${upiTab === "id"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                      }`}
                  >
                    Enter UPI ID
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpiTab("qr")}
                    className={`flex-1 py-2.5 rounded-[10px] text-xs font-bold transition cursor-pointer ${upiTab === "qr"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                      }`}
                  >
                    Scan QR Code
                  </button>
                </div>
              )}

              {upiTab === "id" ? (
                <form
                  id="qp-upi-form"
                  onSubmit={handleUpiIdSubmit}
                  className="rounded-[18px] bg-white border border-zinc-200/90 p-4 space-y-4"
                >
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-500">
                      Your UPI ID (VPA)
                    </label>
                    <input
                      type="text"
                      value={customVpa}
                      onChange={(e) => setCustomVpa(e.target.value.toLowerCase().trim())}
                      placeholder="yourname@okhdfcbank"
                      className="w-full h-11 px-3.5 bg-white border border-zinc-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#0c831f] focus:ring-2 focus:ring-[#0c831f]/15 outline-none"
                    />
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-500">Quick Handles</p>
                    <div className="flex flex-wrap gap-1.5">
                      {["@okaxis", "@okhdfcbank", "@ybl", "@paytm", "@okicici", "@oksbi"].map(
                        (suffix) => (
                          <button
                            key={suffix}
                            type="button"
                            onClick={() => {
                              const base = customVpa.split("@")[0] || "";
                              setCustomVpa(base ? `${base}${suffix}` : suffix);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-emerald-50 hover:text-[#0c831f] hover:border-emerald-300 border border-zinc-200 text-xs font-semibold text-slate-700 transition cursor-pointer"
                          >
                            {suffix}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveUpiForFuture}
                      onChange={(e) => setSaveUpiForFuture(e.target.checked)}
                      className="size-4 rounded accent-[#0c831f] cursor-pointer"
                    />
                    <span className="text-xs font-medium text-slate-700">
                      Save UPI ID securely for faster checkout
                    </span>
                  </label>
                </form>
              ) : (
                <div className="rounded-[20px] bg-white border border-zinc-200/90 p-5 text-center space-y-3">
                  <div className="inline-flex items-center justify-center p-3 rounded-2xl bg-slate-50 border border-zinc-200">
                    {isGeneratingQr ? (
                      <div className="size-52 flex items-center justify-center">
                        <Loader2 className="size-7 animate-spin text-[#0c831f]" />
                      </div>
                    ) : qrDataUrl && liveQrPaymentId ? (
                      <img
                        src={qrDataUrl}
                        alt="QuickPress Verified Razorpay UPI QR"
                        className="size-52 rounded-lg"
                      />
                    ) : (
                      <div className="size-52 flex flex-col items-center justify-center px-3 text-center gap-2">
                        <AlertCircle className="size-7 text-rose-500" />
                        <p className="text-xs font-medium text-rose-700 leading-snug">
                          {liveQrError || "Verified QR unavailable right now."}
                        </p>
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      Scan &amp; Pay ₹{remainingPayable}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {liveQrPaymentId
                        ? "Scan with Google Pay, PhonePe, Paytm or BHIM · Auto-verifying live"
                        : "Retry QR generation or choose a UPI app above"}
                    </p>
                  </div>
                  {liveQrLinkUrl ? (
                    <a
                      href={liveQrLinkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-[#0c831f]"
                    >
                      Open UPI Payment Page
                    </a>
                  ) : null}
                  <div className="flex items-center justify-center gap-3 pt-1">
                    <GooglePayLogo className="size-8" />
                    <PhonePeLogo className="size-8" />
                    <BhimUpiLogo className="size-8" />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== VIEW: CARD ==================== */}
          {!upiCollectState && currentView === "card" && (
            <form
              id="qp-card-form"
              onSubmit={handleCardSubmit}
              className="rounded-[18px] bg-white border border-zinc-200/90 p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between pb-1">
                <span className="text-xs font-semibold text-slate-500">Supported Networks</span>
                <div className="flex items-center gap-1.5">
                  <VisaNetworkBadge />
                  <MastercardNetworkBadge />
                  <RuPayNetworkBadge />
                  <AmexNetworkBadge />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-500">Card Number</label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={19}
                    value={cardNumber}
                    onChange={(e) => handleCardNumberChange(e.target.value)}
                    placeholder="1234 5678 9012 3456"
                    className="w-full h-11 px-3.5 pr-16 bg-white border border-zinc-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#0c831f] focus:ring-2 focus:ring-[#0c831f]/15 outline-none font-mono"
                  />
                  <span className="absolute right-3 top-3 text-[11px] font-bold text-slate-500">
                    {cardBrandMeta.label}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-500">Valid Thru</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={5}
                    value={cardExpiry}
                    onChange={(e) => handleExpiryChange(e.target.value)}
                    placeholder="MM/YY"
                    className="w-full h-11 px-3.5 bg-white border border-zinc-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#0c831f] focus:ring-2 focus:ring-[#0c831f]/15 outline-none font-mono text-center"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-500">CVV</label>
                  <div className="relative">
                    <input
                      type={showCvv ? "text" : "password"}
                      inputMode="numeric"
                      maxLength={4}
                      value={cardCvv}
                      onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, "").slice(0, 4))}
                      placeholder="•••"
                      className="w-full h-11 px-3.5 pr-9 bg-white border border-zinc-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#0c831f] focus:ring-2 focus:ring-[#0c831f]/15 outline-none font-mono text-center tracking-widest"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCvv((v) => !v)}
                      className="absolute right-2.5 top-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showCvv ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-500">Name on Card</label>
                <input
                  type="text"
                  value={cardHolder}
                  onChange={(e) => setCardHolder(e.target.value)}
                  placeholder="CARDHOLDER NAME"
                  className="w-full h-11 px-3.5 bg-white border border-zinc-300 rounded-xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#0c831f] focus:ring-2 focus:ring-[#0c831f]/15 outline-none uppercase"
                />
              </div>

              <label className="flex items-start gap-2.5 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveCard}
                  onChange={(e) => setSaveCard(e.target.checked)}
                  className="size-4 rounded accent-[#0c831f] mt-0.5 cursor-pointer"
                />
                <span className="text-xs text-slate-600 leading-snug">
                  Save card securely per RBI tokenization guidelines
                </span>
              </label>
            </form>
          )}

          {/* ==================== VIEW: NET BANKING ==================== */}
          {!upiCollectState && currentView === "netbanking" && (
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-2 px-0.5">Popular Banks</p>
                <div className="grid grid-cols-3 gap-2.5">
                  {POPULAR_BANKS.map((b) => {
                    const isSel = selectedBank === b.name;
                    return (
                      <button
                        key={b.code}
                        type="button"
                        onClick={() => setSelectedBank(b.name)}
                        className={`p-3 rounded-[16px] border flex flex-col items-center gap-2 transition cursor-pointer ${isSel
                          ? "bg-[#f0fdf4] border-[#0c831f]"
                          : "bg-white border-zinc-200/90 hover:border-zinc-300"
                          }`}
                      >
                        <BankLogo code={b.code} className="size-9" />
                        <span className="text-xs font-semibold text-slate-900">{b.short}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-500 px-0.5">All Banks</p>
                <div className="relative">
                  <Search className="absolute left-3.5 top-3 size-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchBankQuery}
                    onChange={(e) => setSearchBankQuery(e.target.value)}
                    placeholder="Search bank name..."
                    className="w-full h-10 pl-10 pr-3.5 bg-white border border-zinc-200 rounded-xl text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#0c831f] outline-none"
                  />
                </div>
                <div className="max-h-44 overflow-y-auto rounded-[16px] bg-white border border-zinc-200/90 divide-y divide-zinc-100">
                  {ALL_OTHER_BANKS.filter((b) =>
                    b.toLowerCase().includes(searchBankQuery.toLowerCase())
                  ).map((b) => {
                    const isSel = selectedBank === b;
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setSelectedBank(b)}
                        className={`w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center justify-between transition cursor-pointer ${isSel ? "bg-[#f0fdf4] text-[#0c831f]" : "text-slate-800 hover:bg-slate-50"
                          }`}
                      >
                        <span>{b}</span>
                        <span
                          className={`size-4 rounded-full ${isSel
                            ? "border-[5px] border-[#0c831f] bg-white"
                            : "border border-zinc-300 bg-white"
                            }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
            </>
          )}
        </div>

        {/* UNIFIED STICKY BOTTOM CTA BAR */}
        <footer className="sticky bottom-0 z-10 bg-white border-t border-zinc-200/80 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))] space-y-2">
          {upiCollectState ? (
            <button
              type="button"
              onClick={handleCancelUpiCollect}
              className="w-full h-[50px] rounded-[15px] bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[14px] flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <span>Cancel &amp; Change Payment Method</span>
            </button>
          ) : null}
          {!upiCollectState && currentView === "main" && (
            <button
              type="button"
              disabled={isMainCtaDisabled}
              onClick={() => void handleMainCtaClick()}
              className="w-full h-[50px] rounded-[15px] bg-[#0c831f] hover:bg-[#097019] active:scale-[0.99] text-white font-bold text-[15px] flex items-center justify-center gap-2 transition cursor-pointer disabled:bg-zinc-200 disabled:text-slate-500 disabled:cursor-not-allowed"
            >
              {busyMethod ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <>
                  <span>{mainCtaLabel}</span>
                  <ArrowRight className="size-4.5 stroke-[2.3]" />
                </>
              )}
            </button>
          )}

          {!upiCollectState && currentView === "card" && (
            <button
              type="button"
              disabled={Boolean(busyMethod)}
              onClick={() => void handleCardSubmit()}
              className="w-full h-[50px] rounded-[15px] bg-[#0c831f] hover:bg-[#097019] active:scale-[0.99] text-white font-bold text-[15px] flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50"
            >
              {busyMethod ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <>
                  <Lock className="size-4 stroke-[2.3]" />
                  <span>Pay ₹{remainingPayable} Securely</span>
                </>
              )}
            </button>
          )}

          {!upiCollectState && currentView === "upi_id" && (
            upiTab === "id" ? (
              <button
                type="button"
                disabled={Boolean(busyMethod) || !customVpa.trim()}
                onClick={() => void handleUpiIdSubmit()}
                className="w-full h-[50px] rounded-[15px] bg-[#0c831f] hover:bg-[#097019] active:scale-[0.99] text-white font-bold text-[15px] flex items-center justify-center gap-2 transition cursor-pointer disabled:bg-zinc-200 disabled:text-slate-500 disabled:cursor-not-allowed"
              >
                {busyMethod ? (
                  <Loader2 className="size-5 animate-spin" />
                ) : (
                  <span>Verify &amp; Pay ₹{remainingPayable}</span>
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={Boolean(busyMethod) || isGeneratingQr}
                onClick={() =>
                  liveQrPaymentId
                    ? void pollCheckoutRazorpayStatus(liveQrPaymentId)
                      .then(async (res) => {
                        if (res.verified) {
                          toast.success("UPI QR Payment Verified!");
                          await onPaymentSuccess("upi", res.paymentId);
                          onClose();
                        } else {
                          toast.info("Waiting for payment confirmation... Scan the QR from your UPI app.");
                        }
                      })
                      .catch(() => toast.info("Waiting for payment confirmation..."))
                    : setQrRetryCount((c) => c + 1)
                }
                className="w-full h-[50px] rounded-[15px] bg-[#0c831f] hover:bg-[#097019] active:scale-[0.99] text-white font-bold text-[15px] flex items-center justify-center gap-2 transition cursor-pointer disabled:bg-zinc-200 disabled:text-slate-500 disabled:cursor-not-allowed"
              >
                {busyMethod || isGeneratingQr ? (
                  <Loader2 className="size-5 animate-spin" />
                ) : (
                  <>
                    <QrCode className="size-4.5" />
                    <span>
                      {liveQrPaymentId ? "Check Payment Status" : "Retry Verified QR"}
                    </span>
                  </>
                )}
              </button>
            )
          )}

          {!upiCollectState && currentView === "netbanking" && (
            <button
              type="button"
              disabled={Boolean(busyMethod) || !selectedBank}
              onClick={() => void handleNetBankingSubmit()}
              className="w-full h-[50px] rounded-[15px] bg-[#0c831f] hover:bg-[#097019] active:scale-[0.99] text-white font-bold text-[15px] flex items-center justify-center gap-2 transition cursor-pointer disabled:bg-zinc-200 disabled:text-slate-500"
            >
              {busyMethod ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <span>Pay ₹{remainingPayable} via {selectedBank}</span>
              )}
            </button>
          )}

          <p className="text-[11px] font-medium text-slate-500 flex items-center justify-center gap-1.5">
            <ShieldCheck className="size-3.5 text-[#0c831f]" />
            <span>Razorpay Verified · 256-bit Encryption</span>
          </p>
        </footer>
      </div>
    </div>
  );
}
