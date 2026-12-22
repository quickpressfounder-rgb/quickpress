/**
 * Razorpay Zomato-Style Custom Checkout SDK Engine for QuickPress Partner Portal.
 *
 * Uses Native Android CustomUI (`window.NativeRazorpayCustom.submitCustomPayment`)
 * on Capacitor APKs and Web Custom Checkout (`v1/razorpay.js`) on browser,
 * with automatic fallback to Standard Checkout (`v1/checkout.js`).
 */

import { ApiError } from "./errors";
import type { RazorpayOrderResult, RazorpaySuccessPayload } from "@/shared/types/payment";

const CUSTOM_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/razorpay.js";
const STANDARD_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

/** Publishable key from the build environment (optional — backend also serves it). */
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
        // Ignore
      }
    });
  }
  try {
    delete (window as unknown as { Razorpay?: unknown }).Razorpay;
  } catch {
    (window as unknown as { Razorpay?: unknown }).Razorpay = undefined;
  }
}

function loadRazorpayScript(mode: "custom" | "standard"): Promise<RazorpayConstructor> {
  if (typeof window === "undefined") {
    return Promise.reject(new ApiError("unconfigured", "Razorpay Checkout needs a browser."));
  }
  const existing = windowRazorpay();
  if (existing && loadedMode === mode) return Promise.resolve(existing);
  if (loaderPromise && loadedMode === mode) return loaderPromise;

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
      if (ctor) resolve(ctor);
      else {
        loaderPromise = null;
        reject(new ApiError("unconfigured", "Razorpay Checkout failed to initialise."));
      }
    });
    script.addEventListener("error", () => {
      loaderPromise = null;
      loadedMode = null;
      try {
        script.remove();
      } catch {
        // Ignore
      }
      reject(new ApiError("network", "Could not reach Razorpay. Check your connection."));
    });
    script.src = targetSrc;
    script.async = true;
    document.head.appendChild(script);
  });
  return loaderPromise;
}

export function loadRazorpayCheckout(): Promise<RazorpayConstructor> {
  return loadRazorpayScript("standard");
}

export type CheckoutProfile = {
  name?: string;
  email?: string;
  contact?: string;
};

export type CheckoutOutcome =
  | { status: "success"; payload: RazorpaySuccessPayload }
  | { status: "failed"; reason: string; code: string }
  | { status: "dismissed"; reason: string; code: "checkout_dismissed" };

export type CheckoutOptions = {
  description?: string;
  profile?: CheckoutProfile;
  themeColor?: string;
  appName?: string;
  preferredMethod?: "upi" | "card" | "netbanking" | "wallet";
  upiAppPackage?: string;
  vpa?: string;
  bank?: string;
  wallet?: string;
};

declare global {
  interface Window {
    NativeRazorpayCustom?: {
      submitCustomPayment: (optionsJson: string) => void;
      getInstalledUpiApps?: () => string;
    };
    NativeRazorpay?: {
      openRazorpay: (optionsJson: string) => void;
      getInstalledUpiApps?: () => string;
    };
  }
}

function normalizeContact(raw?: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

export async function openRazorpayCheckout(
  order: Partial<RazorpayOrderResult> & {
    orderId?: string;
    razorpayOrderId?: string;
    gatewayOrderId?: string;
    keyId?: string;
    amount?: number;
    amountInPaise?: number;
    currency?: string;
    notes?: Record<string, any>;
  },
  options: CheckoutOptions = {},
): Promise<CheckoutOutcome> {
  const actualKeyId = (order.keyId || envRazorpayKeyId() || "").trim();
  const actualOrderId = order.gatewayOrderId || order.orderId || order.razorpayOrderId || "";
  const actualAmountPaise =
    order.amountInPaise ?? (order.amount ? Math.round(order.amount * 100) : 0);

  if (!actualKeyId) {
    throw new ApiError("unconfigured", "Razorpay is not configured for this environment.");
  }
  if (!actualOrderId) {
    throw new ApiError("validation", "No Razorpay order to pay for.");
  }

  const contact = normalizeContact(options.profile?.contact) || "9999999999";
  const email = (options.profile?.email || "").trim() || `${contact}@partners.withquickpress.com`;

  const payload: Record<string, unknown> = {
    key: actualKeyId,
    amount: actualAmountPaise,
    currency: order.currency || "INR",
    name: options.appName ?? "QuickPress Partner",
    description: options.description ?? order.notes?.["purpose"] ?? "Order payment",
    order_id: actualOrderId,
    contact,
    email,
    prefill: {
      name: options.profile?.name ?? "Partner",
      email,
      contact,
      ...(options.preferredMethod ? { method: options.preferredMethod } : {}),
    },
    notes: order.notes || {},
    theme: { color: options.themeColor ?? "#00C853" },
  };

  if (options.preferredMethod === "upi") {
    payload["method"] = "upi";
    if (options.upiAppPackage) {
      payload["_[flow]"] = "intent";
      payload["upi_app_package_name"] = options.upiAppPackage;
    } else if (options.vpa) {
      payload["_[flow]"] = "collect";
      payload["vpa"] = options.vpa;
    }
  } else if (options.preferredMethod === "netbanking" && options.bank) {
    payload["method"] = "netbanking";
    payload["bank"] = options.bank;
  } else if (options.preferredMethod === "wallet" && options.wallet) {
    payload["method"] = "wallet";
    payload["wallet"] = options.wallet;
  }

  if (
    typeof window !== "undefined" &&
    ((window.NativeRazorpayCustom && typeof window.NativeRazorpayCustom.submitCustomPayment === "function") ||
      (window.NativeRazorpay && typeof window.NativeRazorpay.openRazorpay === "function"))
  ) {
    return new Promise<CheckoutOutcome>((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener("razorpay:success", onSuccess as EventListener);
        window.removeEventListener("razorpay:error", onError as EventListener);
      };
      const finish = (outcome: CheckoutOutcome) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(outcome);
      };
      const onSuccess = (evt: CustomEvent<{ data?: string | Record<string, unknown>; message?: string }>) => {
        let parsed: Record<string, unknown> = {};
        if (typeof evt.detail?.data === "string") {
          try {
            parsed = JSON.parse(evt.detail.data || "{}") as Record<string, unknown>;
          } catch {
            parsed = {};
          }
        } else if (evt.detail?.data && typeof evt.detail.data === "object") {
          parsed = evt.detail.data;
        }
        finish({
          status: "success",
          payload: {
            razorpay_payment_id: String(parsed["razorpay_payment_id"] || evt.detail?.message || ""),
            razorpay_order_id: String(parsed["razorpay_order_id"] || actualOrderId),
            razorpay_signature: String(parsed["razorpay_signature"] || ""),
          },
        });
      };
      const onError = (evt: CustomEvent<{ code?: number; message?: string }>) => {
        const code = Number(evt.detail?.code ?? -1);
        const msg = evt.detail?.message || "Payment failed at the gateway.";
        if (code === 0) {
          finish({ status: "dismissed", reason: "Payment window closed before completion.", code: "checkout_dismissed" });
        } else {
          finish({ status: "failed", reason: msg, code: String(code || "payment_failed") });
        }
      };
      window.addEventListener("razorpay:success", onSuccess as EventListener);
      window.addEventListener("razorpay:error", onError as EventListener);
      if (window.NativeRazorpayCustom && typeof window.NativeRazorpayCustom.submitCustomPayment === "function") {
        window.NativeRazorpayCustom.submitCustomPayment(JSON.stringify(payload));
      } else {
        window.NativeRazorpay!.openRazorpay(JSON.stringify(payload));
      }
    });
  }

  const runStandardWeb = async (): Promise<CheckoutOutcome> => {
    const Razorpay = await loadRazorpayScript("standard");
    return new Promise<CheckoutOutcome>((resolve) => {
      let settled = false;
      const finish = (outcome: CheckoutOutcome) => {
        if (settled) return;
        settled = true;
        resolve(outcome);
      };
      const instance = new Razorpay({
        ...payload,
        modal: {
          ondismiss: () =>
            finish({
              status: "dismissed",
              reason: "Payment window closed before completion.",
              code: "checkout_dismissed",
            }),
        },
        handler: (response: RazorpaySuccessPayload) => finish({ status: "success", payload: response }),
      } as Record<string, unknown>);
      instance.on("payment.failed", (raw) => {
        const error = (raw as { error?: { description?: string; code?: string } }).error;
        finish({
          status: "failed",
          reason: error?.description ?? "Payment failed at the gateway.",
          code: error?.code ?? "payment_failed",
        });
      });
      instance.open?.();
    });
  };

  if (options.preferredMethod) {
    try {
      const RazorpayCustom = await loadRazorpayScript("custom");
      const customData: Record<string, unknown> = {
        amount: actualAmountPaise,
        currency: order.currency || "INR",
        order_id: actualOrderId,
        email,
        contact,
        notes: order.notes || {},
        method: options.preferredMethod,
      };
      if (options.preferredMethod === "upi" && options.vpa) {
        customData["vpa"] = options.vpa;
        customData["upi"] = { flow: "collect", vpa: options.vpa };
      } else if (options.preferredMethod === "netbanking" && options.bank) {
        customData["bank"] = options.bank;
      } else if (options.preferredMethod === "wallet" && options.wallet) {
        customData["wallet"] = options.wallet;
      }

      const customOutcome = await new Promise<CheckoutOutcome>((resolve) => {
        let settled = false;
        const finish = (outcome: CheckoutOutcome) => {
          if (settled) return;
          settled = true;
          resolve(outcome);
        };
        const rzp = new RazorpayCustom({
          key: actualKeyId,
          order_id: actualOrderId,
          theme: { color: options.themeColor ?? "#00C853" },
        });
        if (typeof rzp.createPayment !== "function") {
          finish({ status: "failed", reason: "createPayment is not a function", code: "custom_unavailable" });
          return;
        }
        rzp.on("payment.success", (res) => finish({ status: "success", payload: res as RazorpaySuccessPayload }));
        rzp.on("payment.error", (raw) => {
          const err = (raw as { error?: { description?: string; reason?: string; code?: string } }).error;
          finish({
            status: "failed",
            reason: err?.description || err?.reason || "Payment failed at the gateway.",
            code: err?.code || "payment_failed",
          });
        });
        rzp.createPayment(customData);
      });

      if (customOutcome.status === "failed") {
        const msg = `${customOutcome.code} ${customOutcome.reason}`.toLowerCase();
        if (msg.includes("custom") || msg.includes("not enabled") || msg.includes("not allowed") || msg.includes("createpayment")) {
          return runStandardWeb();
        }
      }
      return customOutcome;
    } catch {
      return runStandardWeb();
    }
  }

  return runStandardWeb();
}
