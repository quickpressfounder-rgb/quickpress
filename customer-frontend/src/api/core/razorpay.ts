/**
 * Razorpay Zomato-Style Custom Checkout SDK Engine for QuickPress Customer App.
 *
 * Execution hierarchy (zero-redirect in-app first):
 *   1. Native Android Capacitor Bridge (`NativeRazorpayCustom.submitCustomPayment` -> `com.razorpay:customui`)
 *      OR legacy `NativeRazorpay.openRazorpay`.
 *   2. Web Custom Checkout SDK (`https://checkout.razorpay.com/v1/razorpay.js`) via `createPayment()`.
 *   3. Automatic fallback to Standard Checkout (`https://checkout.razorpay.com/v1/checkout.js`)
 *      only if no method was specified or merchant Custom Checkout permission is not yet active.
 */

import { ApiError } from "./errors";
import type { RazorpayOrderResult, RazorpaySuccessPayload } from "@/shared/types/payment";

const CUSTOM_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/razorpay.js";
const STANDARD_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

/** Publishable key from client build environment (backend also provides it dynamically). */
export function envRazorpayKeyId(): string {
  const value = (import.meta.env["VITE_RAZORPAY_KEY_ID"] as string | undefined) ?? "";
  return value.trim();
}

export function razorpayMode(keyId: string): "test" | "live" | "disabled" {
  if (keyId.startsWith("rzp_live_")) return "live";
  if (keyId.startsWith("rzp_test_")) return "test";
  return "disabled";
}

type RazorpayInstance = {
  open?: () => void;
  createPayment?: (data: Record<string, unknown>) => void;
  on: (event: string, handler: (payload: unknown) => void) => void;
  close?: () => void;
};

type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;

function windowRazorpay(): RazorpayConstructor | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay ?? null;
}

let loadedMode: "custom" | "standard" | null = null;
let loaderPromise: Promise<RazorpayConstructor> | null = null;

function removeExistingRazorpayScripts(): void {
  if (typeof document === "undefined") return;
  for (const src of [CUSTOM_CHECKOUT_SRC, STANDARD_CHECKOUT_SRC]) {
    document.querySelectorAll<HTMLScriptElement>(`script[src="${src}"]`).forEach((el) => {
      try {
        el.remove();
      } catch {
        // Ignore removal failure
      }
    });
  }
  try {
    delete (window as unknown as { Razorpay?: unknown }).Razorpay;
  } catch {
    (window as unknown as { Razorpay?: unknown }).Razorpay = undefined;
  }
}

/** Lazily loads either `v1/razorpay.js` (Custom Checkout) or `v1/checkout.js` (Standard). */
function loadRazorpayScript(mode: "custom" | "standard"): Promise<RazorpayConstructor> {
  if (typeof window === "undefined") {
    return Promise.reject(new ApiError("unconfigured", "Razorpay Checkout requires a browser window."));
  }
  const existing = windowRazorpay();
  if (existing && loadedMode === mode) {
    return Promise.resolve(existing);
  }
  if (loaderPromise && loadedMode === mode) {
    return loaderPromise;
  }

  // Switching between custom (`razorpay.js`) and standard (`checkout.js`) requires clearing the shared `window.Razorpay` global.
  if (loadedMode && loadedMode !== mode) {
    removeExistingRazorpayScripts();
    loaderPromise = null;
  }

  const targetSrc = mode === "custom" ? CUSTOM_CHECKOUT_SRC : STANDARD_CHECKOUT_SRC;
  loadedMode = mode;

  loaderPromise = new Promise<RazorpayConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    script.addEventListener("load", () => {
      const ctor = windowRazorpay();
      if (ctor) {
        resolve(ctor);
      } else {
        loaderPromise = null;
        reject(new ApiError("unconfigured", "Razorpay SDK failed to initialize."));
      }
    });
    script.addEventListener("error", () => {
      loaderPromise = null;
      loadedMode = null;
      try {
        script.remove();
      } catch {
        // Ignore cleanup failure
      }
      reject(new ApiError("network", "Could not reach Razorpay CDN. Please check your connection."));
    });
    script.src = targetSrc;
    script.async = true;
    document.head.appendChild(script);
  });

  return loaderPromise;
}

/** Kept for backward callers — loads Standard Checkout script cleanly. */
export function loadRazorpayCheckout(): Promise<RazorpayConstructor> {
  return loadRazorpayScript("standard");
}

export function loadRazorpayCustomCheckout(): Promise<RazorpayConstructor> {
  return loadRazorpayScript("custom");
}

export type CheckoutProfile = {
  name?: string | undefined;
  email?: string | undefined;
  contact?: string | undefined;
};

declare global {
  interface Window {
    NativeRazorpayCustom?: {
      submitCustomPayment: (optionsJson: string) => void;
      openCheckout?: (optionsJson: string) => void;
      cancelActivePayment?: () => void;
      getInstalledUpiApps?: () => string;
    };
    NativeRazorpay?: {
      openRazorpay: (optionsJson: string) => void;
      getInstalledUpiApps?: () => string;
    };
  }
}

export type CheckoutOutcome =
  | { status: "success"; payload: RazorpaySuccessPayload }
  | { status: "failed"; reason: string; code: string }
  | { status: "dismissed"; reason: string; code: "checkout_dismissed" };

export type CheckoutCardDetails = {
  number?: string | undefined;
  expiryMonth?: string | undefined;
  expiryYear?: string | undefined;
  cvv: string;
  name?: string | undefined;
};

export type CheckoutOptions = {
  description?: string | undefined;
  profile?: CheckoutProfile | undefined;
  themeColor?: string | undefined;
  appName?: string | undefined;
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

function normalizeContact(raw?: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

function buildNativeCustomPayload(
  order: Partial<RazorpayOrderResult> & {
    orderId?: string;
    razorpayOrderId?: string;
    gatewayOrderId?: string;
    keyId?: string;
    amount?: number;
    amountInPaise?: number;
    currency?: string;
    customerId?: string | null;
    notes?: Record<string, unknown>;
  },
  options: CheckoutOptions,
  contact: string,
  email: string,
): Record<string, unknown> {
  const actualOrderId = order.gatewayOrderId || order.orderId || order.razorpayOrderId || "";
  const actualAmountPaise = order.amountInPaise ?? (order.amount ? Math.round(order.amount * 100) : 0);
  const resolvedCustomerId = options.customerId || order.customerId || undefined;

  const payload: Record<string, unknown> = {
    key: order.keyId,
    amount: actualAmountPaise,
    currency: order.currency || "INR",
    name: options.appName ?? "QuickPress",
    description: options.description ?? (order.notes?.["purpose"] as string) ?? "Laundry Order Payment",
    order_id: actualOrderId,
    contact: contact || "9999999999",
    email,
    prefill: {
      name: options.profile?.name ?? "Customer",
      email,
      contact: contact || "9999999999",
      ...(options.preferredMethod ? { method: options.preferredMethod } : {}),
      ...(options.vpa ? { vpa: options.vpa } : {}),
      ...(options.bank ? { bank: options.bank } : {}),
      ...(options.wallet ? { wallet: options.wallet } : {}),
    },
    ...(resolvedCustomerId ? { customer_id: resolvedCustomerId } : {}),
    notes: order.notes || {},
    theme: { color: options.themeColor ?? "#0c831f" },
  };

  if (options.preferredMethod === "upi") {
    payload["method"] = "upi";
    if (options.upiAppPackage) {
      payload["_[flow]"] = "intent";
      payload["upi_app_package_name"] = options.upiAppPackage;
    } else if (options.vpa) {
      payload["_[flow]"] = "collect";
      payload["vpa"] = options.vpa;
    } else {
      payload["_[flow]"] = "intent";
    }
  } else if (options.preferredMethod === "card") {
    payload["method"] = "card";
    if (options.tokenId && options.card) {
      payload["token"] = options.tokenId;
      payload["card[cvv]"] = options.card.cvv.replace(/\D/g, "");
    } else if (options.card?.number) {
      const expMonth = (options.card.expiryMonth ?? "").replace(/\D/g, "").padStart(2, "0").slice(-2);
      const expYearRaw = (options.card.expiryYear ?? "").replace(/\D/g, "");
      const expYear = expYearRaw.length === 4 ? expYearRaw.slice(-2) : expYearRaw.slice(-2);
      const safeName = (options.card.name || "").replace(/[^a-zA-Z. ]/g, "").trim();
      payload["card[number]"] = options.card.number.replace(/\D/g, "");
      payload["card[expiry_month]"] = expMonth;
      payload["card[expiry_year]"] = expYear;
      payload["card[cvv]"] = options.card.cvv.replace(/\D/g, "");
      if (safeName) {
        payload["card[name]"] = safeName;
      }
      if (options.saveCard && resolvedCustomerId) {
        payload["save"] = 1;
      }
    }
  } else if (options.preferredMethod === "netbanking") {
    payload["method"] = "netbanking";
    if (options.bank) payload["bank"] = options.bank;
  } else if (options.preferredMethod === "wallet") {
    payload["method"] = "wallet";
    if (options.wallet) payload["wallet"] = options.wallet;
  }

  return payload;
}

function buildWebCustomPaymentData(
  order: Partial<RazorpayOrderResult> & {
    orderId?: string;
    razorpayOrderId?: string;
    gatewayOrderId?: string;
    amount?: number;
    amountInPaise?: number;
    currency?: string;
    customerId?: string | null;
    notes?: Record<string, unknown>;
  },
  options: CheckoutOptions,
  contact: string,
  email: string,
): Record<string, unknown> {
  const actualOrderId = order.gatewayOrderId || order.orderId || order.razorpayOrderId || "";
  const actualAmountPaise = order.amountInPaise ?? (order.amount ? Math.round(order.amount * 100) : 0);
  const resolvedCustomerId = options.customerId || order.customerId || undefined;

  const data: Record<string, unknown> = {
    amount: actualAmountPaise,
    currency: order.currency || "INR",
    order_id: actualOrderId,
    email,
    contact: contact || "9999999999",
    notes: order.notes || {},
    ...(resolvedCustomerId ? { customer_id: resolvedCustomerId } : {}),
  };

  if (options.preferredMethod === "upi") {
    data["method"] = "upi";
    if (options.vpa) {
      data["vpa"] = options.vpa;
      data["upi"] = { flow: "collect", vpa: options.vpa };
    } else {
      data["_[flow]"] = "intent";
      data["upi"] = { flow: "intent" };
      if (options.upiAppPackage) {
        data["upi_app_package_name"] = options.upiAppPackage;
      }
    }
  } else if (options.preferredMethod === "card") {
    data["method"] = "card";
    if (options.tokenId && options.card) {
      data["token"] = options.tokenId;
      data["card"] = { cvv: options.card.cvv };
    } else if (options.card?.number) {
      const expMonth = (options.card.expiryMonth || "").replace(/\D/g, "").padStart(2, "0").slice(-2);
      const expYearRaw = (options.card.expiryYear || "").replace(/\D/g, "");
      const normalizedYear = expYearRaw.length === 4 ? expYearRaw.slice(-2) : expYearRaw.slice(-2);
      const safeName = (options.card.name || "").replace(/[^a-zA-Z. ]/g, "").trim();
      data["card"] = {
        number: options.card.number.replace(/\D/g, ""),
        expiry_month: expMonth,
        expiry_year: normalizedYear,
        cvv: options.card.cvv.replace(/\D/g, ""),
        ...(safeName ? { name: safeName } : {}),
      };
      if (options.saveCard && resolvedCustomerId) {
        data["save"] = 1;
      }
    }
  } else if (options.preferredMethod === "netbanking" && options.bank) {
    data["method"] = "netbanking";
    data["bank"] = options.bank;
  } else if (options.preferredMethod === "wallet" && options.wallet) {
    data["method"] = "wallet";
    data["wallet"] = options.wallet;
  }

  return data;
}

function shouldFallbackToStandard(reason: string, code: string, preferredMethod?: string): boolean {
  const txt = `${code} ${reason}`.toLowerCase();
  if (
    preferredMethod === "card" &&
    !txt.includes("invalid card") &&
    !txt.includes("expired") &&
    !txt.includes("incorrect cvv") &&
    !txt.includes("insufficient") &&
    !txt.includes("cancel")
  ) {
    return true;
  }
  return (
    txt.includes("custom checkout") ||
    txt.includes("not enabled") ||
    txt.includes("not allowed") ||
    txt.includes("not supported") ||
    txt.includes("unauthorized") ||
    txt.includes("access denied") ||
    txt.includes("permission") ||
    txt.includes("bad_request") ||
    txt.includes("s2s") ||
    txt.includes("pci") ||
    txt.includes("unsupported method") ||
    txt.includes("createpayment is not a function")
  );
}

function sanitizeStandardPayload(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = { ...raw };
  delete clean["card[number]"];
  delete clean["card[expiry_month]"];
  delete clean["card[expiry_year]"];
  delete clean["card[cvv]"];
  delete clean["card[name]"];
  delete clean["card"];
  delete clean["token"];
  delete clean["method"];
  delete clean["_[flow]"];
  delete clean["upi_app_package_name"];
  delete clean["vpa"];
  delete clean["bank"];
  delete clean["wallet"];
  return clean;
}

function parseNativeSuccessDetail(
  detail: { code?: number; message?: string; data?: string | Record<string, unknown> } | undefined,
  fallbackOrderId: string,
): RazorpaySuccessPayload {
  const rawData = detail?.data;
  let parsed: Record<string, unknown> = {};
  if (typeof rawData === "string") {
    try {
      parsed = JSON.parse(rawData || "{}") as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  } else if (rawData && typeof rawData === "object") {
    parsed = rawData;
  }

  const paymentId = String(
    parsed["razorpay_payment_id"] ||
      parsed["payment_id"] ||
      (typeof detail?.message === "string" && detail.message !== "success" ? detail.message : "") ||
      "",
  );
  const orderId = String(parsed["razorpay_order_id"] || parsed["order_id"] || fallbackOrderId);
  const signature = String(parsed["razorpay_signature"] || parsed["signature"] || "");

  return {
    razorpay_payment_id: paymentId,
    razorpay_order_id: orderId,
    razorpay_signature: signature,
  };
}

function invokeNativeBridge(
  payload: Record<string, unknown>,
  fallbackOrderId: string,
): Promise<CheckoutOutcome> {
  return new Promise<CheckoutOutcome>((resolve) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener("razorpay:success", handleSuccess as EventListener);
      window.removeEventListener("razorpay:error", handleError as EventListener);
    };
    const finish = (outcome: CheckoutOutcome) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(outcome);
    };

    const handleSuccess = (
      evt: CustomEvent<{ code: number; message: string; data: string | Record<string, unknown> }>,
    ) => {
      finish({
        status: "success",
        payload: parseNativeSuccessDetail(evt.detail, fallbackOrderId),
      });
    };

    const handleError = (evt: CustomEvent<{ code: number; message: string }>) => {
      const code = Number(evt.detail?.code ?? -1);
      const rawMsg = evt.detail?.message || "";
      let friendlyReason = rawMsg;
      try {
        if (rawMsg.startsWith("{") && rawMsg.endsWith("}")) {
          const parsed = JSON.parse(rawMsg) as { error?: { description?: string } };
          if (parsed?.error?.description) {
            friendlyReason = parsed.error.description;
          }
        }
      } catch {
        // Use raw message
      }

      if (code === 0) {
        finish({
          status: "dismissed",
          reason: friendlyReason || "Payment window was closed.",
          code: "checkout_dismissed",
        });
      } else if (code === 2) {
        finish({
          status: "failed",
          reason: "Internet connection was lost during payment. Please check your data connection and retry.",
          code: "network_error",
        });
      } else {
        finish({
          status: "failed",
          reason: friendlyReason || "Payment failed at Razorpay gateway.",
          code: String(code || "payment_failed"),
        });
      }
    };

    window.addEventListener("razorpay:success", handleSuccess as EventListener);
    window.addEventListener("razorpay:error", handleError as EventListener);

    if (window.NativeRazorpayCustom && typeof window.NativeRazorpayCustom.submitCustomPayment === "function") {
      window.NativeRazorpayCustom.submitCustomPayment(JSON.stringify(payload));
    } else {
      window.NativeRazorpay!.openRazorpay(JSON.stringify(payload));
    }
  });
}

async function openStandardWebCheckout(
  payload: Record<string, unknown>,
): Promise<CheckoutOutcome> {
  const Razorpay = await loadRazorpayScript("standard");
  return new Promise<CheckoutOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: CheckoutOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    const instance = new Razorpay({
      ...sanitizeStandardPayload(payload),
      modal: {
        ondismiss: () =>
          finish({
            status: "dismissed",
            reason: "Payment window was closed before completion.",
            code: "checkout_dismissed",
          }),
      },
      handler: (response: RazorpaySuccessPayload) => finish({ status: "success", payload: response }),
    } as Record<string, unknown>);

    instance.on("payment.failed", (raw) => {
      const error = (raw as { error?: { description?: string; code?: string } }).error;
      finish({
        status: "failed",
        reason: error?.description ?? "Payment failed at Razorpay gateway.",
        code: error?.code ?? "payment_failed",
      });
    });

    if (typeof instance.open === "function") {
      instance.open();
    } else {
      finish({ status: "failed", reason: "Razorpay Checkout open() unavailable.", code: "sdk_error" });
    }
  });
}

/**
 * Initiates a Zomato-style no-redirect Razorpay Custom Checkout payment when possible,
 * routing automatically to Android Native CustomUI (`com.razorpay:customui`) or Web `razorpay.js`
 * (`createPayment()`), with safe fallback to Standard Checkout if needed.
 */
export async function openRazorpayCheckout(
  order: Partial<RazorpayOrderResult> & {
    orderId?: string;
    razorpayOrderId?: string;
    gatewayOrderId?: string;
    keyId?: string;
    amount?: number;
    amountInPaise?: number;
    currency?: string;
    customerId?: string | null;
    notes?: Record<string, any>;
  },
  options: CheckoutOptions = {},
): Promise<CheckoutOutcome> {
  const keyId = (order.keyId || envRazorpayKeyId() || "").trim();
  const actualOrderId = order.gatewayOrderId || order.orderId || order.razorpayOrderId || "";
  if (!keyId) {
    throw new ApiError("unconfigured", "Razorpay Key ID is missing.");
  }
  if (!actualOrderId) {
    throw new ApiError("validation", "No Razorpay order ID found to pay for.");
  }

  const contact = normalizeContact(options.profile?.contact);
  const email = (options.profile?.email || "").trim() || `${contact || "customer"}@customers.withquickpress.com`;

  const nativePayload = buildNativeCustomPayload(
    { ...order, keyId },
    options,
    contact,
    email,
  );

  // 1. Capacitor Android APK: use `NativeRazorpayCustom` (`com.razorpay:customui`) or legacy `NativeRazorpay`
  if (
    typeof window !== "undefined" &&
    ((window.NativeRazorpayCustom && typeof window.NativeRazorpayCustom.submitCustomPayment === "function") ||
      (window.NativeRazorpay && typeof window.NativeRazorpay.openRazorpay === "function"))
  ) {
    return invokeNativeBridge(nativePayload, actualOrderId);
  }

  // 2. Web / mWeb / iOS: prefer headless Custom Checkout (`razorpay.js` `createPayment`) when method details exist
  const canTryCustomWeb = Boolean(
    options.preferredMethod &&
      (options.preferredMethod !== "card" || options.tokenId || options.card?.number),
  );

  if (canTryCustomWeb) {
    try {
      const RazorpayCustom = await loadRazorpayScript("custom");
      const customData = buildWebCustomPaymentData(order, options, contact, email);

      const outcome = await new Promise<CheckoutOutcome>((resolve) => {
        let settled = false;
        const finish = (res: CheckoutOutcome) => {
          if (settled) return;
          settled = true;
          resolve(res);
        };

        const instance = new RazorpayCustom({
          key: keyId,
          order_id: actualOrderId,
          theme: { color: options.themeColor ?? "#0c831f" },
        });

        if (typeof instance.createPayment !== "function") {
          finish({
            status: "failed",
            reason: "createPayment is not a function",
            code: "custom_unavailable",
          });
          return;
        }

        instance.on("payment.success", (response) => {
          finish({
            status: "success",
            payload: response as RazorpaySuccessPayload,
          });
        });

        instance.on("payment.error", (raw) => {
          const errObj = (raw as { error?: { description?: string; reason?: string; code?: string } }).error;
          finish({
            status: "failed",
            reason: errObj?.description || errObj?.reason || "Payment failed at Razorpay gateway.",
            code: errObj?.code || "payment_failed",
          });
        });

        try {
          instance.createPayment(customData);
        } catch (invokeErr) {
          const msg = invokeErr instanceof Error ? invokeErr.message : "Failed to submit payment";
          finish({ status: "failed", reason: msg, code: "custom_invoke_error" });
        }
      });

      if (
        outcome.status === "failed" &&
        shouldFallbackToStandard(outcome.reason, outcome.code, options.preferredMethod)
      ) {
        return openStandardWebCheckout(nativePayload);
      }
      return outcome;
    } catch {
      return openStandardWebCheckout(nativePayload);
    }
  }

  // 3. Fallback when caller opens checkout without pre-selected method
  return openStandardWebCheckout(nativePayload);
}
