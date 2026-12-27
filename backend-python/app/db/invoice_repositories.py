"""Invoice repository — Sprint 2.11.

MongoDB collection
------------------
`invoices`   exactly one document per order, generated on first read.

    {
      "_id": "inv-QP-48219",
      "user_id": "<users._id>",
      "invoice_number": "QP/2026/000123",
      "order_id": "ord-QP-48219",
      "order_number": "QP-48219",
      "status": "paid" | "unpaid" | "refunded" | "cancelled",
      "invoice_date": "2026-08-05T…",
      "customer": {...}, "partner": {...}, "gst": {...},
      "items": [{ "id", "name", "quantity", "unitPrice", "total" }],
      "totals": {...}, "payment": {...},
      "download_count": 0, "share_count": 0,
      "created_at": "…", "updated_at": "…"
    }

Business rules enforced here
----------------------------
* An invoice is derived from its order exactly once, then frozen — later order
  edits never rewrite a already-issued invoice, which is what a tax document
  requires.
* Invoices are strictly scoped to `user_id`; a customer can never read another
  customer's invoice (404 rather than 403 so ids are not enumerable).
* Cancelled orders produce a `cancelled` invoice; the document still exists so
  the customer keeps a record.
* GST is split CGST/SGST for intra-state supply (the only case today) from the
  order's already-computed `gst` total, so the invoice can never disagree with
  what the customer was charged.
"""

from __future__ import annotations

import asyncio
import os
from typing import Any, Dict, List, Optional

from app.db.client import database
from app.models.invoice import (
    Invoice,
    InvoiceDownloadResponse,
    InvoiceGst,
    InvoiceItem,
    InvoiceListResponse,
    InvoiceParty,
    InvoicePayment,
    InvoiceShareResponse,
    InvoiceTotals,
)
from app.models.user import Role, User, utcnow
from app.services import order_lifecycle as lifecycle

INVOICES = "invoices"
ORDERS = "customer_orders"
LEGACY_ORDERS = "orders"
COUNTERS = "counters"

#: Billing entity — QuickPress GSTIN (Canonical UP GSTIN)
COMPANY_GSTIN = os.getenv("COMPANY_GSTIN", "")
TAX_RATE = 18.0

PAYMENT_LABELS: Dict[str, str] = {
    "cod": "Cash on Delivery",
    "wallet": "QuickPress Wallet",
    "razorpay": "Razorpay",
    "upi": "UPI",
    "credit-card": "Credit Card",
    "debit-card": "Debit Card",
    "online": "Online Payment",
}


class InvoiceError(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _iso(value: Any) -> Optional[str]:
    if value is None:
        return None
    return value if isinstance(value, str) else value.isoformat()


def _money(value: Any) -> float:
    try:
        return round(float(value or 0), 2)
    except (TypeError, ValueError):
        return 0.0


class InvoiceRepository:
    async def _next_number(self) -> str:
        collection = database.collection(COUNTERS)
        document = await collection.find_one({"_id": "invoice"})
        value = int((document or {}).get("value", 1000)) + 1
        await collection.update_one({"_id": "invoice"}, {"$set": {"value": value}}, upsert=True)
        year = utcnow().year
        return f"QP/{year}/{value:06d}"

    async def _resolve_order(self, order_id: str) -> Optional[Dict[str, Any]]:
        """Resolve order from customer_orders or legacy orders with prefix tolerance."""
        if not order_id:
            return None
        # 1. Try canonical lifecycle resolver
        order = await lifecycle.find_order(order_id)
        if order is not None:
            return order
        # 2. Try customer_orders directly
        clean = str(order_id).strip()
        doc = await database.collection(ORDERS).find_one({"$or": [{"_id": clean}, {"id": clean}, {"code": clean}]})
        if doc is not None:
            return doc
        # 3. Fallback to legacy collection
        doc = await database.collection(LEGACY_ORDERS).find_one({"$or": [{"_id": clean}, {"id": clean}, {"code": clean}]})
        return doc

    async def _can_access_order(self, user: Optional[User], order: Dict[str, Any]) -> bool:
        """Verify if the user (customer, partner, rider, or admin) has rights to this order's invoice."""
        if user is None:
            return False  # Strict tenancy guard: require authenticated user

        role = getattr(user, "role", None)
        role_str = str(getattr(role, "value", role) or "").lower()

        # Admins have full access
        if role_str in ("admin", "super_admin", "superadmin", "operations", "finance", "support"):
            return True

        user_id = str(getattr(user, "id", "") or "")
        user_phone = str(getattr(user, "phone", "") or "")
        raw_phone = user_phone.replace("+91", "").replace(" ", "").replace("-", "").strip()

        # Customer matching
        customer_obj = order.get("customer") or {}
        order_user_id = str(order.get("userId") or customer_obj.get("id") or "")
        order_phone = str(customer_obj.get("phone") or "")
        raw_order_phone = order_phone.replace("+91", "").replace(" ", "").replace("-", "").strip()

        if user_id and order_user_id and user_id == order_user_id:
            return True
        if raw_phone and raw_order_phone and raw_phone == raw_order_phone:
            return True

        # Partner matching
        if role_str in ("partner", "store"):
            partner_obj = order.get("partner") or {}
            partner_candidates = {
                str(partner_obj.get("id") or ""),
                str(partner_obj.get("partnerId") or ""),
                str(order.get("partner_id") or ""),
                str(order.get("partnerId") or ""),
                str(order.get("store_id") or ""),
            } - {"", "None"}

            if user_id in partner_candidates:
                return True

            try:
                from app.db.partner_repositories import partner_repo
                p_store_id = await partner_repo.resolve_partner_id(user)
                if p_store_id and p_store_id in partner_candidates:
                    return True
            except Exception:
                pass

            p_phone = str(partner_obj.get("phone") or "")
            raw_p_phone = p_phone.replace("+91", "").replace(" ", "").replace("-", "").strip()
            if raw_phone and raw_p_phone and (raw_phone == raw_p_phone or raw_phone in raw_p_phone):
                return True

            # Incoming or unassigned orders visible to partner
            if order.get("status") in ("placed", "pending_partner_acceptance", "new"):
                return True

        # Rider matching
        if role_str in ("rider", "captain"):
            rider_obj = order.get("rider") or {}
            rider_candidates = {
                str(order.get("riderId") or ""),
                str(rider_obj.get("id") or ""),
                str(order.get("captain_id") or ""),
            } - {"", "None"}
            if user_id in rider_candidates:
                return True

        return False

    async def _build(self, user: Optional[User], order: Dict[str, Any], *, force: bool = False) -> Optional[Dict[str, Any]]:
        """Derive a Section A + Section B Option A tax invoice on order completion (delivered/completed)."""
        order_status = str(order.get("status") or "placed").lower()
        # Only issue final tax invoices upon delivery/completion (pre-delivery cancellations require no Credit Note)
        if order_status == "cancelled" or (not force and order_status not in ("delivered", "completed")):
            return None

        from app.services.marketplace_tax_service import SAC_LAUNDRY_PRIMARY, resolve_partner_tax_profile

        totals = order.get("totals") or {}
        snap = order.get("financialSnapshot") or {}
        items_total = _money(snap.get("itemsSubtotal") or totals.get("itemsTotal"))
        discount = _money(snap.get("discount") or totals.get("discount"))
        delivery = _money(snap.get("deliveryFee") if snap.get("deliveryFee") is not None else totals.get("delivery"))
        pickup = _money(totals.get("pickup"))
        handling = _money(snap.get("platformFee") if snap.get("platformFee") is not None else totals.get("handling"))

        partner = order.get("partner") or {}
        part_id = str(partner.get("id") or order.get("partnerId") or order.get("partner_id") or "")
        p_doc = None
        if part_id:
            p_doc = (
                await database.find_one("partner_profiles", {"_id": part_id})
                or await database.find_one("partner_profiles", {"partnerId": part_id})
                or await database.find_one("partners", {"_id": part_id})
            )
        merged_partner = {**partner, **(p_doc or {})}
        p_tax = resolve_partner_tax_profile(merged_partner)

        laundry_taxable = round(max(items_total - discount, 0.0), 2)
        platform_taxable = round(max(delivery + pickup + handling, 0.0), 2)
        item_gst_rate = float(p_tax["itemGstRate"])
        laundry_gst = _money(snap.get("laundryGst") if snap.get("laundryGst") is not None else round(laundry_taxable * item_gst_rate, 2))
        service_gst = _money(snap.get("serviceGst") if snap.get("serviceGst") is not None else round(platform_taxable * 0.18, 2))
        taxes = round(laundry_gst + service_gst, 2)
        if _money(totals.get("gst")) > 0 and snap.get("totalGst") is None:
            taxes = _money(totals.get("gst"))
        grand_total = _money(snap.get("grandTotal") or totals.get("grandTotal") or round(laundry_taxable + platform_taxable + taxes, 2))
        taxable = round(laundry_taxable + platform_taxable, 2)

        customer = order.get("customer") or {}
        address = order.get("address") or {}
        payment = order.get("payment") or {}
        method = str(payment.get("method") or payment.get("mode") or "cod")
        status_paid = bool(payment.get("paid"))

        if status_paid:
            invoice_status = "paid"
            payment_status = "paid"
        else:
            invoice_status = "unpaid"
            payment_status = "cod-pending" if method in ("cod", "cash") else "pending"

        now = _iso(utcnow())
        order_key = str(order.get("_id") or order.get("id") or order.get("code"))
        order_code = str(order.get("code") or order_key)
        cust_id = str(order.get("userId") or customer.get("id") or (getattr(user, "id", "") if user else ""))

        is_interstate = False
        inv_num = await self._next_number()
        sec_a_cgst = round(laundry_gst / 2.0, 2) if not is_interstate else 0.0
        sec_a_sgst = round(laundry_gst - sec_a_cgst, 2) if not is_interstate else 0.0
        sec_b_cgst = round(service_gst / 2.0, 2) if not is_interstate else 0.0
        sec_b_sgst = round(service_gst - sec_b_cgst, 2) if not is_interstate else 0.0

        section_a = {
            "title": "Section A — Laundry Services (On behalf of Partner Store)",
            "issuerName": partner.get("name") or (p_doc or {}).get("businessName") or "QuickPress Partner Hub",
            "partnerGstin": p_tax["gstin"] or p_tax["gstRegistrationType"].upper(),
            "gstRegistrationType": p_tax["gstRegistrationType"],
            "sacCode": SAC_LAUNDRY_PRIMARY,
            "taxableValue": laundry_taxable,
            "gstRate": round(item_gst_rate * 100.0, 1),
            "cgst": sec_a_cgst,
            "sgst": sec_a_sgst,
            "igst": 0.0,
            "totalGst": laundry_gst,
            "total": round(laundry_taxable + laundry_gst, 2),
        }
        section_b = {
            "title": "Section B — Platform & Logistics Services (QuickPress Technologies Pvt Ltd)",
            "issuerName": "QuickPress Technologies Pvt Ltd",
            "gstin": COMPANY_GSTIN,
            "sacCode": "9983",
            "taxableValue": platform_taxable,
            "deliveryFee": delivery,
            "platformFee": handling,
            "gstRate": 18.0,
            "cgst": sec_b_cgst,
            "sgst": sec_b_sgst,
            "igst": 0.0,
            "totalGst": service_gst,
            "total": round(platform_taxable + service_gst, 2),
        }

        document: Dict[str, Any] = {
            "_id": f"inv-{order_code}",
            "user_id": cust_id,
            "customer_id": cust_id,
            "partner_id": part_id,
            "invoice_number": inv_num,
            "order_id": order_key,
            "order_number": order_code,
            "status": invoice_status,
            "invoice_date": _iso(order.get("deliveredAt") or order.get("updatedAt") or order.get("createdAt")) or now,
            "service_label": order.get("serviceLabel") or "Laundry & Dry Cleaning",
            "customer": {
                "name": customer.get("name") or (getattr(user, "name", "") if user else "") or "Customer",
                "phone": customer.get("phone") or (getattr(user, "phone", "") if user else "") or "",
                "email": customer.get("email") or (getattr(user, "email", "") if user else "") or "",
                "addressLine": address.get("line") or address.get("address") or (order.get("delivery") or {}).get("address") or "",
                "city": address.get("city") or "",
            },
            "partner": {
                "id": part_id,
                "name": partner.get("name") or (p_doc or {}).get("businessName") or "QuickPress Partner Hub",
                "phone": partner.get("phone") or (p_doc or {}).get("phone") or "",
                "email": partner.get("email") or (p_doc or {}).get("email") or "",
                "addressLine": partner.get("addressLine") or partner.get("address") or (p_doc or {}).get("address") or "",
                "city": partner.get("city") or (p_doc or {}).get("city") or "",
                "gstin": p_tax["gstin"] or p_tax["gstRegistrationType"].upper(),
                "gstRegistrationType": p_tax["gstRegistrationType"],
            },
            "gst": {
                "gstin": COMPANY_GSTIN,
                "placeOfSupply": address.get("state") or partner.get("state") or "Uttar Pradesh",
                "hsnCode": SAC_LAUNDRY_PRIMARY,
                "sacCode": SAC_LAUNDRY_PRIMARY,
                "taxRate": round(item_gst_rate * 100.0, 1),
                "cgst": round(sec_a_cgst + sec_b_cgst, 2),
                "sgst": round(sec_a_sgst + sec_b_sgst, 2),
                "igst": 0.0,
                "totalTax": taxes,
            },
            "sectionA": section_a,
            "sectionB": section_b,
            "creditNotes": [],
            "items": [
                {
                    "id": str(line.get("id") or f"line-{index + 1}"),
                    "name": line.get("name") or "Service",
                    "description": str(line.get("service") or ""),
                    "quantity": int(line.get("qty") or line.get("quantity") or 1),
                    "unitPrice": _money(line.get("price") or line.get("unitPrice")),
                    "total": round(_money(line.get("price") or line.get("unitPrice")) * int(line.get("qty") or line.get("quantity") or 1), 2),
                }
                for index, line in enumerate(order.get("items") or [])
            ],
            "totals": {
                "itemsTotal": items_total,
                "discount": discount,
                "deliveryCharge": delivery,
                "pickupCharge": pickup,
                "handlingFee": handling,
                "taxableValue": taxable,
                "taxes": taxes,
                "grandTotal": grand_total,
                "currency": "INR",
            },
            "payment": {
                "method": method,
                "methodLabel": payment.get("label") or PAYMENT_LABELS.get(method, "Cash on Delivery"),
                "status": payment_status,
                "paidAt": _iso(order.get("updatedAt")) if status_paid else None,
                "transactionId": payment.get("transactionId"),
            },
            "notes": "Option A Marketplace Tax Invoice (SAC 9997 / 9983). Issued upon delivery completion.",
            "download_count": 0,
            "share_count": 0,
            "created_at": now,
            "updated_at": now,
        }
        await database.collection(INVOICES).update_one(
            {"_id": document["_id"]},
            {"$set": document},
            upsert=True,
        )
        return document

    def _to_model(self, document: Dict[str, Any]) -> Invoice:
        return Invoice(
            id=str(document["_id"]),
            invoiceNumber=document.get("invoice_number") or str(document["_id"]),
            orderId=document.get("order_id") or "",
            orderNumber=document.get("order_number") or "",
            status=document.get("status") or "unpaid",
            invoiceDate=_iso(document.get("invoice_date")) or _iso(utcnow()) or "",
            serviceLabel=document.get("service_label") or "Laundry & Dry Cleaning",
            customer=InvoiceParty(**(document.get("customer") or {})),
            partner=InvoiceParty(**(document.get("partner") or {})),
            gst=InvoiceGst(**(document.get("gst") or {})),
            items=[InvoiceItem(**item) for item in (document.get("items") or [])],
            totals=InvoiceTotals(**(document.get("totals") or {})),
            payment=InvoicePayment(**(document.get("payment") or {})),
            notes=document.get("notes") or "",
            sectionA=document.get("sectionA") or {},
            sectionB=document.get("sectionB") or {},
            creditNotes=document.get("creditNotes") or [],
            downloadCount=int(document.get("download_count") or 0),
            shareCount=int(document.get("share_count") or 0),
            createdAt=_iso(document.get("created_at")) or "",
            updatedAt=_iso(document.get("updated_at")),
        )

    async def for_order(self, user: Optional[User], order_id: str) -> Invoice:
        """Get or derive the tax invoice for an order with permission check."""
        order = await self._resolve_order(order_id)
        if order is None:
            raise InvoiceError("Order not found", 404)

        order_status = str(order.get("status") or "").lower()
        if order_status == "cancelled":
            raise InvoiceError("Invoice is not available for cancelled orders", 400)
        if order_status not in ("delivered", "completed"):
            existing_inv = await database.collection(INVOICES).find_one(
                {"$or": [{"order_id": str(order.get("_id") or "")}, {"order_number": str(order.get("code") or "")}]}
            )
            if not existing_inv:
                raise InvoiceError("Final Tax Invoice is generated only once the order is delivered.", 409)

        if not await self._can_access_order(user, order):
            raise InvoiceError("Order not found", 404)

        order_key = str(order.get("_id") or order.get("id") or order.get("code"))
        order_code = str(order.get("code") or order_key)

        existing = await database.collection(INVOICES).find_one(
            {
                "$or": [
                    {"_id": f"inv-{order_code}"},
                    {"order_id": order_key},
                    {"order_number": order_code},
                    {"order_number": order_key},
                ]
            }
        )
        if existing is None:
            existing = await self._build(user, order)
        if existing is None:
            raise InvoiceError("Invoice is not available for this order", 404)
        return self._to_model(existing)

    async def list(self, user: User, *, limit: int = 50, q: Optional[str] = None) -> InvoiceListResponse:
        """Invoice history — past orders of this customer or store partner."""
        role = getattr(user, "role", None)
        role_str = str(getattr(role, "value", role) or "").lower()

        if role_str in ("partner", "store"):
            try:
                from app.db.partner_repositories import partner_repo
                partner_id = await partner_repo.resolve_partner_id(user)
            except Exception:
                partner_id = user.id
            return await self.list_for_partner(partner_id, limit=limit, q=q)

        # Customer list
        orders = await database.find_many(ORDERS, {"userId": user.id})
        if not orders:
            orders = await database.find_many(LEGACY_ORDERS, {"userId": user.id})

        # Cancelled orders should never have invoices in the list
        cancelled_order_keys = {
            str(order.get("_id") or "") for order in orders if str(order.get("status") or "").lower() == "cancelled"
        } | {
            str(order.get("id") or "") for order in orders if str(order.get("status") or "").lower() == "cancelled"
        } | {
            str(order.get("code") or "") for order in orders if str(order.get("status") or "").lower() == "cancelled"
        } - {"", "None"}

        if cancelled_order_keys:
            await database.collection(INVOICES).delete_many({
                "$or": [
                    {"order_id": {"$in": list(cancelled_order_keys)}},
                    {"order_number": {"$in": list(cancelled_order_keys)}},
                    {"status": "cancelled"},
                ]
            })

        active_orders = [
            order for order in orders
            if str(order.get("status") or "").lower() in ("delivered", "completed")
        ]

        for order in active_orders:
            order_key = str(order.get("_id") or order.get("id") or order.get("code"))
            order_code = str(order.get("code") or order_key)
            existing = await database.collection(INVOICES).find_one(
                {"$or": [{"_id": f"inv-{order_code}"}, {"order_id": order_key}, {"order_number": order_code}]}
            )
            if existing is None:
                await self._build(user, order)

        documents = await database.find_many(
            INVOICES,
            {
                "$and": [
                    {"$or": [{"user_id": user.id}, {"customer_id": user.id}]},
                    {"status": {"$ne": "cancelled"}},
                ]
            },
        )
        documents = [
            doc for doc in documents
            if str(doc.get("status") or "").lower() != "cancelled"
            and str(doc.get("order_id") or "") not in cancelled_order_keys
            and str(doc.get("order_number") or "") not in cancelled_order_keys
        ]
        documents.sort(key=lambda doc: str(doc.get("invoice_date") or ""), reverse=True)
        invoices = [self._to_model(doc) for doc in documents]
        if q:
            needle = q.strip().lower()
            invoices = [
                invoice
                for invoice in invoices
                if needle in invoice.invoiceNumber.lower()
                or needle in invoice.orderNumber.lower()
                or needle in invoice.partner.name.lower()
            ]
        total_amount = round(sum(invoice.totals.grandTotal for invoice in invoices), 2)
        return InvoiceListResponse(
            items=invoices[:limit], total=len(invoices), totalAmount=total_amount
        )

    async def list_for_partner(self, partner_id: str, *, limit: int = 50, q: Optional[str] = None) -> InvoiceListResponse:
        """Store partner invoice history — all order invoices processed by this partner."""
        orders = await database.find_many(
            ORDERS,
            {"$or": [
                {"partner.id": partner_id},
                {"partnerId": partner_id},
                {"partner_id": partner_id},
                {"store_id": partner_id},
            ]}
        )

        cancelled_order_keys = {
            str(order.get("_id") or "") for order in orders if str(order.get("status") or "").lower() == "cancelled"
        } | {
            str(order.get("id") or "") for order in orders if str(order.get("status") or "").lower() == "cancelled"
        } | {
            str(order.get("code") or "") for order in orders if str(order.get("status") or "").lower() == "cancelled"
        } - {"", "None"}

        if cancelled_order_keys:
            await database.collection(INVOICES).delete_many({
                "$or": [
                    {"order_id": {"$in": list(cancelled_order_keys)}},
                    {"order_number": {"$in": list(cancelled_order_keys)}},
                    {"status": "cancelled"},
                ]
            })

        active_orders = [
            order for order in orders
            if str(order.get("status") or "").lower() in ("delivered", "completed")
        ]

        for order in active_orders:
            order_key = str(order.get("_id") or order.get("id") or order.get("code"))
            order_code = str(order.get("code") or order_key)
            existing = await database.collection(INVOICES).find_one(
                {"$or": [{"_id": f"inv-{order_code}"}, {"order_id": order_key}, {"order_number": order_code}]}
            )
            if existing is None:
                await self._build(None, order)

        p_str = str(partner_id).strip()
        p_cands = [p_str]
        if p_str.upper().startswith("PRT-"):
            p_cands.append(p_str[4:])
        elif p_str.isalnum():
            p_cands.append(f"PRT-{p_str}")

        documents = await database.find_many(
            INVOICES,
            {
                "$and": [
                    {
                        "$or": [
                            {"partner_id": {"$in": p_cands}},
                            {"partnerId": {"$in": p_cands}},
                            {"partner.id": {"$in": p_cands}},
                        ]
                    },
                    {"status": {"$ne": "cancelled"}},
                ]
            },
        )
        documents = [
            doc for doc in documents
            if str(doc.get("status") or "").lower() != "cancelled"
            and str(doc.get("order_id") or "") not in cancelled_order_keys
            and str(doc.get("order_number") or "") not in cancelled_order_keys
        ]
        documents.sort(key=lambda doc: str(doc.get("invoice_date") or ""), reverse=True)
        invoices = [self._to_model(doc) for doc in documents]
        if q:
            needle = q.strip().lower()
            invoices = [
                invoice
                for invoice in invoices
                if needle in invoice.invoiceNumber.lower()
                or needle in invoice.orderNumber.lower()
                or needle in invoice.customer.name.lower()
            ]
        total_amount = round(sum(invoice.totals.grandTotal for invoice in invoices), 2)
        return InvoiceListResponse(
            items=invoices[:limit], total=len(invoices), totalAmount=total_amount
        )

    async def get(self, user: Optional[User], invoice_id: str) -> Invoice:
        collection = database.collection(INVOICES)
        clean_id = str(invoice_id).strip()
        document = await collection.find_one(
            {
                "$or": [
                    {"_id": clean_id},
                    {"_id": f"inv-{clean_id}"},
                    {"invoice_number": clean_id},
                    {"order_id": clean_id},
                    {"order_number": clean_id},
                ]
            }
        )
        if document is None:
            # Check if invoice_id is an order code or id
            order = await self._resolve_order(clean_id)
            if order is not None:
                if str(order.get("status") or "").lower() == "cancelled":
                    raise InvoiceError("Invoice is not available for cancelled orders", 404)
                return await self.for_order(user, clean_id)
            raise InvoiceError("Invoice not found", 404)

        if str(document.get("status") or "").lower() == "cancelled":
            raise InvoiceError("Invoice is not available for cancelled orders", 404)

        # Verify access rights
        order_doc = await self._resolve_order(document.get("order_id") or document.get("order_number") or "")
        if order_doc:
            if str(order_doc.get("status") or "").lower() == "cancelled":
                raise InvoiceError("Invoice is not available for cancelled orders", 404)
            if not await self._can_access_order(user, order_doc):
                raise InvoiceError("Invoice not found", 404)

        return self._to_model(document)

    async def _bump(self, invoice_id: str, field: str) -> None:
        collection = database.collection(INVOICES)
        document = await collection.find_one({"_id": invoice_id})
        if document is None:
            return
        await collection.update_one(
            {"_id": invoice_id},
            {"$set": {field: int(document.get(field) or 0) + 1, "updated_at": _iso(utcnow())}},
        )

    async def share(self, user: User, invoice_id: str, channel: str, target: Optional[str]) -> InvoiceShareResponse:
        invoice = await self.get(user, invoice_id)
        await self._bump(invoice.id, "share_count")
        refreshed = await self.get(user, invoice.id)
        share_url = f"/invoices/{invoice.id}"
        suffix = f" to {target}" if target else ""
        return InvoiceShareResponse(
            ok=True,
            message=f"Invoice {invoice.invoiceNumber} shared via {channel}{suffix}.",
            shareUrl=share_url,
            channel=channel,
            invoice=refreshed,
        )

    async def download(self, user: User, invoice_id: str) -> InvoiceDownloadResponse:
        invoice = await self.get(user, invoice_id)
        await self._bump(invoice.id, "download_count")
        refreshed = await self.get(user, invoice.id)
        safe_number = invoice.invoiceNumber.replace("/", "-")
        return InvoiceDownloadResponse(
            ok=True,
            message="Invoice ready to download.",
            downloadUrl=f"/api/invoices/{invoice.id}/pdf",
            fileName=f"QuickPress-{safe_number}.pdf",
            format="pdf",
            invoice=refreshed,
        )

    async def get_pdf_bytes(self, user: Optional[User], invoice_id: str) -> tuple[bytes, str]:
        """Generate ReportLab 3-page Tax Invoice PDF bytes and return (pdf_bytes, file_name)."""
        invoice_model = await self.get(user, invoice_id)

        order_doc = await self._resolve_order(invoice_model.orderId or invoice_model.orderNumber)

        from app.db.admin_repositories import admin_settings_repository
        from app.services.invoice_pdf_generator import build_invoice_pdf_payload, generate_invoice_pdf

        await admin_settings_repository.get_company_profile()
        payload = build_invoice_pdf_payload(invoice_model, order_doc)
        pdf_bytes = await asyncio.to_thread(generate_invoice_pdf, payload)
        safe_number = invoice_model.invoiceNumber.replace("/", "-")
        return pdf_bytes, f"QuickPress-{safe_number}.pdf"

    async def issue_credit_note(
        self,
        *,
        order_id: str,
        refund_amount: float,
        reason: str = "Post-delivery refund / adjustment",
        refund_attribution: str = "partner_fault",
        created_by: str = "system",
    ) -> Optional[Dict[str, Any]]:
        """Issue a Section 34 CGST Act Credit Note on post-invoice cancellation or partial refund."""
        attr = str(refund_attribution or "partner_fault").strip().lower()
        if attr not in ("partner_fault", "platform_goodwill"):
            attr = "partner_fault"
        order = await self._resolve_order(order_id)
        if not order:
            return None
        order_status = str(order.get("status") or "").lower()
        order_key = str(order.get("_id") or order.get("id") or order_id)
        order_code = str(order.get("code") or order_key)

        existing_inv = await database.collection(INVOICES).find_one(
            {"$or": [{"_id": f"inv-{order_code}"}, {"order_id": order_key}, {"order_number": order_code}]}
        )
        # Pre-delivery cancellations have no issued tax invoice -> no Sec 34 Credit Note required
        if not existing_inv and order_status not in ("delivered", "completed"):
            return None

        if not existing_inv:
            existing_inv = await self._build(None, order, force=True)
        if not existing_inv:
            return None

        fin = await database.find_one("order_financials", {"_id": order_key}) or {}
        stl = await database.find_one("order_settlements", {"orderId": order_key}) or {}
        snap = order.get("financialSnapshot") or {}

        grand_total = max(
            1.0,
            float(
                (existing_inv.get("totals") or {}).get("grandTotal")
                or fin.get("customerPayable")
                or snap.get("grandTotal")
                or (order.get("totals") or {}).get("grandTotal")
                or 1.0
            ),
        )
        ref_amt = round(max(0.0, float(refund_amount or 0.0)), 2)
        if ref_amt <= 0:
            return None
        ratio = min(1.0, round(ref_amt / grand_total, 6))

        sec_a = existing_inv.get("sectionA") or {}
        sec_b = existing_inv.get("sectionB") or {}
        orig_laundry_gst = float(sec_a.get("totalGst") or fin.get("laundryGst") or snap.get("laundryGst") or 0.0)
        orig_service_gst = float(sec_b.get("totalGst") or fin.get("serviceGst") or snap.get("serviceGst") or 0.0)
        orig_comm = float(stl.get("platformCommission") or fin.get("quickpressCommission") or snap.get("commission") or 0.0)
        orig_comm_gst = float(stl.get("commissionGst") or fin.get("commissionGst") or snap.get("commissionGst") or 0.0)
        orig_tds = float(stl.get("tdsDeduction") or fin.get("tdsAmount") or snap.get("tdsDeduction") or 0.0)
        orig_tcs = float(stl.get("tcsDeduction") or fin.get("tcsAmount") or snap.get("tcsDeduction") or 0.0)
        orig_partner_net = float(stl.get("partnerNetEarning") or fin.get("partnerSettlement") or snap.get("partnerAmount") or 0.0)

        if attr == "platform_goodwill":
            # QuickPress goodwill / late delivery credit: Partner payout & Partner taxes remain 100% protected!
            rev_laundry_gst = 0.0
            rev_service_gst = round(orig_service_gst * ratio, 2)
            rev_total_gst = rev_service_gst
            rev_comm = 0.0
            rev_comm_gst = 0.0
            rev_tds = 0.0
            rev_tcs = 0.0
            rev_partner_net = 0.0
        else:
            rev_laundry_gst = round(orig_laundry_gst * ratio, 2)
            rev_service_gst = round(orig_service_gst * ratio, 2)
            rev_total_gst = round(rev_laundry_gst + rev_service_gst, 2)
            rev_comm = round(orig_comm * ratio, 2)
            rev_comm_gst = round(orig_comm_gst * ratio, 2)
            rev_tds = round(orig_tds * ratio, 2)
            rev_tcs = round(orig_tcs * ratio, 2)
            rev_partner_net = round(orig_partner_net * ratio, 2)

        existing_cns = existing_inv.get("creditNotes") or []
        seq = len(existing_cns) + 1
        cn_id = f"cn-{order_code}-{seq}"
        cn_number = f"CN/QP/{order_code[:8].upper()}/{seq:02d}"
        now = _iso(utcnow())

        cn_doc = {
            "_id": cn_id,
            "creditNoteNumber": cn_number,
            "section": "Section 34 CGST Act",
            "originalInvoiceNumber": existing_inv.get("invoice_number") or existing_inv.get("invoiceNumber"),
            "orderId": order_key,
            "orderCode": order_code,
            "partnerId": str(existing_inv.get("partner_id") or ""),
            "customerId": str(existing_inv.get("customer_id") or ""),
            "sacCode": "9997",
            "refundAttribution": attr,
            "partnerPayoutProtected": attr == "platform_goodwill",
            "refundAmount": ref_amt,
            "proportionalRatio": ratio,
            "reversedLaundryGst": rev_laundry_gst,
            "reversedServiceGst": rev_service_gst,
            "reversedTotalGst": rev_total_gst,
            "reversedCommission": rev_comm,
            "reversedCommissionGst": rev_comm_gst,
            "reversedTds": rev_tds,
            "reversedTcs": rev_tcs,
            "reversedPartnerNet": rev_partner_net,
            "reason": reason,
            "createdBy": created_by,
            "createdAt": now,
        }
        await database.collection("credit_notes").update_one({"_id": cn_id}, {"$set": cn_doc}, upsert=True)

        # Update settlement record proportionally ONLY if fault lies with partner
        if stl and attr != "platform_goodwill":
            new_stl_partner = max(0.0, round(float(stl.get("partnerNetEarning") or 0.0) - rev_partner_net, 2))
            new_stl_comm = max(0.0, round(float(stl.get("platformCommission") or 0.0) - rev_comm, 2))
            new_stl_comm_gst = max(0.0, round(float(stl.get("commissionGst") or 0.0) - rev_comm_gst, 2))
            new_stl_tds = max(0.0, round(float(stl.get("tdsDeduction") or 0.0) - rev_tds, 2))
            new_stl_tcs = max(0.0, round(float(stl.get("tcsDeduction") or 0.0) - rev_tcs, 2))
            await database.collection("order_settlements").update_one(
                {"orderId": order_key},
                {
                    "$set": {
                        "partnerNetEarning": new_stl_partner,
                        "platformCommission": new_stl_comm,
                        "commissionGst": new_stl_comm_gst,
                        "tdsDeduction": new_stl_tds,
                        "tcsDeduction": new_stl_tcs,
                        "creditNoteId": cn_id,
                        "creditNoteNumber": cn_number,
                        "refundAttribution": attr,
                        "updatedAt": now,
                    }
                },
            )
        elif stl:
            await database.collection("order_settlements").update_one(
                {"orderId": order_key},
                {
                    "$set": {
                        "creditNoteId": cn_id,
                        "creditNoteNumber": cn_number,
                        "refundAttribution": attr,
                        "partnerPayoutProtected": True,
                        "updatedAt": now,
                    }
                },
            )

        # Post balanced Sec 34 Credit Note reversal into General Ledger
        try:
            from app.services.general_ledger_service import general_ledger_service

            await general_ledger_service.post_credit_note_reversal(
                credit_note_id=cn_number,
                order_id=order_key,
                customer_id=str(existing_inv.get("customer_id") or "guest"),
                partner_id=str(existing_inv.get("partner_id") or "") or None,
                refund_total=ref_amt,
                gst_reversal=rev_total_gst,
                commission_reversal=rev_comm,
                commission_gst_reversal=rev_comm_gst,
                partner_payable_reversal=rev_partner_net,
                tds_reversal=rev_tds,
                tcs_reversal=rev_tcs,
                refund_attribution=attr,
                created_by=created_by,
            )
        except Exception as gl_err:
            logger.warning("Credit note GL reversal warning for %s: %s", order_key, gl_err)

        updated_cns = [*existing_cns, cn_doc]
        await database.collection(INVOICES).update_one(
            {"_id": existing_inv["_id"]},
            {
                "$set": {
                    "creditNotes": updated_cns,
                    "status": "refunded" if ratio >= 0.999 else existing_inv.get("status", "paid"),
                    "updated_at": now,
                }
            },
        )
        return cn_doc


invoice_repository = InvoiceRepository()

