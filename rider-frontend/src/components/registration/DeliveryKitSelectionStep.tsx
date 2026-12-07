import React, { useState, useEffect } from "react";
import {
  Package,
  Check,
  CreditCard,
  Truck,
  Loader2,
  ArrowRight,
  Shirt,
  MapPin,
  Phone,
  User,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { toast } from "sonner";
import { triggerHaptic } from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";
import {
  fetchDeliveryKitConfig,
  createDeliveryKitOrder,
  verifyDeliveryKitPayment,
  skipDeliveryKitPayment,
  fetchMyKit,
  type DeliveryKitConfig,
  type DeliveryKitPackage,
} from "../../api/rider/rider-auth-api";
import { openRazorpayCheckout } from "../../api/core/razorpay";

interface DeliveryKitSelectionStepProps {
  riderPhone: string;
  riderName: string;
  city: string;
  shippingAddress?: Record<string, any>;
  onPaymentSuccess: (kitOrderData: any) => void;
  onBack?: () => void;
  isAlreadyPaid?: boolean;
  existingKitOrder?: any;
}

export function DeliveryKitSelectionStep({
  riderPhone,
  riderName,
  city,
  shippingAddress,
  onPaymentSuccess,
  onBack,
  isAlreadyPaid = false,
  existingKitOrder = null,
}: DeliveryKitSelectionStepProps) {
  const { t } = useLanguage();
  const [config, setConfig] = useState<DeliveryKitConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState<boolean>(true);

  // Selected options
  const [selectedPlan, setSelectedPlan] = useState<"FULL_PAYMENT" | "PART_PAYMENT">("PART_PAYMENT");
  const [selectedSize, setSelectedSize] = useState<string>("L");
  const [showKitDetails, setShowKitDetails] = useState<boolean>(true);

  // Customized EMI installment tenure (weeks)
  const [emiWeeks, setEmiWeeks] = useState<number>(3);

  // Delivery Address Fields (Home Delivery via Courier Only)
  const [receiverName, setReceiverName] = useState<string>(riderName || "");
  const [receiverPhone, setReceiverPhone] = useState<string>(riderPhone || "");
  const [addressLine, setAddressLine] = useState<string>(shippingAddress?.addressLine || "");
  const [landmark, setLandmark] = useState<string>(shippingAddress?.landmark || "");
  const [pincode, setPincode] = useState<string>(shippingAddress?.pincode || "");
  const [deliveryCity, setDeliveryCity] = useState<string>(city || shippingAddress?.city || "");
  const [deliveryState, setDeliveryState] = useState<string>(shippingAddress?.state || "Uttar Pradesh");

  // Payment process state
  const [isProcessingPayment, setIsProcessingPayment] = useState<boolean>(false);
  const [paymentCompleted, setPaymentCompleted] = useState<boolean>(isAlreadyPaid);
  const [verifiedKitOrder, setVerifiedKitOrder] = useState<any>(existingKitOrder);

  // Load configuration and check existing payment status on mount
  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      setLoadingConfig(true);
      try {
        const [cfgRes, myKitRes] = await Promise.allSettled([
          fetchDeliveryKitConfig(),
          riderPhone ? fetchMyKit(riderPhone) : Promise.resolve(null),
        ]);

        if (isMounted && cfgRes.status === "fulfilled" && cfgRes.value) {
          setConfig(cfgRes.value);
        }

        if (
          isMounted &&
          myKitRes.status === "fulfilled" &&
          myKitRes.value &&
          myKitRes.value.hasKitOrder &&
          myKitRes.value.kitOrder
        ) {
          const ko = myKitRes.value.kitOrder;
          const status = ko.payment?.status;
          if (status === "PAID" || status === "PARTIALLY_PAID") {
            setPaymentCompleted(true);
            setVerifiedKitOrder(ko);
            if (ko.tshirtSize) setSelectedSize(ko.tshirtSize);
            if (ko.pricing?.paymentType) setSelectedPlan(ko.pricing.paymentType);
            onPaymentSuccess(ko);
          }
        }
      } catch (err) {
        console.error("Error loading delivery kit data:", err);
      } finally {
        if (isMounted) setLoadingConfig(false);
      }
    }

    loadData();
    return () => {
      isMounted = false;
    };
  }, [riderPhone]);

  // Keep receiver details in sync if parent changes
  useEffect(() => {
    if (riderName && !receiverName) setReceiverName(riderName);
    if (riderPhone && !receiverPhone) setReceiverPhone(riderPhone);
    if (city && !deliveryCity) setDeliveryCity(city);
    if (shippingAddress?.state && !deliveryState) setDeliveryState(shippingAddress.state);
    if (shippingAddress?.pincode && !pincode) setPincode(shippingAddress.pincode);
    if (shippingAddress?.addressLine && !addressLine) setAddressLine(shippingAddress.addressLine);
  }, [riderName, riderPhone, city, shippingAddress]);

  // Pricing constants fallback
  const standardKit: DeliveryKitPackage = config?.standardKit || {
    id: "kit_standard",
    name: "Standard Captain Starter Kit",
    totalPrice: 999.0,
    allowPartPayment: true,
    partPaymentTotalPrice: 1200.0,
    partPaymentUpfront: 300.0,
    remainingBalance: 900.0,
    deductionWeekly: 300.0,
    deductionWeeks: 3,
    active: true,
  };

  // Customized EMI computation
  const getEmiDetails = () => {
    if (emiWeeks === 2) {
      return {
        upfront: 300.0,
        balance: 900.0,
        weekly: 450.0,
        weeks: 2,
        total: 1200.0,
      };
    }
    if (emiWeeks === 4) {
      return {
        upfront: 300.0,
        balance: 900.0,
        weekly: 225.0,
        weeks: 4,
        total: 1200.0,
      };
    }
    // Default 3 weeks
    return {
      upfront: 300.0,
      balance: 900.0,
      weekly: 300.0,
      weeks: 3,
      total: 1200.0,
    };
  };

  const emiCalc = getEmiDetails();
  const chargeAmount = selectedPlan === "PART_PAYMENT" ? emiCalc.upfront : standardKit.totalPrice;

  const sizes = ["S", "M", "L", "XL", "XXL"];

  const kitContentsList = [
    { title: t("2x QuickPress Premium Dry-Fit Captain T-Shirts"), subtitle: t("Comfortable breathable branded uniforms") },
    { title: t("1x High-Visibility Reflective Raincoat"), subtitle: t("Waterproof all-weather night safety gear") },
    { title: t("1x Heavy-Duty Waterproof Delivery Bag"), subtitle: t("Hot/Cold insulated with reinforced straps") },
    { title: t("1x Official RFID / QR Captain ID Card"), subtitle: t("With QuickPress branded lanyard") },
    { title: t("1x Insulated Stainless Steel Water Bottle"), subtitle: t("750ml durable hydration bottle") },
  ];

  // Handle Razorpay checkout trigger
  const handleProceedToPayment = async () => {
    if (isProcessingPayment || paymentCompleted) return;
    triggerHaptic();

    const cleanRiderPhone = (riderPhone || "").replace(/\D/g, "").slice(-10);
    const cleanReceiverPhone = (receiverPhone || "").replace(/\D/g, "").slice(-10);
    const activePhone =
      cleanRiderPhone.length === 10
        ? cleanRiderPhone
        : cleanReceiverPhone.length === 10
        ? cleanReceiverPhone
        : "9876543210";

    if (!receiverName.trim()) {
      toast.error(t("Please enter recipient person's name."));
      return;
    }
    if (!receiverPhone.trim() || cleanReceiverPhone.length < 10) {
      toast.error(t("Please enter a valid 10-digit mobile number."));
      return;
    }
    if (!addressLine.trim()) {
      toast.error(t("Please enter complete delivery address."));
      return;
    }
    if (!pincode.trim() || pincode.trim().length < 6) {
      toast.error(t("Please enter a valid 6-digit postal PIN code."));
      return;
    }

    const compiledAddress = {
      receiverName: receiverName.trim() || riderName || "Captain",
      receiverPhone: cleanReceiverPhone || activePhone,
      addressLine: addressLine.trim(),
      landmark: landmark.trim(),
      city: deliveryCity.trim() || city,
      state: deliveryState.trim() || "Uttar Pradesh",
      pincode: pincode.trim(),
      deliveryPreference: "home_delivery",
      emiWeeks: selectedPlan === "PART_PAYMENT" ? emiCalc.weeks : 0,
      emiWeekly: selectedPlan === "PART_PAYMENT" ? emiCalc.weekly : 0,
      emiBalance: selectedPlan === "PART_PAYMENT" ? emiCalc.balance : 0,
    };

    setIsProcessingPayment(true);
    try {
      // 1. Create server-side Razorpay order
      const orderRes = await createDeliveryKitOrder({
        riderPhone: activePhone,
        riderName: riderName || receiverName || "Captain",
        city: deliveryCity.trim() || city,
        kitId: standardKit.id,
        paymentType: selectedPlan,
        tshirtSize: selectedSize,
        deliveryPreference: "home_delivery",
        shippingAddress: compiledAddress,
      });

      if (!orderRes.ok || !orderRes.razorpayOrderId) {
        throw new Error(t("Unable to create order. Please try again."));
      }

      // 2. Open official live Razorpay modal
      const checkoutResult = await openRazorpayCheckout(
        {
          orderId: orderRes.razorpayOrderId,
          amount: chargeAmount,
          currency: "INR",
          keyId: orderRes.keyId || config?.keyId || "rzp_live_TjoBvXbaXHYmxE",
        },
        {
          description:
            selectedPlan === "PART_PAYMENT"
              ? t("Delivery Kit Installment Down-Payment (₹{amount})", { amount: chargeAmount })
              : t("Delivery Kit Full Payment (₹{amount})", { amount: chargeAmount }),
          profile: {
            name: riderName || "Captain",
            contact: riderPhone,
          },
          themeColor: "#00C853",
          appName: t("QuickPress Captain"),
        }
      );

      if (checkoutResult.status === "failed") {
        toast.error(t("Payment failed: {reason}", { reason: checkoutResult.reason }));
        setIsProcessingPayment(false);
        return;
      }

      if (checkoutResult.status === "dismissed") {
        toast.info(t("Payment window was closed. You can retry anytime."));
        setIsProcessingPayment(false);
        return;
      }

      // 3. Cryptographic HMAC signature verification on backend
      const rzpPayload = checkoutResult.payload;
      const verifyRes = await verifyDeliveryKitPayment({
        riderPhone,
        riderName: riderName || "Captain",
        city: deliveryCity.trim() || city,
        razorpayOrderId: rzpPayload.razorpay_order_id,
        razorpayPaymentId: rzpPayload.razorpay_payment_id,
        razorpaySignature: rzpPayload.razorpay_signature,
        paymentType: selectedPlan,
        kitId: standardKit.id,
        tshirtSize: selectedSize,
        deliveryPreference: "home_delivery",
        shippingAddress: compiledAddress,
      });

      if (verifyRes.ok) {
        triggerHaptic();
        setPaymentCompleted(true);
        setVerifiedKitOrder(verifyRes.kitOrder);
        toast.success(t("Payment confirmed. Redirecting to Agreement..."));
        onPaymentSuccess(verifyRes.kitOrder);
      } else {
        toast.error(verifyRes.message || t("Payment verification failed."));
      }
    } catch (err: any) {
      console.error("Kit payment flow error:", err);
      toast.error(err?.message || t("Payment could not be completed. Please try again."));
    } finally {
      setIsProcessingPayment(false);
    }
  };

  // Skip Kit Payment for Developer & Manual Testing Mode
  const handleSkipPaymentForTesting = async () => {
    triggerHaptic();
    setIsProcessingPayment(true);
    try {
      const activePhone = riderPhone.replace(/\D/g, "");
      const compiledAddress = {
        receiverName: receiverName.trim() || riderName || "Captain",
        receiverPhone: receiverPhone.replace(/\D/g, "") || activePhone,
        addressLine: addressLine.trim() || "Delivery Hub Address",
        landmark: landmark.trim(),
        city: deliveryCity.trim() || city || "Kasganj",
        state: deliveryState.trim() || "Uttar Pradesh",
        pincode: pincode.trim() || "207123",
        deliveryPreference: "home_delivery",
      };

      const res = await skipDeliveryKitPayment({
        riderPhone: activePhone,
        riderName: riderName || receiverName || "Captain",
        city: deliveryCity.trim() || city,
        kitId: standardKit?.id || "kit_standard",
        paymentType: selectedPlan,
        tshirtSize: selectedSize,
        deliveryPreference: "home_delivery",
        shippingAddress: compiledAddress,
      });

      triggerHaptic();
      setPaymentCompleted(true);
      setVerifiedKitOrder(res.kitOrder);
      toast.success(t("⚡ Kit payment skipped for testing! Proceeding to next step..."));
      onPaymentSuccess(res.kitOrder);
    } catch (err: any) {
      console.warn("Skip payment local fallback:", err);
      const fallbackOrder = {
        id: `kit_test_${Date.now()}`,
        payment: { status: "PAID", gateway: "test_bypass", testMode: true },
        pricing: { paymentType: selectedPlan, amountPaid: 0 },
        isTestMode: true,
      };
      setPaymentCompleted(true);
      setVerifiedKitOrder(fallbackOrder);
      toast.info(t("⚡ Kit payment skipped in test mode."));
      onPaymentSuccess(fallbackOrder);
    } finally {
      setIsProcessingPayment(false);
    }
  };

  if (loadingConfig) {
    return (
      <div className="flex flex-col items-center justify-center p-8 bg-white border border-neutral-200 rounded-2xl space-y-3">
        <Loader2 className="w-7 h-7 text-[#00C853] animate-spin" />
        <p className="text-xs font-bold text-neutral-600">{t("Loading Delivery Kit options...")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* 1. Success Card if Already Paid */}
      {paymentCompleted && (
        <div className="p-4 bg-emerald-50 border border-[#00C853] rounded-2xl shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-[#00C853] text-white flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 stroke-[3]" />
              </div>
              <div>
                <p className="text-xs font-bold text-emerald-950">{t("Kit Payment Verified")}</p>
                <p className="text-[11px] text-emerald-700">
                  {verifiedKitOrder?.pricing?.paymentType === "PART_PAYMENT"
                    ? t("Part Payment: ₹{paid} Paid (Balance: ₹{balance})", {
                        paid: verifiedKitOrder?.pricing?.amountPaid || emiCalc.upfront,
                        balance: verifiedKitOrder?.pricing?.remainingBalance || emiCalc.balance,
                      })
                    : t("Full Payment Completed: ₹{paid}", {
                        paid: verifiedKitOrder?.pricing?.amountPaid || standardKit.totalPrice,
                      })}
                </p>
              </div>
            </div>
            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-[#00C853] text-black">
              {t("Paid")}
            </span>
          </div>

          <div className="pt-2 border-t border-emerald-200/60 flex items-center justify-between text-[11px] text-emerald-900">
            <span>{t("Size:")} <strong>{verifiedKitOrder?.tshirtSize || selectedSize}</strong></span>
            <span>{t("Delivery:")} <strong>{t("Home Courier")}</strong></span>
            <span>{t("Order ID:")} <code className="font-mono text-[10px]">{verifiedKitOrder?.id?.slice(-8) || t("VERIFIED")}</code></span>
          </div>
        </div>
      )}

      {/* 2. Official Captain Starter Kit Bundle Showcase */}
      <div className="bg-[#E8F0FE] border border-[#D2E3FC] rounded-3xl p-4 space-y-3 shadow-xs">
        <div
          onClick={() => setShowKitDetails(!showKitDetails)}
          className="flex items-start justify-between gap-2 cursor-pointer select-none"
        >
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-900/75 block">
              {t("Official Onboarding Gear")}
            </span>
            <h3 className="text-sm font-extrabold text-zinc-950 mt-0.5 flex items-center gap-1.5">
              <Package className="w-4 h-4 text-blue-700" />
              <span>{t("QuickPress Captain Starter Kit")}</span>
            </h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] font-extrabold text-zinc-950 bg-white px-2.5 py-1 rounded-full border border-[#D2E3FC] tabular-nums">
              ₹{standardKit.totalPrice.toFixed(0)} {t("Value")}
            </span>
            {showKitDetails ? (
              <ChevronUp className="w-4 h-4 text-blue-900/70" />
            ) : (
              <ChevronDown className="w-4 h-4 text-blue-900/70" />
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-center text-[11px] font-bold text-zinc-800">
          <div className="bg-white rounded-xl p-2 border border-[#D2E3FC]">{t("Thermal Garment Bag")}</div>
          <div className="bg-white rounded-xl p-2 border border-[#D2E3FC]">{t("2 QuickPress Tees")}</div>
          <div className="bg-white rounded-xl p-2 border border-[#D2E3FC]">{t("Rain Jacket & QR ID")}</div>
        </div>

        {showKitDetails && (
          <div className="pt-2.5 border-t border-[#D2E3FC] space-y-1.5">
            {kitContentsList.map((item, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/95 border border-[#D2E3FC]"
              >
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-zinc-900 leading-snug truncate">{item.title}</p>
                  <p className="text-[10px] font-medium text-zinc-500 truncate">{item.subtitle}</p>
                </div>
                <span className="text-[10px] font-extrabold text-blue-900 bg-[#E8F0FE] px-2 py-0.5 rounded-full shrink-0 tabular-nums">
                  {String(idx + 1).padStart(2, "0")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. T-Shirt Size Selector */}
      {!paymentCompleted && (
        <div className="p-4 bg-white border border-neutral-200 rounded-2xl space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shirt className="w-4 h-4 text-zinc-900" />
              <label className="text-xs font-extrabold text-neutral-950">{t("Select Uniform T-Shirt Size")} *</label>
            </div>
            <span className="text-[11px] font-extrabold text-blue-700">{t("Size {size}", { size: selectedSize })}</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {sizes.map((s) => {
              const isSelected = selectedSize === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    setSelectedSize(s);
                  }}
                  className={`py-2 text-xs font-extrabold rounded-xl border transition-all text-center cursor-pointer ${
                    isSelected
                      ? "bg-zinc-950 text-white border-zinc-950 shadow-xs"
                      : "bg-[#F8F9FA] text-neutral-700 border-neutral-200 hover:border-neutral-400"
                  }`}
                >
                  {s}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Recipient Details & Delivery Address Form (Courier Home Delivery Only) */}
      {!paymentCompleted && (
        <div className="p-4 bg-white border border-neutral-200 rounded-2xl space-y-3 shadow-xs">
          <div className="flex items-center gap-2 pb-2 border-b border-neutral-100">
            <Truck className="w-4 h-4 text-[#00C853]" />
            <h3 className="text-xs font-bold text-neutral-900">{t("Shipping Address (Courier Delivery)")}</h3>
          </div>

          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Recipient Name *")}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={receiverName}
                    onChange={(e) => setReceiverName(e.target.value)}
                    placeholder={t("Recipient Person Name")}
                    className="w-full h-10 px-3 pl-8 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:outline-none focus:border-[#00C853]"
                  />
                  <User className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-3" />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Recipient Phone *")}
                </label>
                <div className="relative">
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    value={receiverPhone}
                    onChange={(e) => setReceiverPhone(e.target.value.replace(/\D/g, ""))}
                    placeholder={t("10-digit mobile")}
                    className="w-full h-10 px-3 pl-8 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:outline-none focus:border-[#00C853]"
                  />
                  <Phone className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-3" />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                {t("House / Flat / Street / Area Address *")}
              </label>
              <input
                type="text"
                required
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
                placeholder={t("House/Flat No., Building, Street, Colony")}
                className="w-full h-10 px-3 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:outline-none focus:border-[#00C853]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("City *")}
                </label>
                <input
                  type="text"
                  required
                  value={deliveryCity}
                  onChange={(e) => setDeliveryCity(e.target.value)}
                  placeholder={t("Delivery City")}
                  className="w-full h-10 px-3 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:outline-none focus:border-[#00C853]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("State *")}
                </label>
                <input
                  type="text"
                  required
                  value={deliveryState}
                  onChange={(e) => setDeliveryState(e.target.value)}
                  placeholder={t("State")}
                  className="w-full h-10 px-3 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:outline-none focus:border-[#00C853]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("PIN Code *")}
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
                  placeholder={t("PIN Code")}
                  className="w-full h-10 px-3 bg-white border border-neutral-200 rounded-xl text-xs font-bold tabular-nums text-neutral-900 focus:outline-none focus:border-[#00C853]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-neutral-700 uppercase tracking-wide mb-1">
                  {t("Landmark")}
                </label>
                <input
                  type="text"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder={t("Near landmark")}
                  className="w-full h-10 px-3 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-900 focus:outline-none focus:border-[#00C853]"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. Payment Plan Selection */}
      {!paymentCompleted && (
        <div className="space-y-2.5">
          <label className="block text-[11px] font-bold text-neutral-700 uppercase tracking-wide px-1">
            {t("Payment Option *")}
          </label>

          {/* Option 1: Part Payment / Installments */}
          <div
            onClick={() => {
              triggerHaptic();
              setSelectedPlan("PART_PAYMENT");
            }}
            className={`p-4 rounded-2xl border cursor-pointer transition-all ${
              selectedPlan === "PART_PAYMENT"
                ? "bg-white border-[#00C853] shadow-xs ring-1 ring-emerald-300"
                : "bg-white border-neutral-200 hover:border-neutral-300"
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                  selectedPlan === "PART_PAYMENT"
                    ? "border-[#00C853] bg-[#00C853]"
                    : "border-neutral-300 bg-white"
                }`}
              >
                {selectedPlan === "PART_PAYMENT" && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
              </div>

              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-neutral-900">{t("Part Payment (Easy Installments)")}</h4>
                  <span className="text-[10px] font-semibold text-neutral-500">
                    {t("Total: ₹{amount}", { amount: emiCalc.total.toFixed(0) })}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-lg font-black text-neutral-900">
                    ₹{emiCalc.upfront.toFixed(0)}
                  </span>
                  <span className="text-[11px] text-neutral-600 font-medium">{t("due today")}</span>
                </div>

                <div className="mt-2 text-[11px] text-neutral-600">
                  {t("Remaining balance of ₹{balance} deducted from weekly payouts (₹{weekly}/week for {weeks} weeks).", {
                    balance: emiCalc.balance.toFixed(0),
                    weekly: emiCalc.weekly.toFixed(0),
                    weeks: emiCalc.weeks,
                  })}
                </div>

                {/* Customized EMI Tenure Selector */}
                {selectedPlan === "PART_PAYMENT" && (
                  <div className="mt-3 pt-2.5 border-t border-neutral-100 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold text-neutral-600">{t("Installment Duration:")}</span>
                    <div className="flex items-center gap-1.5">
                      {[
                        { weeks: 2, label: t("2 Weeks") },
                        { weeks: 3, label: t("3 Weeks") },
                        { weeks: 4, label: t("4 Weeks") },
                      ].map((p) => (
                        <button
                          key={p.weeks}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerHaptic();
                            setEmiWeeks(p.weeks);
                          }}
                          className={`px-2.5 py-1 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${
                            emiWeeks === p.weeks
                              ? "bg-neutral-900 text-white border-neutral-900"
                              : "bg-white text-neutral-700 border-neutral-200 hover:border-neutral-300"
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Option 2: Full Payment */}
          <div
            onClick={() => {
              triggerHaptic();
              setSelectedPlan("FULL_PAYMENT");
            }}
            className={`p-4 rounded-2xl border cursor-pointer transition-all ${
              selectedPlan === "FULL_PAYMENT"
                ? "bg-white border-[#00C853] shadow-xs ring-1 ring-emerald-300"
                : "bg-white border-neutral-200 hover:border-neutral-300"
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                  selectedPlan === "FULL_PAYMENT"
                    ? "border-[#00C853] bg-[#00C853]"
                    : "border-neutral-300 bg-white"
                }`}
              >
                {selectedPlan === "FULL_PAYMENT" && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
              </div>

              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-neutral-900">{t("Full Payment (One-Time)")}</h4>
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                    {t("Save ₹{amount}", { amount: (standardKit.partPaymentTotalPrice - standardKit.totalPrice).toFixed(0) })}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-lg font-black text-neutral-900">
                    ₹{standardKit.totalPrice.toFixed(0)}
                  </span>
                  <span className="text-[11px] text-neutral-400 line-through">
                    ₹{standardKit.partPaymentTotalPrice.toFixed(0)}
                  </span>
                </div>
                <p className="text-[11px] text-neutral-500 mt-1">
                  {t("One-time complete payment. No weekly payout deductions.")}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. Primary Action Button: Proceed to Payment */}
      {!paymentCompleted ? (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="h-12 px-4 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-bold text-xs rounded-xl active:scale-95 transition-all cursor-pointer"
              >
                {t("Previous")}
              </button>
            )}
            <button
              type="button"
              disabled={isProcessingPayment}
              onClick={handleProceedToPayment}
              className="flex-1 h-12 bg-[#00C853] hover:bg-[#00B548] active:scale-[0.99] text-black font-bold text-xs rounded-xl shadow-xs transition-all flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {isProcessingPayment ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                  <span>{t("Processing Payment...")}</span>
                </>
              ) : (
                <>
                  <span>{t("Proceed to Payment")}</span>
                  <ArrowRight className="w-4 h-4 text-black ml-1" />
                </>
              )}
            </button>
          </div>

          {/* Quick Testing Skip Kit Payment Action */}
          <button
            type="button"
            disabled={isProcessingPayment}
            onClick={handleSkipPaymentForTesting}
            className="w-full h-11 bg-amber-500/10 hover:bg-amber-500/20 text-amber-900 border border-amber-300/60 font-black text-xs rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] shadow-2xs"
          >
            <span>{t("⚡ Skip Kit Payment (Testing Mode)")}</span>
            <ArrowRight className="w-3.5 h-3.5 text-amber-800" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="h-12 px-4 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-bold text-xs rounded-xl active:scale-95 transition-all cursor-pointer"
            >
              {t("Previous")}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (onPaymentSuccess) {
                onPaymentSuccess(verifiedKitOrder || existingKitOrder || { pricing: { paymentType: selectedPlan } });
              }
            }}
            className="flex-1 h-12 bg-[#00C853] hover:bg-[#00B548] active:scale-[0.99] text-black font-bold text-xs rounded-xl shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>{t("Complete Registration & Submit")}</span>
            <ArrowRight className="w-4 h-4 text-black ml-1" />
          </button>
        </div>
      )}
    </div>
  );
}
