import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Plus,
  ShieldCheck,
  ShoppingBag,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, useRef } from "react";
import { toast } from "sonner";

import { useCart } from "@/hooks/useCart";
import { refreshCart } from "@/api/customer/cart-store";
import { BlinkitPaymentDrawer } from "@/components/payment/BlinkitPaymentDrawer";
import {
  applyCoupon,
  fetchAddresses,
  getCartState,
  postOrder,
  readCachedAddresses,
  setCartState,
  type Address,
} from "@/api/customer/cart-api";
import { fetchWallet } from "@/api/customer/wallet-api";
import { fetchProfile, type Profile } from "@/api/customer/services/profile-service";
import { updateProfile } from "@/api/customer/profile-api";
import type { CartLine } from "@/api/customer/cart-store";
import {
  fetchFinanceRules,
  type FinancialRules,
  DEFAULT_FINANCIAL_RULES,
} from "@/api/customer/finance-api";
import {
  clearRememberedPaymentMethod,
  readRememberedPaymentMethod,
  saveRememberedPaymentMethod,
  type RememberedPaymentPreference,
} from "@/api/customer/payment-preference";
import { payWithRazorpay } from "@/api/payments/razorpay-api";
import { loadRazorpayCheckout } from "@/api/core/razorpay";
import { useAuthGuard } from "@/hooks/useAuthGuard";
import { readSession } from "@/api/core/session-store";
import { CACHE_KEYS, readStaleCache, writeCache } from "@/api/customer/api/cache";
import { fetchMembership, type Membership } from "@/api/customer/membership-api";
import { readSavedLocation } from "@/api/customer/services/location-service";
import { triggerMobileOsNotification, requestDeviceNotificationPermission } from "@/lib/notifications";

import { CheckoutAddressCard } from "@/components/checkout/CheckoutAddressCard";
import { CheckoutSlotPicker } from "@/components/checkout/CheckoutSlotPicker";
import { CheckoutBasketReview, type BasketPartnerSection } from "@/components/checkout/CheckoutBasketReview";
import { CheckoutAovProgressBar } from "@/components/checkout/CheckoutAovProgressBar";
import { CheckoutCouponsSection } from "@/components/checkout/CheckoutCouponsSection";
import { CheckoutBillBreakdown } from "@/components/checkout/CheckoutBillBreakdown";
import { CheckoutStickyBottomBar } from "@/components/checkout/CheckoutStickyBottomBar";
import { CheckoutContactModal } from "@/components/checkout/CheckoutContactModal";

import washFoldImg from "@/shared/assets/item-wash-fold.jpg";
import dryCleanImg from "@/shared/assets/item-dry-clean.jpg";
import steamIronImg from "@/shared/assets/item-steam-iron.jpg";
import premiumImg from "@/shared/assets/item-premium.jpg";
import shoesImg from "@/shared/assets/item-shoes.jpg";
import curtainImg from "@/shared/assets/item-curtain.jpg";
import blanketImg from "@/shared/assets/item-blanket.jpg";
import carpetImg from "@/shared/assets/item-carpet.jpg";
import expressImg from "@/shared/assets/item-express.jpg";
import bagLeatherImg from "@/shared/assets/item-bag-leather.jpg";
import storeImg from "@/shared/assets/store-1.jpg";

function normalizeIndianPhone(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

function getServiceImage(item: CartLine): string {
  const t = (item.name || "").toLowerCase();
  if (t.includes("bag") || t.includes("leather") || t.includes("handbag") || t.includes("jacket")) return bagLeatherImg;
  if (t.includes("premium") || t.includes("saree") || t.includes("luxury")) return premiumImg;
  if (t.includes("steam") || t.includes("iron")) return steamIronImg;
  if (t.includes("shoe") || t.includes("sneaker")) return shoesImg;
  if (t.includes("curtain")) return curtainImg;
  if (t.includes("blanket") || t.includes("quilt")) return blanketImg;
  if (t.includes("carpet") || t.includes("rug")) return carpetImg;
  if (t.includes("express")) return expressImg;
  if (t.includes("dry") || (t.includes("clean") && !t.includes("wash"))) return dryCleanImg;
  if (t.includes("wash") || t.includes("fold") || t.includes("laundry")) return washFoldImg;
  if (item.image && (item.image.startsWith("http://") || item.image.startsWith("https://") || item.image.startsWith("data:") || item.image.startsWith("/uploads/"))) {
    return item.image;
  }
  return washFoldImg;
}

export const Route = createFileRoute("/checkout")({
  head: () => ({
    meta: [{ title: "Checkout — QuickPress" }],
  }),
  component: CheckoutPage,
});

export function CheckoutPage() {
  const { isAuthenticated } = useAuthGuard();
  const navigate = useNavigate();
  const cart = useCart();

  // Instant cache-first initialization (0ms paint) with location fallback
  const cachedAddrs = readCachedAddresses();
  const savedLoc = readSavedLocation();

  // Customer contact info (synced from session / cache instantly)
  const session = readSession("customer");
  const cachedProfile = readStaleCache<Profile>(CACHE_KEYS.profile);
  const initialName =
    cachedProfile?.name && cachedProfile.name !== "Customer" && cachedProfile.name !== "Guest User"
      ? cachedProfile.name
      : session?.account?.name && session?.account?.name !== "Customer" && session?.account?.name !== "Guest User"
      ? session.account.name
      : "";
  const initialPhone = normalizeIndianPhone(
    cachedProfile?.phone || session?.account?.phone || cachedAddrs[0]?.phone || ""
  );

  const defaultAddr: Address = savedLoc?.city
    ? {
        id: "loc-active",
        label: "Home",
        line: savedLoc.formattedAddress || savedLoc.area || "Main Road",
        city: savedLoc.city,
        state: savedLoc.state || "Uttar Pradesh",
        pincode: savedLoc.pincode || "207123",
        phone: initialPhone,
        isDefault: true,
      }
    : {
        id: "loc-default",
        label: "Home",
        line: "B-203, Kisroli Road",
        city: "Kasganj",
        state: "Uttar Pradesh",
        pincode: "207123",
        phone: initialPhone,
        isDefault: true,
      };

  const initialAddrs = cachedAddrs.length > 0 ? cachedAddrs : [defaultAddr];
  const [addresses, setAddresses] = useState<Address[]>(() => initialAddrs);
  const [pickupAddressId, setPickupAddressId] = useState<string>(() => initialAddrs[0]?.id || defaultAddr.id);
  const [deliveryAddressId, setDeliveryAddressId] = useState<string>(() => initialAddrs[0]?.id || defaultAddr.id);
  const [sameAsPickup, setSameAsPickup] = useState<boolean>(true);
  const [isExpress, setIsExpress] = useState<boolean>(false);

  // Address picker modals
  const [showPickupPicker, setShowPickupPicker] = useState<boolean>(false);
  const [showDeliveryPicker, setShowDeliveryPicker] = useState<boolean>(false);
  const [showContactModal, setShowContactModal] = useState<boolean>(false);
  const pendingProceedActionRef = useRef<"proceed" | "drawer" | null>(null);

  const [customerName, setCustomerName] = useState<string>(() => initialName);
  const [customerPhone, setCustomerPhone] = useState<string>(() => initialPhone);

  useEffect(() => {
    void requestDeviceNotificationPermission();
  }, []);

  // Coupon state (from cart state, with interactive input + apply/remove)
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(() => getCartState().couponCode || null);
  const [couponDiscount, setCouponDiscount] = useState<number>(() => getCartState().couponDiscount || 0);

  // Payment mode & drawer (remembers last ONLINE method; never saves COD)
  const customerPrefKey =
    normalizeIndianPhone(customerPhone) || session?.account?.id || cachedProfile?.id || "guest";
  const [savedPaymentPref, setSavedPaymentPref] = useState<RememberedPaymentPreference | null>(() =>
    readRememberedPaymentMethod(initialPhone || session?.account?.id || cachedProfile?.id),
  );
  const [showPaymentDrawer, setShowPaymentDrawer] = useState<boolean>(false);
  const [directPaying, setDirectPaying] = useState<boolean>(false);
  const cachedWallet = readStaleCache<any>(CACHE_KEYS.wallet);
  const initialWallet = cachedWallet?.balances?.currentBalance ?? cachedWallet?.totalBalance ?? 0;
  const [walletBalance, setWalletBalance] = useState<number>(() => initialWallet);

  useEffect(() => {
    setSavedPaymentPref(readRememberedPaymentMethod(customerPrefKey));
  }, [customerPrefKey]);

  // Background refresh status (does NOT block initial screen paint)
  const [isRefreshing, setIsRefreshing] = useState<boolean>(() => cachedAddrs.length === 0);
  const [placingOrder, setPlacingOrder] = useState<boolean>(false);
  const [showFabricPolicyModal, setShowFabricPolicyModal] = useState<boolean>(false);
  const isPlacingOrderRef = useRef<boolean>(false);
  const checkoutIdempotencyKeyRef = useRef<string>(`idem-cart-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);

  // Membership evaluation
  const [membership, setMembership] = useState<Membership | null>(() => readStaleCache<Membership>(CACHE_KEYS.membership) || null);
  const [quotePaymentMode, setQuotePaymentMode] = useState<"upi" | "cod" | "wallet">("upi");

  useEffect(() => {
    if (!cart.count) return;
    void refreshCart(couponDiscount || 0, quotePaymentMode);
  }, [quotePaymentMode, cart.count, couponDiscount]);

  useEffect(() => {
    fetchMembership()
      .then((m) => {
        if (m) setMembership(m);
      })
      .catch(() => {});
  }, []);

  const cachedRules = readStaleCache<FinancialRules>("finance_rules");
  const [financeRules, setFinanceRules] = useState<FinancialRules>(() => cachedRules || DEFAULT_FINANCIAL_RULES);

  // Coupon handlers (live Admin coupon validation via POST /api/offers/{code}/apply)
  const handleApplyCoupon = async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    try {
      const currentSubtotal = cart.lines.reduce((sum, item) => sum + (item.price || 69) * item.qty, 0);
      const savedLoc = readSavedLocation();
      const res = await applyCoupon(clean, {
        cartTotal: currentSubtotal,
        ...(savedLoc?.city ? { city: savedLoc.city } : {}),
        ...(savedLoc?.pincode ? { pincode: savedLoc.pincode } : {}),
      });
      if (res.ok && res.discount > 0) {
        const discountAmt = Math.round(res.discount);
        setAppliedCoupon(clean);
        setCouponDiscount(discountAmt);
        setCartState({ couponCode: clean, couponDiscount: discountAmt });
        toast.success(res.message || `${clean} applied! ₹${discountAmt} saved.`);
      } else {
        toast.error(res.message || `Coupon '${clean}' could not be applied.`);
        setAppliedCoupon(null);
        setCouponDiscount(0);
        setCartState({ couponCode: null, couponDiscount: 0 });
      }
    } catch {
      toast.error("Couldn't validate coupon right now. Please try again.");
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponDiscount(0);
    setCartState({ couponCode: null, couponDiscount: 0 });
    toast.info("Coupon removed.");
  };

  // Load backend data in the background silently (stale-while-revalidate)
  useEffect(() => {
    let alive = true;

    // Preload Razorpay Checkout SDK silently for instant modal display
    void loadRazorpayCheckout().catch(() => {});

    if (!isAuthenticated) return;

    async function loadData() {
      try {
        const [addrList, walletData, profileData, rulesData] = await Promise.all([
          fetchAddresses().catch(() => []),
          fetchWallet({ forceRefresh: true }).catch(() => null),
          fetchProfile().catch(() => null),
          fetchFinanceRules().catch(() => DEFAULT_FINANCIAL_RULES),
        ]);

        if (!alive) return;

        if (rulesData) {
          setFinanceRules(rulesData);
          writeCache("finance_rules", rulesData);
        }

        // Populate addresses
        const firstAddr = addrList[0];
        if (firstAddr) {
          setAddresses(addrList);
          setPickupAddressId((prev) => (prev && addrList.some((a) => a.id === prev) ? prev : firstAddr.id));
          setDeliveryAddressId((prev) => (prev && addrList.some((a) => a.id === prev) ? prev : firstAddr.id));
        }

        // Populate wallet
        if (walletData) {
          setWalletBalance(walletData.balances?.currentBalance ?? walletData.totalBalance ?? 0);
        }

        // Populate profile
        const prof = (profileData && typeof profileData === "object" && "data" in profileData
          ? (profileData as { data: { name?: string; phone?: string } }).data
          : profileData) as { name?: string; phone?: string } | null;
        if (prof?.name && prof.name !== "Customer" && prof.name !== "Guest User") {
          setCustomerName((prev) => prev || prof.name || "");
        }
        if (prof?.phone) {
          setCustomerPhone((prev) => prev || normalizeIndianPhone(prof.phone || ""));
        } else if (firstAddr?.phone) {
          setCustomerPhone((prev) => prev || normalizeIndianPhone(firstAddr.phone));
        }
      } catch (err) {
        console.warn("Checkout background refresh error:", err);
      } finally {
        if (alive) setIsRefreshing(false);
      }
    }

    void loadData();
    return () => {
      alive = false;
    };
  }, [isAuthenticated]);

  // Synchronize delivery address if sameAsPickup is active
  useEffect(() => {
    if (sameAsPickup) {
      setDeliveryAddressId(pickupAddressId);
    }
  }, [pickupAddressId, sameAsPickup]);

  // Membership evaluation
  const isMember = Boolean(membership?.active && membership.planId !== "free");
  const isEffectiveMember = isMember;

  // Group cart items by owning partner store (Model B multi-partner checkout)
  const serverPartnerGroups = cart.partnerGroups || [];
  const basketPartnerSections = useMemo<BasketPartnerSection[]>(() => {
    if (cart.lines.length === 0) return [];
    const groupedMap = new Map<string, CartLine[]>();
    for (const line of cart.lines) {
      const pid = (line.partnerId || "").trim() || "default";
      const existing = groupedMap.get(pid);
      if (existing) existing.push(line);
      else groupedMap.set(pid, [line]);
    }
    const sections: BasketPartnerSection[] = [];
    for (const [pid, lines] of groupedMap.entries()) {
      const srv = serverPartnerGroups.find(
        (g) => ((g.partnerId || "").trim() || "default") === pid,
      );
      const subtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
      sections.push({
        partnerId: pid,
        partnerName:
          srv?.partnerName ||
          lines.find((l) => l.partnerName)?.partnerName ||
          cart.store?.name ||
          "QuickPress Partner",
        distanceKm: srv?.distanceKm,
        isOnline: srv?.isOnline ?? true,
        items: lines,
        subtotal,
        deliveryFee: srv?.charges?.delivery,
      });
    }
    return sections;
  }, [cart.lines, cart.store?.name, serverPartnerGroups]);

  const partnerCount = Math.max(1, basketPartnerSections.length);
  const offlinePartnerSection = basketPartnerSections.find((s) => s.isOnline === false);

  // Unified Finance Engine calculations
  const universalBase = financeRules?.pricing?.universalBasePrice ?? 69;
  const itemsSubtotal = cart.lines.reduce((sum, item) => sum + (item.price || universalBase) * item.qty, 0);
  const totalMRP = cart.lines.reduce((sum, item) => sum + Math.round((item.price || universalBase) * 1.25) * item.qty, 0);

  // Re-validate any pre-selected coupon (e.g. chosen on /offers or when basket subtotal changes)
  useEffect(() => {
    if (!appliedCoupon || !isAuthenticated || itemsSubtotal <= 0) return;
    let active = true;
    const savedLoc = readSavedLocation();
    void applyCoupon(appliedCoupon, {
      cartTotal: itemsSubtotal,
      ...(savedLoc?.city ? { city: savedLoc.city } : {}),
      ...(savedLoc?.pincode ? { pincode: savedLoc.pincode } : {}),
    })
      .then((res) => {
        if (!active) return;
        if (res.ok && res.discount > 0) {
          const nextDisc = Math.round(res.discount);
          setCouponDiscount(nextDisc);
          setCartState({ couponCode: appliedCoupon, couponDiscount: nextDisc });
        } else {
          setAppliedCoupon(null);
          setCouponDiscount(0);
          setCartState({ couponCode: null, couponDiscount: 0 });
          if (res.message) toast.info(res.message);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [appliedCoupon, itemsSubtotal, isAuthenticated]);

  // Dynamic Member Discount derived from active Quick+ plan discountPercent
  const memberDiscountPct = isMember
    ? Number(membership?.plan?.discountPercent ?? 10)
    : 0;
  const memberDiscount = isEffectiveMember
    ? basketPartnerSections.reduce((sum, s) => sum + Math.round(s.subtotal * (memberDiscountPct / 100)), 0)
    : 0;

  const serverCharges = cart.charges as any;
  const freeDeliveryDistanceBand = String(
    serverCharges?.freeDeliveryDistanceBand || (isEffectiveMember ? "5–8 km" : "")
  );
  const freeDeliveryThreshold = Number(
    serverCharges?.freeDeliveryMinOrder ??
      (isEffectiveMember
        ? ((financeRules as any)?.delivery?.plusFreeDelivery8KmMinOrder ?? 249)
        : (financeRules?.delivery?.freeDeliveryThreshold ?? 499))
  );
  const isEligibleForFree = itemsSubtotal >= freeDeliveryThreshold;
  const baseDeliveryFee = (financeRules?.delivery?.slabs?.[0]?.fee ?? (financeRules?.delivery?.baseFee ?? 25)) * partnerCount;

  const serverDelFee = serverCharges?.delivery;
  const serverPickupFee = typeof serverCharges?.pickup === "number" ? serverCharges.pickup : 0;
  const isFreeDelivery =
    itemsSubtotal > 0 &&
    (typeof serverDelFee === "number" ? serverDelFee === 0 : isEligibleForFree);
  const customerDelCharge =
    typeof serverDelFee === "number"
      ? serverDelFee + serverPickupFee
      : isFreeDelivery
      ? 0
      : baseDeliveryFee;
  const deliveryFee = itemsSubtotal > 0 ? customerDelCharge : 0;

  // Consolidated Platform Fee (matches server-computed platform + handling charge quote)
  const serverConsolidatedHandling =
    typeof serverCharges?.handling === "number" ? serverCharges.handling : null;
  const isHandlingFeeEnabled = Boolean((financeRules as any)?.fees?.handlingFeeEnabled);
  const handlingFee = (itemsSubtotal > 0 && isHandlingFeeEnabled)
    ? (financeRules?.fees?.handlingFee ?? financeRules?.pricing?.handlingFee ?? 0) * partnerCount
    : 0;

  // Packaging fee
  const isPackagingFeeEnabled = Boolean((financeRules as any)?.fees?.packagingFeeEnabled);
  const packagingFeeAmount = Number((financeRules as any)?.fees?.packagingFee ?? (financeRules?.pricing as any)?.packagingFee ?? 0);
  const packagingFee = (itemsSubtotal > 0 && isPackagingFeeEnabled && packagingFeeAmount > 0) ? packagingFeeAmount * partnerCount : 0;

  const fallbackPlatformFee = (financeRules?.pricing?.platformFee ?? 15) * partnerCount;
  const platformFee = itemsSubtotal > 0
    ? (serverConsolidatedHandling !== null && serverConsolidatedHandling > 0
        ? Math.max(0, serverConsolidatedHandling - handlingFee)
        : fallbackPlatformFee)
    : 0;

  const expressFee = financeRules?.pricing?.universalExpressPrice ?? financeRules?.expressPickup?.fee ?? 49;
  const isExpressEnabled = financeRules?.expressPickup?.enabled !== false;
  const isExpressActive = isExpress && isExpressEnabled;
  const currentExpressFee = isExpressActive ? expressFee * partnerCount : 0;

  // Surge Fee calculation
  const isSurgeActive = Boolean(
    financeRules?.surge?.enabled ||
    (financeRules?.delivery?.rainSurge && financeRules.delivery.rainSurge > 0)
  );
  const surgeBaseAmount = Number(
    financeRules?.surge?.rainSurgeFee ?? financeRules?.delivery?.rainSurge ?? 20
  );
  const surgeReason = financeRules?.surge?.surgeReason || "Weather & High Demand Surge";
  const isSurgeWaived = Boolean(isEffectiveMember && isSurgeActive);
  const surgeFee = itemsSubtotal > 0 && isSurgeActive ? (isSurgeWaived ? 0 : surgeBaseAmount) : 0;

  // GST (Option A: per-partner laundry GST + 18% on platform & delivery fees)
  const activeLaundryGstRate =
    typeof serverCharges?.gstRate === "number"
      ? serverCharges.gstRate
      : (financeRules?.gst?.laundryGstRate ?? 0.0);
  const platformGstRate = Number(serverCharges?.serviceGstRate ?? financeRules?.gst?.platformGstRate ?? 0.18);
  const deliveryGstRate = Number(serverCharges?.deliveryGstRate ?? financeRules?.gst?.deliveryGstRate ?? platformGstRate);

  const laundryGst = (() => {
    if (partnerCount <= 1 || itemsSubtotal <= 0) {
      return Math.round(Math.max(0, itemsSubtotal - couponDiscount - memberDiscount) * activeLaundryGstRate);
    }
    let allocatedSoFar = 0;
    let totalLaundryGst = 0;
    basketPartnerSections.forEach((sec, idx) => {
      const srv = serverPartnerGroups.find(
        (g) => ((g.partnerId || "").trim() || "default") === sec.partnerId,
      );
      const secCoupon =
        idx === basketPartnerSections.length - 1
          ? Math.max(0, couponDiscount - allocatedSoFar)
          : Math.round((couponDiscount * sec.subtotal) / Math.max(1, itemsSubtotal));
      allocatedSoFar += secCoupon;
      const secMember = isEffectiveMember ? Math.round(sec.subtotal * (memberDiscountPct / 100)) : 0;
      const secRate = typeof srv?.charges?.gstRate === "number" ? srv.charges.gstRate : activeLaundryGstRate;
      totalLaundryGst += Math.round(Math.max(0, sec.subtotal - secCoupon - secMember) * secRate);
    });
    return totalLaundryGst;
  })();

  const serviceGst = Math.round(
    (deliveryFee * deliveryGstRate) +
      ((handlingFee + packagingFee + platformFee + currentExpressFee + surgeFee) * platformGstRate)
  );
  const gst = laundryGst + serviceGst;

  const grandTotal = Math.round(
    Math.max(0, itemsSubtotal + deliveryFee + handlingFee + packagingFee + platformFee + currentExpressFee + surgeFee + gst - couponDiscount - memberDiscount)
  );
  const savings =
    Math.max(0, totalMRP - itemsSubtotal) +
    couponDiscount +
    memberDiscount +
    ((isFreeDelivery || isEffectiveMember) && itemsSubtotal > 0 ? baseDeliveryFee : 0) +
    (isSurgeWaived && itemsSubtotal > 0 ? surgeBaseAmount : 0);

  const selectedPickup = addresses.find((a) => a.id === pickupAddressId) || addresses[0];
  const selectedDelivery = sameAsPickup
    ? selectedPickup
    : addresses.find((a) => a.id === deliveryAddressId) || addresses[0];

  const minOrderVal = Math.max(
    Number(financeRules?.pricing?.minimumOrderValue ?? 0),
    Number(serverCharges?.minimumOrderValue ?? serverCharges?.partnerMinimumOrderValue ?? 0),
  );
  const minOrderShortfall =
    minOrderVal > 0 && itemsSubtotal < minOrderVal
      ? Math.max(1, Math.ceil(minOrderVal - itemsSubtotal))
      : 0;

  // Direct 1-tap payment when a non-COD online payment method was remembered from a previous order
  const executeDirectSavedPayment = async (pref: RememberedPaymentPreference) => {
    if (directPaying || isPlacingOrderRef.current || placingOrder) return;

    if (
      pref.type === "upi_app" &&
      (!pref.packageName || pref.name.trim().toLowerCase() === "pay")
    ) {
      clearRememberedPaymentMethod(customerPrefKey);
      setSavedPaymentPref(null);
      setShowPaymentDrawer(true);
      return;
    }

    if (grandTotal <= 0) {
      await handlePaymentSuccess("free_promo", `promo_free_${Date.now()}`);
      return;
    }

    if (pref.type === "saved_card") {
      // Saved cards require CVV confirmation in the payment drawer
      setShowPaymentDrawer(true);
      return;
    }

    if (pref.type === "qp_wallet") {
      if (walletBalance < grandTotal) {
        toast.info("Insufficient wallet balance — choose another payment method.");
        setShowPaymentDrawer(true);
        return;
      }
      await handlePaymentSuccess("wallet", `wallet_${Date.now()}`);
      return;
    }

    setDirectPaying(true);
    try {
      const cleanPhone = normalizeIndianPhone(customerPhone) || "9999999999";
      const prefMethod: "upi" | "card" | "netbanking" | "wallet" =
        pref.type === "netbanking"
          ? "netbanking"
          : pref.type === "wallet"
            ? "wallet"
            : "upi";

      const label =
        pref.type === "upi_app"
          ? pref.name
          : pref.type === "wallet"
            ? pref.name
            : pref.type === "netbanking"
              ? pref.bankName
              : pref.label;

      toast.info(`Opening ${label}...`);

      const outcome = await payWithRazorpay({
        amount: grandTotal,
        purpose: `QuickPress Laundry (${label})`,
        customerName: customerName.trim() || "QuickPress Customer",
        customerPhone: cleanPhone,
        preferredMethod: prefMethod,
        upiAppPackage: pref.type === "upi_app" ? pref.packageName : undefined,
        vpa: pref.type === "saved_upi" || pref.type === "upi_id" ? pref.vpa : undefined,
        bank: pref.type === "netbanking" ? pref.bankCode : undefined,
        wallet: pref.type === "wallet" ? pref.walletCode : undefined,
      });

      if (outcome.status === "success") {
        toast.success(`Payment via ${label} confirmed`);
        await handlePaymentSuccess(
          outcome.fullyPaidByWallet ? "wallet" : prefMethod,
          outcome.paymentId,
        );
      } else {
        if (outcome.status === "user_dropped") {
          toast.info("Payment cancelled — choose or retry below.");
        } else {
          toast.error(outcome.reason || "Payment failed — choose another method.");
        }
        setShowPaymentDrawer(true);
      }
    } catch (err: any) {
      toast.error(err?.message || "Payment failed. Please pick a payment method.");
      setShowPaymentDrawer(true);
    } finally {
      setDirectPaying(false);
    }
  };

  // Validate details before opening payment drawer or executing direct payment
  const validateCheckoutBeforePayment = (
    nextAction: "proceed" | "drawer",
    contactOverride?: { name?: string; phone?: string },
  ): boolean => {
    if (cart.lines.length === 0) {
      toast.error("Your cart is empty.");
      navigate({ to: "/home" });
      return false;
    }

    if (offlinePartnerSection) {
      toast.error(
        `${offlinePartnerSection.partnerName} is currently offline or closed. Remove its items before placing your order.`,
      );
      return false;
    }

    if (minOrderShortfall > 0) {
      toast.error(
        `Minimum order amount is ₹${Math.round(minOrderVal)}. Add ₹${minOrderShortfall} more to place your order.`,
      );
      return false;
    }

    const effectiveName = (contactOverride?.name ?? customerName).trim();
    if (!effectiveName) {
      pendingProceedActionRef.current = nextAction;
      setShowContactModal(true);
      toast.info("Please confirm your delivery name and contact number.");
      return false;
    }

    const clean = normalizeIndianPhone(contactOverride?.phone ?? customerPhone);
    if (!clean || clean.length !== 10) {
      pendingProceedActionRef.current = nextAction;
      setShowContactModal(true);
      toast.info("Please enter a valid 10-digit mobile number for order delivery updates.");
      return false;
    }

    if (!selectedPickup || !selectedPickup.line || !selectedPickup.line.trim() || addresses.length === 0) {
      const hydratedFallback = { ...defaultAddr, phone: defaultAddr.phone || clean };
      setAddresses([hydratedFallback]);
      setPickupAddressId(hydratedFallback.id);
      setDeliveryAddressId(hydratedFallback.id);
    }

    return true;
  };

  const handleOpenPaymentDrawer = () => {
    if (!validateCheckoutBeforePayment("drawer")) return;
    setShowPaymentDrawer(true);
  };

  const handleProceedToPayment = () => {
    if (!validateCheckoutBeforePayment("proceed")) {
      if (minOrderShortfall > 0) {
        handleAddMoreItems();
      }
      return;
    }

    if (savedPaymentPref) {
      void executeDirectSavedPayment(savedPaymentPref);
      return;
    }

    setShowPaymentDrawer(true);
  };

  // Online Payment Verified
  const handlePaymentSuccess = async (method: string, paymentId: string) => {
    if (isPlacingOrderRef.current || placingOrder) return;
    if (offlinePartnerSection) {
      toast.error(`${offlinePartnerSection.partnerName} is currently offline. Please remove its items.`);
      return;
    }
    if (minOrderShortfall > 0) {
      toast.error(
        `Minimum order amount is ₹${Math.round(minOrderVal)}. Add ₹${minOrderShortfall} more to place your order.`,
      );
      return;
    }
    if (!selectedPickup) {
      toast.error("Please select a pickup address.");
      return;
    }
    isPlacingOrderRef.current = true;
    setPlacingOrder(true);
    try {
      const cleanPhone = normalizeIndianPhone(customerPhone);
      const resolvedPickupAddr: Address = {
        ...selectedPickup,
        phone: selectedPickup.phone?.trim() || cleanPhone,
      };
      const baseDeliveryAddr = selectedDelivery || resolvedPickupAddr;
      const resolvedDeliveryAddr: Address = {
        ...baseDeliveryAddr,
        phone: baseDeliveryAddr.phone?.trim() || cleanPhone,
      };
      const result = await postOrder({
        ...(partnerCount === 1 && cart.lines[0]?.partnerId ? { partnerId: cart.lines[0].partnerId } : {}),
        ...(partnerCount === 1 && cart.lines[0]?.partnerName ? { partnerName: cart.lines[0].partnerName } : {}),
        items: cart.lines.map((l) => ({
          id: l.id,
          name: l.name,
          categoryName: l.categoryName || "",
          price: l.price,
          unit: l.unit,
          qty: l.qty,
          image: l.image || "",
          description: l.description || "",
          ...(l.partnerId ? { partnerId: l.partnerId } : {}),
          ...(l.partnerName ? { partnerName: l.partnerName } : {}),
        })),
        idempotencyKey: checkoutIdempotencyKeyRef.current,
        addressId: resolvedPickupAddr.id,
        address: resolvedPickupAddr,
        deliveryAddress: resolvedDeliveryAddr,
        pickup: {
          day: "Today",
          slot: isExpressActive ? "15-Min Express Pickup" : "Doorstep Pickup (45–60 mins)",
          express: isExpressActive,
        },
        isExpress: isExpressActive,
        expressFee: currentExpressFee,
        surgeFee,
        isSurgeWaived,
        paymentId,
        paymentMethod: method,
        couponCode: appliedCoupon || undefined,
        total: grandTotal,
        customerName: customerName.trim(),
        customerPhone: cleanPhone,
      });

      const placedCount = result.orders?.length ?? 1;
      toast.success(
        placedCount > 1
          ? `Placed ${placedCount} separate store orders!`
          : "Order Placed Successfully!",
      );

      void triggerMobileOsNotification({
        title: placedCount > 1 ? `${placedCount} Orders Confirmed!` : "Order Placed Successfully!",
        body: `Order #${(result.orderId || "").slice(-6).toUpperCase()} is confirmed! Nearest captain arriving shortly.`,
        orderId: result.orderId,
      });

      void updateProfile({ name: customerName.trim(), phone: cleanPhone }).catch(() => {});

      cart.clear();
      setCartState({ instructions: "", couponCode: null, couponDiscount: 0 });

      await navigate({
        to: "/track/$orderId",
        params: { orderId: result.orderId || `ord-${Date.now()}` },
        replace: true,
      });
    } catch (err: any) {
      checkoutIdempotencyKeyRef.current = `idem-cart-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      toast.error(err?.message || "Failed to place order. Please try again.");
    } finally {
      isPlacingOrderRef.current = false;
      setPlacingOrder(false);
    }
  };

  // Cash on Delivery
  const handleSelectCod = async () => {
    if (isPlacingOrderRef.current || placingOrder) return;
    if (offlinePartnerSection) {
      toast.error(`${offlinePartnerSection.partnerName} is currently offline. Please remove its items.`);
      return;
    }
    if (minOrderShortfall > 0) {
      toast.error(
        `Minimum order amount is ₹${Math.round(minOrderVal)}. Add ₹${minOrderShortfall} more to place your order.`,
      );
      return;
    }
    if (!customerName.trim()) {
      pendingProceedActionRef.current = "drawer";
      setShowContactModal(true);
      toast.info("Please enter your name for delivery contact.");
      return;
    }
    const cleanPhone = normalizeIndianPhone(customerPhone);
    if (!cleanPhone || cleanPhone.length !== 10) {
      pendingProceedActionRef.current = "drawer";
      setShowContactModal(true);
      toast.info("Please enter a valid 10-digit mobile number for order delivery updates.");
      return;
    }
    if (!selectedPickup) {
      toast.error("Please select a pickup address.");
      return;
    }
    isPlacingOrderRef.current = true;
    setPlacingOrder(true);
    try {
      const resolvedPickupAddr: Address = {
        ...selectedPickup,
        phone: selectedPickup.phone?.trim() || cleanPhone,
      };
      const baseDeliveryAddr = selectedDelivery || resolvedPickupAddr;
      const resolvedDeliveryAddr: Address = {
        ...baseDeliveryAddr,
        phone: baseDeliveryAddr.phone?.trim() || cleanPhone,
      };
      const result = await postOrder({
        ...(partnerCount === 1 && cart.lines[0]?.partnerId ? { partnerId: cart.lines[0].partnerId } : {}),
        ...(partnerCount === 1 && cart.lines[0]?.partnerName ? { partnerName: cart.lines[0].partnerName } : {}),
        items: cart.lines.map((l) => ({
          id: l.id,
          name: l.name,
          categoryName: l.categoryName || "",
          price: l.price,
          unit: l.unit,
          qty: l.qty,
          image: l.image || "",
          description: l.description || "",
          ...(l.partnerId ? { partnerId: l.partnerId } : {}),
          ...(l.partnerName ? { partnerName: l.partnerName } : {}),
        })),
        idempotencyKey: checkoutIdempotencyKeyRef.current,
        addressId: resolvedPickupAddr.id,
        address: resolvedPickupAddr,
        deliveryAddress: resolvedDeliveryAddr,
        pickup: {
          day: "Today",
          slot: isExpressActive ? "15-Min Express Pickup" : "Doorstep Pickup (45–60 mins)",
          express: isExpressActive,
        },
        isExpress: isExpressActive,
        expressFee: currentExpressFee,
        surgeFee,
        isSurgeWaived,
        paymentId: "cod",
        paymentMethod: "cod",
        couponCode: appliedCoupon || undefined,
        total: grandTotal,
        customerName: customerName.trim(),
        customerPhone: cleanPhone,
      });

      const placedCount = result.orders?.length ?? 1;
      toast.success(
        placedCount > 1
          ? `Placed ${placedCount} separate store orders!`
          : "Order Placed Successfully!",
      );

      void triggerMobileOsNotification({
        title: placedCount > 1 ? `${placedCount} Orders Confirmed!` : "Order Placed Successfully!",
        body: `Order #${(result.orderId || "").slice(-6).toUpperCase()} is confirmed! Nearest captain arriving shortly.`,
        orderId: result.orderId,
      });

      void updateProfile({ name: customerName.trim(), phone: cleanPhone }).catch(() => {});

      cart.clear();
      setCartState({ instructions: "", couponCode: null, couponDiscount: 0 });

      await navigate({
        to: "/track/$orderId",
        params: { orderId: result.orderId || `ord-${Date.now()}` },
        replace: true,
      });
    } catch (err: any) {
      checkoutIdempotencyKeyRef.current = `idem-cart-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      toast.error(err?.message || "Failed to place COD order. Please try again.");
    } finally {
      isPlacingOrderRef.current = false;
      setPlacingOrder(false);
    }
  };

  // Empty Cart State
  if (cart.lines.length === 0) {
    if (placingOrder || isPlacingOrderRef.current) {
      return (
        <main className="min-h-screen bg-[#f7f8fa] text-slate-950 font-sans flex items-center justify-center p-4">
          <div className="flex flex-col items-center justify-center text-center space-y-3">
            <div className="flex size-14 items-center justify-center rounded-full bg-emerald-50 text-[#0c831f] border border-emerald-200">
              <CheckCircle2 className="size-7 text-[#0c831f] stroke-[2]" />
            </div>
            <h2 className="text-base font-bold text-slate-900">Order Confirmed</h2>
            <p className="text-xs font-medium text-slate-500">Redirecting to order confirmation...</p>
            <Loader2 className="size-4 animate-spin text-[#0c831f] mt-1" />
          </div>
        </main>
      );
    }
    return (
      <main className="min-h-screen bg-[#f7f8fa] text-slate-950 font-sans pb-12">
        <div className="mx-auto max-w-md">
          <header className="sticky top-0 z-30 mx-auto w-full max-w-md flex items-center justify-between gap-3 px-4 pb-3.5 pt-[max(0.875rem,calc(env(safe-area-inset-top,0px)+0.5rem))] bg-white/95 backdrop-blur-md border-b border-slate-200">
            <button
              type="button"
              aria-label="Go to Home"
              onClick={() => {
                if (window.history.length > 1) {
                  window.history.back();
                } else {
                  navigate({ to: "/home" });
                }
              }}
              className="flex size-8.5 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-900 transition-colors hover:bg-slate-50 active:scale-95 cursor-pointer"
            >
              <ArrowLeft className="size-4 stroke-[2.2]" />
            </button>
            <h1 className="min-w-0 flex-1 truncate text-center text-base font-bold tracking-tight text-slate-900">
              Checkout
            </h1>
            <span className="size-8.5 shrink-0" />
          </header>

          <div className="flex flex-col items-center justify-center pt-24 pb-16 px-4 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-slate-100 text-slate-700 border border-slate-200 mb-4">
              <ShoppingBag className="size-7 stroke-[1.75]" />
            </div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">Your laundry bag is empty</h2>
            <p className="text-xs text-slate-500 max-w-xs mt-1 leading-relaxed">
              Add laundry or dry-cleaning services to schedule a doorstep pickup.
            </p>
            <button
              type="button"
              onClick={() => navigate({ to: "/home" })}
              className="mt-6 flex h-11 items-center justify-center rounded-xl bg-[#0c831f] hover:bg-[#096b18] px-6 text-sm font-bold text-white active:scale-98 transition-all cursor-pointer"
            >
              Browse Services
            </button>
          </div>
        </div>
      </main>
    );
  }

  const totalCartQty = cart.lines.reduce((sum, item) => sum + item.qty, 0);
  const activePartnerId = cart.store?.id || cart.lines[0]?.partnerId;
  const activePartnerName =
    partnerCount > 1
      ? `${partnerCount} Stores in Cart`
      : basketPartnerSections[0]?.partnerName || cart.store?.name || cart.lines[0]?.partnerName || "QuickPress Hub";
  const activePartnerImage =
    cart.store?.image &&
    (cart.store.image.startsWith("http://") ||
      cart.store.image.startsWith("https://") ||
      cart.store.image.startsWith("data:") ||
      cart.store.image.startsWith("/uploads/"))
      ? cart.store.image
      : storeImg;

  const handleAddMoreItems = (targetPartnerId?: string) => {
    const destId = targetPartnerId || activePartnerId;
    if (destId && destId !== "default") {
      navigate({
        to: "/partner/$partnerId",
        params: { partnerId: destId },
        search: { highlightService: undefined, category: undefined },
      });
    } else {
      navigate({ to: "/home" });
    }
  };

  return (
    <main className="min-h-screen bg-[#f4f5f7] text-zinc-950 font-sans pb-36">
      {/* Store-Aware Zomato Sticky Header */}
      <header className="sticky top-0 z-30 mx-auto w-full max-w-md flex items-center justify-between gap-2.5 px-3.5 pb-3 pt-[max(0.875rem,calc(env(safe-area-inset-top,0px)+0.5rem))] bg-white/95 backdrop-blur-md border-b border-zinc-200">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            aria-label="Go back"
            onClick={() => {
              if (window.history.length > 1) {
                window.history.back();
              } else {
                handleAddMoreItems();
              }
            }}
            className="flex size-8.5 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-900 transition-colors hover:bg-zinc-50 active:scale-95 cursor-pointer"
          >
            <ArrowLeft className="size-4 stroke-[2.2]" />
          </button>

          <button
            type="button"
            onClick={() => handleAddMoreItems()}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
          >
            <img
              src={activePartnerImage}
              alt={activePartnerName}
              onError={(e) => {
                e.currentTarget.src = storeImg;
              }}
              className="size-8.5 shrink-0 rounded-[10px] object-cover border border-zinc-200 bg-zinc-50"
            />
            <div className="min-w-0 flex-1">
              <h1 className="text-[14px] font-extrabold text-zinc-950 tracking-tight leading-tight truncate group-hover:text-[#059669] transition-colors">
                {activePartnerName}
              </h1>
              <p className="text-[11.5px] text-[#059669] font-semibold truncate mt-0.5">
                {partnerCount > 1
                  ? `${partnerCount} separate orders · Single checkout`
                  : isExpressActive
                    ? "15-min priority pickup selected"
                    : "Pickup in 45–60 mins"}
                {(serverCharges?.partnerGstRegistrationType === "regular" || laundryGst > 0) ? " · Prices excl. 18% GST" : ""}
              </p>
            </div>
          </button>
        </div>

        <span className="shrink-0 rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-bold text-zinc-900 tabular-nums">
          {totalCartQty} {totalCartQty === 1 ? "item" : "items"}
        </span>
      </header>

      {/* Main Form Body */}
      <div className="mx-auto max-w-md px-3.5 pt-3 space-y-2.5">
        {/* 0. Minimum Order Value Guard Strip */}
        {minOrderShortfall > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[12px] font-bold text-amber-950">
                Add ₹{minOrderShortfall} more to place order
              </p>
              <p className="text-[11px] font-medium text-amber-800 mt-0.5 tabular-nums">
                Minimum items total is ₹{Math.round(minOrderVal)} (Current ₹{itemsSubtotal})
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleAddMoreItems()}
              className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#0c831f] hover:bg-[#096b18] px-3 py-1.5 text-[11.5px] font-bold text-white active:scale-95 transition-all cursor-pointer"
            >
              <Plus className="size-3.5 stroke-[2.5]" />
              <span>Add items</span>
            </button>
          </div>
        )}

        {/* 1. Free Delivery Milestone Strip */}
        <CheckoutAovProgressBar
          itemsSubtotal={itemsSubtotal}
          freeDeliveryThreshold={freeDeliveryThreshold}
          baseDeliveryFee={baseDeliveryFee}
          isFreeDelivery={isFreeDelivery}
          {...(isEffectiveMember && freeDeliveryDistanceBand ? { distanceBandLabel: freeDeliveryDistanceBand } : {})}
          onAddMore={handleAddMoreItems}
        />

        {/* 2. Address & Compact Contact Card */}
        <CheckoutAddressCard
          selectedPickup={selectedPickup ?? null}
          selectedDelivery={selectedDelivery ?? null}
          sameAsPickup={sameAsPickup}
          setSameAsPickup={setSameAsPickup}
          onOpenPickupPicker={() => setShowPickupPicker(true)}
          onOpenDeliveryPicker={() => setShowDeliveryPicker(true)}
          customerName={customerName}
          customerPhone={customerPhone}
          onOpenContactModal={() => setShowContactModal(true)}
          isRefreshing={isRefreshing}
        />

        {/* 3. Single Express Priority Opt-in */}
        <CheckoutSlotPicker
          isExpressActive={isExpressActive}
          onToggleExpress={(val) => setIsExpress(val)}
          expressFee={expressFee}
          isExpressEnabled={isExpressEnabled}
        />

        {/* 4. Storefront-Synced Items Basket & Steppers */}
        <CheckoutBasketReview
          items={cart.lines}
          partnerGroups={basketPartnerSections}
          partnerName={activePartnerName}
          onStepItem={(id, delta) => cart.step(id, delta)}
          onRemoveItem={(id) => cart.remove(id)}
          onAddMore={(pid) => handleAddMoreItems(pid)}
          getServiceImage={getServiceImage}
        />

        {/* 5. Coupons & QuickPress+ Pass */}
        <CheckoutCouponsSection
          appliedCoupon={appliedCoupon}
          couponDiscount={couponDiscount}
          onApplyCoupon={handleApplyCoupon}
          onRemoveCoupon={handleRemoveCoupon}
          isMember={isMember}
          itemsSubtotal={itemsSubtotal}
        />

        {/* 7. Transparent Bill Details & Garment Care Guarantee Seal */}
        <CheckoutBillBreakdown
          itemsSubtotal={itemsSubtotal}
          deliveryFee={deliveryFee}
          baseDeliveryFee={baseDeliveryFee}
          isFreeDelivery={isFreeDelivery}
          handlingFee={handlingFee}
          packagingFee={packagingFee}
          platformFee={platformFee}
          isSurgeActive={isSurgeActive}
          surgeFee={surgeFee}
          surgeBaseAmount={surgeBaseAmount}
          surgeReason={surgeReason}
          isSurgeWaived={isSurgeWaived}
          isExpressActive={isExpressActive}
          expressFee={currentExpressFee}
          memberDiscount={memberDiscount}
          gst={gst}
          couponDiscount={couponDiscount}
          appliedCoupon={appliedCoupon}
          grandTotal={grandTotal}
          savings={savings}
          partnerCount={partnerCount}
          onOpenPolicyModal={() => setShowFabricPolicyModal(true)}
        />
      </div>

      {/* 8. Sticky Bottom Action Bar */}
      <CheckoutStickyBottomBar
        grandTotal={grandTotal}
        placingOrder={placingOrder || directPaying}
        selectedPayment={savedPaymentPref}
        minOrderShortfall={minOrderShortfall}
        minOrderValue={minOrderVal}
        onProceed={handleProceedToPayment}
        onOpenPaymentDrawer={handleOpenPaymentDrawer}
        onOpenPolicyModal={() => setShowFabricPolicyModal(true)}
      />

      {/* Pickup Address Picker Modal */}
      {showPickupPicker && (
        <AddressPickerModal
          title="Select Pickup Address"
          addresses={addresses}
          selectedId={pickupAddressId}
          onSelect={(id) => {
            setPickupAddressId(id);
            setShowPickupPicker(false);
          }}
          onAddNew={() => {
            setShowPickupPicker(false);
            navigate({ to: "/addresses" });
          }}
          onClose={() => setShowPickupPicker(false)}
        />
      )}

      {/* Delivery Address Picker Modal */}
      {showDeliveryPicker && (
        <AddressPickerModal
          title="Select Dropoff Address"
          addresses={addresses}
          selectedId={deliveryAddressId}
          onSelect={(id) => {
            setDeliveryAddressId(id);
            setShowDeliveryPicker(false);
          }}
          onAddNew={() => {
            setShowDeliveryPicker(false);
            navigate({ to: "/addresses" });
          }}
          onClose={() => setShowDeliveryPicker(false)}
        />
      )}

      {/* Contact Details Edit Modal */}
      <CheckoutContactModal
        isOpen={showContactModal}
        onClose={() => {
          pendingProceedActionRef.current = null;
          setShowContactModal(false);
        }}
        initialName={customerName}
        initialPhone={customerPhone}
        onSave={(name, phone) => {
          const cleanName = name.trim();
          const cleanPhone = normalizeIndianPhone(phone);
          setCustomerName(cleanName);
          setCustomerPhone(cleanPhone);
          void updateProfile({ name: cleanName, phone: cleanPhone }).catch(() => {});
          toast.success("Contact details updated!");

          const pending = pendingProceedActionRef.current;
          pendingProceedActionRef.current = null;
          if (pending && cleanName && cleanPhone.length === 10) {
            if (!validateCheckoutBeforePayment(pending, { name: cleanName, phone: cleanPhone })) {
              return;
            }
            if (pending === "proceed" && savedPaymentPref) {
              void executeDirectSavedPayment(savedPaymentPref);
            } else {
              setShowPaymentDrawer(true);
            }
          }
        }}
      />

      {/* Payment Options Drawer */}
      <BlinkitPaymentDrawer
        isOpen={showPaymentDrawer}
        onClose={() => setShowPaymentDrawer(false)}
        grandTotal={grandTotal}
        customerName={customerName}
        customerPhone={normalizeIndianPhone(customerPhone)}
        walletBalance={walletBalance}
        initialPreference={savedPaymentPref}
        onRememberOnlineMethod={(pref) => {
          saveRememberedPaymentMethod(pref, customerPrefKey);
          setSavedPaymentPref(readRememberedPaymentMethod(customerPrefKey));
        }}
        onPaymentSuccess={handlePaymentSuccess}
        onSelectCod={handleSelectCod}
        onPaymentModeChange={setQuotePaymentMode}
      />

      {/* Fabric Care & Loss Liability Policy Modal */}
      {showFabricPolicyModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4 cursor-pointer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowFabricPolicyModal(false);
          }}
        >
          <div className="w-full max-w-md bg-white rounded-2xl p-5 space-y-4 shadow-xl animate-in zoom-in-95 duration-200 cursor-default border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4.5 text-[#0c831f] stroke-[2]" />
                <h2 className="text-sm font-bold text-slate-900">Garment Care &amp; Loss Policy</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowFabricPolicyModal(false)}
                className="flex size-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs text-slate-600 max-h-80 overflow-y-auto pr-1">
              <div className="p-3 bg-emerald-50/70 rounded-xl border border-emerald-200/80 space-y-1">
                <p className="font-bold text-slate-900 text-xs">1. Vetted Partner Care Standards</p>
                <p className="text-[11.5px] text-slate-600 leading-relaxed">
                  Orders are processed by vetted &amp; verified local laundromat partners with separate bag tagging, color separation, crisp steam ironing, and sealed hygienic packaging.
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <p className="font-bold text-slate-900 text-xs">2. Pre-Existing Defects &amp; Stains</p>
                <p className="text-[11.5px] text-slate-600 leading-relaxed">
                  Pre-existing tears, holes, frayed stitching, or deep chemical stains cannot be reversed. Our delivery captain captures photos at doorstep intake for mutual transparency.
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <p className="font-bold text-slate-900 text-xs">3. Antique Zari &amp; Color Fastness</p>
                <p className="text-[11.5px] text-slate-600 leading-relaxed">
                  Hand-dyed artisanal silks or antique metallic embroideries without manufacturer wash-care tags are treated with maximum delicacy but carry inherent natural bleed risks.
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <p className="font-bold text-slate-900 text-xs">4. Maximum Liability Protection</p>
                <p className="text-[11.5px] text-slate-600 leading-relaxed">
                  In the rare event of verified physical loss or terminal damage caused solely during processing, reimbursement is capped up to 10x the processing charge or actual garment depreciated value as per platform terms.
                </p>
              </div>
            </div>

            <div className="pt-0.5 text-center">
              <Link
                to="/legal/$docSlug"
                params={{ docSlug: "garment-care-policy" }}
                className="text-xs font-semibold text-[#0c831f] hover:underline inline-block"
              >
                Read Official Garment Care Policy &rarr;
              </Link>
            </div>

            <button
              type="button"
              onClick={() => setShowFabricPolicyModal(false)}
              className="w-full h-11 rounded-xl bg-[#0c831f] hover:bg-[#096b18] text-white font-bold text-sm active:scale-98 transition-all cursor-pointer"
            >
              I Understand &amp; Agree
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

function AddressPickerModal({
  title,
  addresses,
  selectedId,
  onSelect,
  onClose,
  onAddNew,
}: {
  title: string;
  addresses: Address[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  onAddNew?: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4 cursor-pointer animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md bg-white rounded-2xl p-5 space-y-4 shadow-xl animate-in slide-in-from-bottom duration-200 cursor-default border border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-sm font-bold text-slate-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {addresses.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-xs font-semibold text-slate-600">No saved addresses found.</p>
            {onAddNew ? (
              <button
                type="button"
                onClick={onAddNew}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0c831f] hover:bg-[#096b18] px-4 py-2 text-xs font-bold text-white active:scale-95 cursor-pointer"
              >
                <Plus className="size-3.5 stroke-[2.5]" />
                <span>Add New Address</span>
              </button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {addresses.map((addr) => (
              <div
                key={addr.id}
                role="radio"
                aria-checked={addr.id === selectedId}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(addr.id);
                  }
                }}
                onClick={() => onSelect(addr.id)}
                className={`p-3 rounded-xl border flex items-start justify-between cursor-pointer transition-colors outline-none ${
                  addr.id === selectedId
                    ? "border-[#0c831f] bg-emerald-50/70"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900">{addr.label}</p>
                  <p className="text-xs text-slate-600 truncate mt-0.5">{addr.line}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{addr.city}</p>
                </div>
                {addr.id === selectedId ? (
                  <CheckCircle2 className="size-4 text-[#0c831f] shrink-0 mt-0.5" />
                ) : null}
              </div>
            ))}
          </div>
        )}

        {addresses.length > 0 && onAddNew ? (
          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onAddNew}
              className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#0c831f] hover:bg-emerald-50/60 active:scale-98 transition-colors cursor-pointer"
            >
              <Plus className="size-3.5 stroke-[2.5]" />
              <span>Add Another Address</span>
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
