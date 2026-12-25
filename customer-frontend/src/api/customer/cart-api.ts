/**
 * QuickPress Cart & Checkout — data layer.
 *
 * Every function is one backend endpoint, called through the shared transport:
 *
 *   GET    /api/cart/summary        — store, items, coupons, charges
 *   POST   /api/cart/items          — add item
 *   PUT    /api/cart/items/{id}     — update quantity
 *   DELETE /api/cart/items/{id}     — remove item
 *   GET    /api/cart/instructions   — care instruction chips
 *   GET    /api/offers              — coupons
 *   POST   /api/offers/{code}/apply
 *   GET    /api/addresses
 *   POST   /api/addresses
 *   GET    /api/payment-methods
 *   GET    /api/slots               — pickup days & time slots
 *   POST   /api/orders
 */

import type { AddressEntity, Order, PaymentMethodEntity, PlaceOrderPayload } from "@/shared/types";

import { apiDeleteJson, apiGetJson, apiPostJson, apiRequest } from "../core/transport";
import { readLocation } from "./location";

export const CART_API_ENDPOINTS = {
  cart: "/api/cart/summary",
  cartState: "/api/cart",

  cartItems: "/api/cart/items",
  cartItem: "/api/cart/items/{id}",
  instructions: "/api/cart/instructions",
  coupons: "/api/offers",
  couponApply: "/api/offers/{code}/apply",
  addresses: "/api/addresses",
  paymentMethods: "/api/payment-methods",
  slots: "/api/slots",
  orders: "/api/orders",
} as const;

export type CartStore = {
  id: string;
  name: string;
  image: string;
  rating: number;
  reviews: string;
  pickupEta: string;
  deliveryEta: string;
};

export type CartItem = {
  id: string;
  itemId?: string;
  serviceId?: string;
  partnerId?: string;
  partnerName?: string;
  categoryName?: string;
  name: string;
  description: string;
  price: number;
  basePrice?: number;
  discountPercent?: number;
  processingTime?: string;
  unit: string;
  qty: number;
  image: string;
  lineTotal?: number;
};

export type Coupon = {
  id: string;
  code: string;
  title: string;
  description: string;
  discount: number;
  best?: boolean;
};

export type Charges = {
  pickup: number;
  delivery: number;
  handling: number;
  gstRate: number;
  serviceGstRate?: number;
  deliveryGstRate?: number;
  discount: number;
  freeDeliveryMinOrder?: number;
  freeDeliveryDistanceBand?: string;
  minimumOrderValue?: number;
  partnerMinimumOrderValue?: number;
  partnerGstRegistrationType?: string;
  partnerType?: string;
  tumbleDryerVerified?: boolean;
};

/** Server computed pricing — never recalculated on the client. */
export type Totals = {
  count: number;
  itemsTotal: number;
  pickup: number;
  delivery: number;
  handling: number;
  gst: number;
  discount: number;
  couponDiscount: number;
  grandTotal: number;
};

export const EMPTY_TOTALS: Totals = {
  count: 0,
  itemsTotal: 0,
  pickup: 0,
  delivery: 0,
  handling: 0,
  gst: 0,
  discount: 0,
  couponDiscount: 0,
  grandTotal: 0,
};

export const EMPTY_CHARGES: Charges = {
  pickup: 0,
  delivery: 0,
  handling: 15,
  gstRate: 0.05,
  discount: 0,
};

export type CartPartnerGroup = {
  partnerId: string;
  partnerName: string;
  partnerCity?: string;
  partnerImage?: string;
  isOnline?: boolean;
  itemCount: number;
  distanceKm?: number;
  items: CartItem[];
  charges: Charges;
  totals: Totals;
};

/** GET /api/cart/summary */
export type CartData = {
  store: CartStore;
  items: CartItem[];
  coupons: Coupon[];
  charges: Charges;
  totals: Totals;
  partnerGroups?: CartPartnerGroup[];
};

/** GET /api/cart — line items plus live totals. */
export type CartStateResponse = {
  items: CartItem[];
  store: CartStore | null;
  charges: Charges;
  totals: Totals;
  partnerGroups?: CartPartnerGroup[];
};

export type Address = {
  id: string;
  label: "Home" | "Office" | "Other";
  line: string;
  city: string;
  pincode?: string;
  state?: string;
  phone: string;
  isDefault?: boolean;
  latitude?: number;
  longitude?: number;
  lat?: number;
  lng?: number;
};

export type PaymentMethod = {
  id: string;
  kind: "upi" | "credit" | "debit" | "cod" | "wallet";
  name: string;
  note: string;
};

export type SavedCard = {
  id: string;
  brand: string;
  last4: string;
  expiry: string;
};

export type PickupOption = {
  id: string;
  label: string;
  sub: string;
};

/** GET /api/cart/summary — store, items, coupons, charges and server totals. */
export async function fetchCart(couponDiscount = 0, paymentMode = "upi"): Promise<CartData> {
  const data = await apiGetJson<CartData>(CART_API_ENDPOINTS.cart, {
    params: { couponDiscount, payment_mode: paymentMode },
  });
  return {
    ...data,
    items: data.items ?? [],
    coupons: data.coupons ?? [],
    charges: data.charges ?? EMPTY_CHARGES,
    totals: data.totals ?? EMPTY_TOTALS,
    partnerGroups: data.partnerGroups ?? [],
  };
}

/** GET /api/cart — line items plus live totals (the Smart Cart source of truth). */
export async function fetchCartState(couponDiscount = 0, paymentMode = "upi"): Promise<CartStateResponse> {
  const data = await apiGetJson<CartStateResponse>(CART_API_ENDPOINTS.cartState, {
    params: { couponDiscount, payment_mode: paymentMode },
  });
  return {
    items: data.items ?? [],
    store: data.store ?? null,
    charges: data.charges ?? EMPTY_CHARGES,
    totals: data.totals ?? EMPTY_TOTALS,
    partnerGroups: data.partnerGroups ?? [],
  };
}

/** GET /api/cart/instructions */
export async function fetchInstructionChips(): Promise<string[]> {
  return apiGetJson<string[]>(CART_API_ENDPOINTS.instructions);
}

/** GET /api/slots */
export async function fetchPickupSlots(): Promise<{ days: PickupOption[]; slots: PickupOption[] }> {
  return apiGetJson<{ days: PickupOption[]; slots: PickupOption[] }>(CART_API_ENDPOINTS.slots);
}

export type CartItemPayload = {
  itemId?: string;
  id?: string;
  qty: number;
  name?: string;
  description?: string;
  price?: number;
  unit?: string;
  image?: string;
  serviceId?: string;
  partnerId?: string;
  partnerName?: string;
  categoryName?: string;
  processingTime?: string;
  discountPercent?: number;
  replace?: boolean;
};

/** POST /api/cart/items — add an item (or bump it when it is already there). */
export async function postCartItem(payload: CartItemPayload): Promise<CartItem> {
  return apiPostJson<CartItem>(CART_API_ENDPOINTS.cartItems, {
    ...payload,
    id: payload.id ?? payload.itemId,
    itemId: payload.itemId ?? payload.id,
  });
}

/** PUT /api/cart/items/{id} — returns the recomputed cart. */
export async function putCartItem(id: string, qty: number): Promise<CartStateResponse | null> {
  const result = await apiRequest<CartStateResponse | null>(
    "PUT",
    `/api/cart/items/${encodeURIComponent(id)}`,
    { body: { qty } },
  );
  return result && Array.isArray(result.items) ? result : null;
}

/** DELETE /api/cart/items/{id} — returns the recomputed cart. */
export async function deleteCartItem(id: string): Promise<CartStateResponse | null> {
  const result = await apiDeleteJson<CartStateResponse | null>(
    `/api/cart/items/${encodeURIComponent(id)}`,
  );
  return result && Array.isArray(result.items) ? result : null;
}

/** DELETE /api/cart — wipes the entire signed-in server cart atomically. */
export async function clearServerCart(): Promise<void> {
  await apiDeleteJson<CartStateResponse | null>(CART_API_ENDPOINTS.cartState);
}

/** POST /api/offers/{code}/apply */
export async function applyCoupon(
  code: string,
  context?: { cartTotal?: number; city?: string; pincode?: string; userId?: string },
): Promise<{ ok: boolean; discount: number; message?: string }> {
  const result = await apiPostJson<{ ok?: boolean; discount?: number; message?: string }>(
    `/api/offers/${encodeURIComponent(code)}/apply`,
    context ?? {},
  );
  return {
    ok: result?.ok === true,
    discount: Number(result?.discount ?? 0),
    ...(result?.message ? { message: String(result.message) } : {}),
  };
}

import { CACHE_KEYS, readStaleCache, writeCache } from "./api/cache";

const ADDRESS_LABELS: Record<AddressEntity["type"], Address["label"]> = {
  home: "Home",
  office: "Office",
  other: "Other",
};

export function toAddress(entity: AddressEntity | any): Address {
  return {
    id: entity.id || entity._id || `addr-${Math.random()}`,
    label: (entity.type && ADDRESS_LABELS[entity.type as AddressEntity["type"]]) || entity.label || "Home",
    line: [entity.houseNumber, entity.building, entity.street].filter(Boolean).join(", ") || entity.line || "",
    city: entity.city ? `${entity.area ? entity.area + ", " : ""}${entity.city} ${entity.pincode ? "• PIN " + entity.pincode : ""}`.trim() : (entity.city || ""),
    pincode: entity.pincode,
    state: entity.state,
    phone: entity.phone,
  };
}

/** Instant cache-first address reader for 0ms checkout painting */
export function readCachedAddresses(): Address[] {
  const cached = readStaleCache<any[]>(CACHE_KEYS.addresses);
  if (!cached || !Array.isArray(cached) || cached.length === 0) return [];
  return cached.map(toAddress);
}

/** GET /api/addresses */
export async function fetchAddresses(): Promise<Address[]> {
  const entities = await apiGetJson<AddressEntity[]>(CART_API_ENDPOINTS.addresses);
  if (Array.isArray(entities)) {
    writeCache(CACHE_KEYS.addresses, entities);
  }
  return entities.map(toAddress);
}

/** POST /api/addresses */
export async function postAddress(payload: unknown): Promise<{ ok: true }> {
  await apiPostJson<unknown>(CART_API_ENDPOINTS.addresses, payload);
  return { ok: true };
}

const PAYMENT_KINDS: Record<PaymentMethodEntity["kind"], PaymentMethod["kind"]> = {
  upi: "upi",
  "credit-card": "credit",
  "debit-card": "debit",
  wallet: "wallet",
  cod: "cod",
};

/** GET /api/payment-methods */
export async function fetchPaymentMethods(): Promise<{
  methods: PaymentMethod[];
  savedCards: SavedCard[];
}> {
  const entities = await apiGetJson<PaymentMethodEntity[]>(CART_API_ENDPOINTS.paymentMethods);
  return {
    methods: entities.map((entity) => ({
      id: entity.id,
      kind: PAYMENT_KINDS[entity.kind],
      name: entity.name,
      note: entity.note,
    })),
    savedCards: entities
      .filter((entity) => entity.kind === "credit-card" || entity.kind === "debit-card")
      .map((entity) => ({
        id: entity.id,
        brand: entity.name,
        last4: entity.masked.replace(/\D/g, "").slice(-4),
        expiry: entity.note.replace(/^Expires\s*/i, ""),
      })),
  };
}

/* ------------------------------------------------------------------ */
/* Lightweight client-side cart store so Cart -> Checkout stay in sync */
/* ------------------------------------------------------------------ */

export type CartState = {
  data: CartData | null;
  couponCode: string | null;
  couponDiscount: number;
  instructions: string;
};

let state: CartState = { data: null, couponCode: null, couponDiscount: 0, instructions: "" };
const listeners = new Set<() => void>();

export function getCartState() {
  return state;
}

export function setCartState(patch: Partial<CartState>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}

export function subscribeCart(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/*
 * Pricing, discount, delivery, handling and the estimated total are computed by
 * the backend (`compute_totals` in `cart_repositories.py`) and returned on every
 * cart read and mutation. The client never recalculates them.
 */

/**
 * POST /api/orders — real call through the shared transport.
 *
 * The checkout screen keeps sending its own shape; this function translates it
 * into the backend's `PlaceOrderPayload` so the endpoint contract stays stable.
 */
export type PostOrderPayload = {
  items: CartItem[];
  partnerId?: string | undefined;
  partnerName?: string | undefined;
  addressId?: string | undefined;
  address?: Address | undefined;
  deliveryAddress?: Address | undefined;
  customerName?: string | undefined;
  customerPhone?: string | undefined;
  pickup?: { day: string; slot: string; express: boolean } | undefined;
  isExpress?: boolean | undefined;
  expressFee?: number | undefined;
  surgeFee?: number | undefined;
  isSurgeWaived?: boolean | undefined;
  paymentId?: string | undefined;
  paymentMethod?: string | undefined;
  cardId?: string | null | undefined;
  instructions?: string | undefined;
  couponCode?: string | null | undefined;
  idempotencyKey?: string | undefined;
  total: number;
};

export async function postOrder(
  payload: PostOrderPayload,
): Promise<{ ok: true; orderId: string; orders?: Order[]; splitGroupId?: string | null }> {
  let address = payload.address;
  if (!address || !address.line?.trim()) {
    const addresses = await fetchAddresses().catch(() => []);
    address = addresses.find((item) => item.id === payload.addressId) ?? addresses[0];
  }

  if (!address || !address.line?.trim()) {
    throw new Error("No delivery address selected. Please add an address to place your order.");
  }

  const methodKind = payload.paymentMethod || payload.paymentId || "upi";
  const isCod = methodKind === "cod";
  const isWallet = methodKind === "wallet";
  const paymentMode: "wallet" | "cod" | "online" = isWallet ? "wallet" : isCod ? "cod" : "online";
  const paymentLabel =
    isWallet
      ? "QuickPress Wallet"
      : isCod
        ? "Cash on Delivery"
        : methodKind === "card"
          ? "Credit / Debit Card"
          : "UPI";

  const isExpressSelected = Boolean(payload.isExpress ?? payload.pickup?.express ?? false);
  const idempotencyKey = payload.idempotencyKey || `idem-ord-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const resolvedPartnerId =
    payload.partnerId ||
    getCartState().data?.items?.find((it) => it.partnerId)?.partnerId ||
    undefined;

  const res = await apiPostJson<any>(
    "/api/orders",
    {
      partnerId: resolvedPartnerId,
      serviceLabel: payload.items[0]?.name ?? "Laundry",
      idempotencyKey,
      items: payload.items.map((item) => ({
        id: item.id,
        name: item.name,
        qty: item.qty,
        price: item.price,
        ...(item.partnerId ? { partnerId: item.partnerId } : {}),
        ...(item.partnerName ? { partnerName: item.partnerName } : {}),
        ...(item.categoryName ? { categoryName: item.categoryName } : {}),
        ...(item.unit ? { unit: item.unit } : {}),
      })),
      totals: { grandTotal: payload.total },
      address: {
        label: address.label || "Home",
        line: address.line || "",
        city: address.city || readLocation()?.city || "",
        phone: payload.customerPhone || address.phone || "",
        ...(typeof (address as any).latitude === "number" ? { latitude: (address as any).latitude, lat: (address as any).latitude } : {}),
        ...(typeof (address as any).longitude === "number" ? { longitude: (address as any).longitude, lng: (address as any).longitude } : {}),
      },
      pickup: {
        date: payload.pickup?.day || "Today",
        slot: payload.pickup?.slot || (isExpressSelected ? "15-Min Express Pickup" : "15-30 mins"),
        express: isExpressSelected,
      },
      isExpress: isExpressSelected,
      expressFee: isExpressSelected ? (payload.expressFee ?? 40) : 0,
      surgeFee: payload.surgeFee || 0,
      isSurgeWaived: Boolean(payload.isSurgeWaived),
      instructions: payload.instructions || getCartState().instructions || "",
      couponCode: payload.couponCode ?? getCartState().couponCode ?? undefined,
      payment: {
        mode: paymentMode,
        label: paymentLabel,
        note: isCod ? "Pay on delivery" : isWallet ? "Paid via QuickPress Wallet" : "Paid online",
        paymentId: payload.paymentId || (isWallet ? "wallet" : isCod ? "cod" : undefined),
        gatewayPaymentId: payload.paymentId || undefined,
      },
    } as any,
    {
      headers: {
        "Idempotency-Key": idempotencyKey,
        "X-Idempotency-Key": idempotencyKey,
      },
    },
  );

  const confirmedOrder = res?.order || res;
  const orderId = res?.orderId || res?.order?.id || res?.id || res?.code;
  const allOrders: Order[] = Array.isArray(res?.orders) && res.orders.length > 0 ? res.orders : [confirmedOrder];

  if (!orderId || !confirmedOrder) {
    throw new Error("Order could not be confirmed by server. Please try again.");
  }

  try {
    sessionStorage.setItem("qp_last_order", JSON.stringify(confirmedOrder));
    for (const ord of allOrders) {
      if (!ord) continue;
      if (ord.id) localStorage.setItem(`qp_order_${ord.id}`, JSON.stringify(ord));
      if (ord.code) localStorage.setItem(`qp_order_${ord.code}`, JSON.stringify(ord));
    }
    const recentList = JSON.parse(localStorage.getItem("qp_recent_orders") || "[]");
    for (const ord of [...allOrders].reverse()) {
      if (ord) recentList.unshift(ord);
    }
    localStorage.setItem("qp_recent_orders", JSON.stringify(recentList.slice(0, 20)));
  } catch {
    /* storage full or unavailable */
  }
  return {
    ok: true,
    orderId,
    orders: allOrders,
    splitGroupId: res?.splitGroupId ?? confirmedOrder?.splitGroupId ?? null,
  };
}
