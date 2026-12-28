"""Central Global Sync Service for QuickPress CRM & Admin Operations.

Every edit made from CRM 360° Dossier (or /customers, /partners, /riders) routes
through this single pipeline so changes immediately propagate across:
- Primary identity & auth collections (`users`, `refresh_tokens`)
- Domain profiles (`customers`, `customer_addresses`, `partner_profiles`, `partners`, `stores`,
  `admin_partners`, `partner_settings`, `catalog_partners`, `rider_profiles`, `admin_riders`, `riders`)
- Financial & loyalty ledgers (`user_wallets`, `{role}_wallets`, `rider_wallets`, `admin_wallet_transactions`,
  `wallet_ledger`, `user_loyalty`, Finance Engine commission overrides)
- Real-time caches & Socket.IO rooms (`crm:*`, `finance:*`, `partner:*`, `rider:*`, `admins`)
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status

from app.core.identifiers import format_captain_id, format_partner_id
from app.db.admin_repositories import (
    admin_customer_repository,
    admin_partner_repository,
    admin_rider_repository,
    now_iso,
)
from app.db.client import database

logger = logging.getLogger(__name__)


def _clean_phone_variants(raw_phone: Any) -> List[str]:
    s = str(raw_phone or "").strip()
    if not s or s == "—":
        return []
    digits = "".join(ch for ch in s if ch.isdigit())
    variants = {s}
    if len(digits) == 10:
        variants.update({digits, f"+91{digits}", f"91{digits}"})
    elif len(digits) == 12 and digits.startswith("91"):
        ten = digits[2:]
        variants.update({ten, f"+91{ten}", digits})
    return list(variants)


def normalize_phone_strict(raw_phone: Any) -> str:
    from app.services.marketplace_tax_service import normalize_indian_phone

    s = str(raw_phone or "").strip()
    if not s:
        return ""
    norm = normalize_indian_phone(s)
    return norm or s


async def invalidate_crm_and_admin_caches(entity_id: Optional[str] = None) -> None:
    try:
        from app.core.redis_cache import hybrid_cache

        await hybrid_cache.delete_pattern("crm:*")
        await hybrid_cache.delete_pattern("finance:*")
    except Exception:
        pass
    if entity_id:
        try:
            from app.services.settlement_engine import invalidate_partner_finance_cache

            invalidate_partner_finance_cache(entity_id)
        except Exception:
            pass


async def _emit_socket_safe(event: str, payload: Dict[str, Any], room: Optional[str] = None) -> None:
    try:
        from app.services.socket_service import sio

        if room:
            await sio.emit(event, payload, room=room)
        else:
            await sio.emit(event, payload)
    except Exception:
        pass


async def resolve_entity_records(
    entity_type: str, entity_id: str
) -> Tuple[str, Dict[str, Any], List[str]]:
    """Resolve canonical ID, primary merged record, and linked user IDs across schemas."""
    e_type = entity_type.lower().strip()
    raw = str(entity_id or "").strip()
    cands = {raw}
    upper_raw = raw.upper()
    if upper_raw.startswith("CAP-"):
        cands.add(raw[4:])
    elif upper_raw.startswith("PRT-"):
        cands.add(raw[4:])
    elif upper_raw.startswith("USR-"):
        cands.add(raw[4:])
    cand_list = [c for c in cands if c]
    id_in = {"$in": cand_list}

    linked_user_ids: List[str] = []
    primary: Dict[str, Any] = {}
    canonical_id = raw

    if e_type == "customer":
        u_doc = await database.find_one(
            "users", {"$or": [{"_id": id_in}, {"id": id_in}, {"phone": id_in}]}
        ) or {}
        c_doc = await database.find_one(
            "customers",
            {"$or": [{"_id": id_in}, {"id": id_in}, {"user_id": id_in}, {"userId": id_in}]},
        ) or {}
        primary = {**c_doc, **u_doc}
        if primary:
            canonical_id = str(
                u_doc.get("_id") or u_doc.get("id") or c_doc.get("user_id") or c_doc.get("_id") or raw
            )
            for uid in (u_doc.get("_id"), u_doc.get("id"), c_doc.get("user_id"), c_doc.get("userId")):
                if uid and str(uid) not in linked_user_ids:
                    linked_user_ids.append(str(uid))
    elif e_type == "partner":
        p1 = await database.find_one(
            "partner_profiles",
            {"$or": [{"_id": id_in}, {"id": id_in}, {"partnerId": id_in}, {"userId": id_in}, {"code": id_in}]},
        ) or {}
        p2 = await database.find_one(
            "partners",
            {"$or": [{"_id": id_in}, {"id": id_in}, {"partnerId": id_in}, {"userId": id_in}, {"code": id_in}]},
        ) or {}
        p3 = await database.find_one(
            "admin_partners",
            {"$or": [{"_id": id_in}, {"id": id_in}, {"partnerId": id_in}]},
        ) or {}
        primary = {**p3, **p2, **p1}
        if primary:
            canonical_id = str(
                p1.get("_id") or p2.get("_id") or p3.get("_id") or p1.get("partnerId") or raw
            )
            for uid in (
                primary.get("userId"),
                primary.get("user_id"),
            ):
                if uid and str(uid) not in linked_user_ids:
                    linked_user_ids.append(str(uid))
        phone_vars = _clean_phone_variants(primary.get("phone") or primary.get("ownerPhone"))
        u_q: List[Dict[str, Any]] = [{"linked_id": canonical_id}, {"_id": canonical_id}]
        if phone_vars:
            u_q.append({"phone": {"$in": phone_vars}, "role": "partner"})
        if primary.get("email"):
            u_q.append({"email": str(primary["email"]).lower().strip(), "role": "partner"})
        u_docs = await database.find_many("users", {"$or": u_q})
        for u in u_docs or []:
            uid = str(u.get("_id") or u.get("id") or "")
            if uid and uid not in linked_user_ids:
                linked_user_ids.append(uid)
    elif e_type == "rider":
        r1 = await database.find_one(
            "rider_profiles",
            {"$or": [{"_id": id_in}, {"id": id_in}, {"riderId": id_in}, {"userId": id_in}, {"code": id_in}]},
        ) or {}
        r2 = await database.find_one(
            "admin_riders",
            {"$or": [{"_id": id_in}, {"id": id_in}, {"riderId": id_in}]},
        ) or {}
        r3 = await database.find_one(
            "riders",
            {"$or": [{"_id": id_in}, {"id": id_in}, {"rider_id": id_in}, {"user_id": id_in}]},
        ) or {}
        primary = {**r3, **r2, **r1}
        if primary:
            canonical_id = str(
                r1.get("_id") or r2.get("_id") or r1.get("riderId") or r3.get("_id") or raw
            )
            for uid in (primary.get("userId"), primary.get("user_id")):
                if uid and str(uid) not in linked_user_ids:
                    linked_user_ids.append(str(uid))
        phone_vars = _clean_phone_variants(primary.get("phone"))
        u_q = [{"linked_id": canonical_id}, {"_id": canonical_id}]
        if phone_vars:
            u_q.append({"phone": {"$in": phone_vars}, "role": "rider"})
        u_docs = await database.find_many("users", {"$or": u_q})
        for u in u_docs or []:
            uid = str(u.get("_id") or u.get("id") or "")
            if uid and uid not in linked_user_ids:
                linked_user_ids.append(uid)
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported entity type: {entity_type}",
        )

    return canonical_id, primary, linked_user_ids


async def sync_customer_profile(
    customer_id: str,
    patch: Dict[str, Any],
    *,
    admin_id: str,
    admin_name: str,
) -> Dict[str, Any]:
    cid, existing, linked_uids = await resolve_entity_records("customer", customer_id)
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found")

    now = now_iso()
    user_patch: Dict[str, Any] = {"updatedAt": now}
    cust_patch: Dict[str, Any] = {"updatedAt": now}

    if "name" in patch or "fullName" in patch or "display_name" in patch:
        val = str(patch.get("name") or patch.get("fullName") or patch.get("display_name") or "").strip()
        if val:
            user_patch["display_name"] = val
            user_patch["name"] = val
            cust_patch["name"] = val
            cust_patch["fullName"] = val
    if "phone" in patch and patch["phone"] is not None:
        norm_ph = normalize_phone_strict(patch["phone"])
        if norm_ph:
            user_patch["phone"] = norm_ph
            cust_patch["phone"] = norm_ph
    if "email" in patch and patch["email"] is not None:
        em = str(patch["email"]).strip().lower()
        user_patch["email"] = em
        cust_patch["email"] = em
    for field in ("city", "state", "pincode", "preferredService", "gstin", "nomineeName", "nomineeRelation", "nomineePhone"):
        if field in patch and patch[field] is not None:
            v = str(patch[field]).strip()
            user_patch[field] = v
            cust_patch[field] = v
    if "isVip" in patch and patch["isVip"] is not None:
        vip = bool(patch["isVip"])
        user_patch["isVip"] = vip
        cust_patch["isVip"] = vip
    if "tags" in patch and isinstance(patch["tags"], list):
        clean_tags = [str(t).strip() for t in patch["tags"] if str(t).strip()]
        user_patch["tags"] = clean_tags
        cust_patch["tags"] = clean_tags

    id_targets = list({cid, *linked_uids})
    await database.update("users", {"$or": [{"_id": {"$in": id_targets}}, {"id": {"$in": id_targets}}]}, user_patch)
    await database.update(
        "customers",
        {"$or": [{"_id": {"$in": id_targets}}, {"id": {"$in": id_targets}}, {"user_id": {"$in": id_targets}}, {"userId": {"$in": id_targets}}]},
        cust_patch,
    )
    await database.update("admin_customers", {"_id": {"$in": id_targets}}, cust_patch)

    # Optional address creation / default toggle synced to customer_addresses
    new_addr = patch.get("newAddress")
    if isinstance(new_addr, dict) and (new_addr.get("fullAddress") or new_addr.get("addressLine")):
        addr_id = f"addr_{uuid.uuid4().hex[:8]}"
        if new_addr.get("isDefault"):
            await database.update("customer_addresses", {"userId": {"$in": id_targets}}, {"isDefault": False})
        await database.insert_one(
            "customer_addresses",
            {
                "_id": addr_id,
                "id": addr_id,
                "userId": cid,
                "type": str(new_addr.get("type") or "Home"),
                "fullAddress": str(new_addr.get("fullAddress") or new_addr.get("addressLine") or "").strip(),
                "addressLine": str(new_addr.get("fullAddress") or new_addr.get("addressLine") or "").strip(),
                "city": str(new_addr.get("city") or user_patch.get("city") or existing.get("city") or "Kasganj"),
                "pincode": str(new_addr.get("pincode") or user_patch.get("pincode") or existing.get("pincode") or ""),
                "landmark": str(new_addr.get("landmark") or ""),
                "isDefault": bool(new_addr.get("isDefault", True)),
                "createdAt": now,
            },
        )

    default_addr_id = patch.get("setDefaultAddressId")
    if default_addr_id:
        await database.update("customer_addresses", {"userId": {"$in": id_targets}}, {"isDefault": False})
        await database.update(
            "customer_addresses",
            {"$or": [{"_id": str(default_addr_id)}, {"id": str(default_addr_id)}]},
            {"isDefault": True},
        )

    if patch.get("status") is not None:
        await sync_entity_status(
            "customer",
            cid,
            str(patch["status"]),
            reason=str(patch.get("statusReason") or patch.get("reason") or "Updated via Admin CRM"),
            admin_id=admin_id,
            admin_name=admin_name,
        )

    await database.insert_one(
        "admin_audit_logs",
        {
            "id": f"audit_{uuid.uuid4().hex[:10]}",
            "action": "crm_customer_profile_synced",
            "adminId": admin_id,
            "adminName": admin_name,
            "entityType": "customer",
            "entityId": cid,
            "changes": {k: v for k, v in patch.items() if k != "newAddress"},
            "reason": str(patch.get("auditReason") or patch.get("reason") or "CRM profile update"),
            "createdAt": now,
        },
    )

    await invalidate_crm_and_admin_caches(cid)
    return await admin_customer_repository.get_customer_360(cid)


async def sync_partner_profile(
    partner_id: str,
    patch: Dict[str, Any],
    *,
    admin_id: str,
    admin_name: str,
) -> Dict[str, Any]:
    from app.core.maps import extract_valid_lat_lng, resolve_store_coordinates
    from app.services.marketplace_tax_service import (
        VALID_ENTITY_TYPES,
        VALID_PARTNER_TYPES,
        assert_valid_gst_registration_type,
        is_valid_gstin,
        is_valid_pan,
        resolve_partner_tax_profile,
    )

    pid, existing, linked_uids = await resolve_entity_records("partner", partner_id)
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Partner not found")

    now = now_iso()
    data: Dict[str, Any] = {"updatedAt": now}

    direct_fields = (
        "businessName",
        "ownerName",
        "address",
        "city",
        "state",
        "area",
        "pincode",
        "pan",
        "aadhaar",
        "entityType",
        "gstRegistrationType",
        "gstin",
        "partnerType",
        "parentBrandName",
        "franchiseNocUrl",
        "franchiseNocVerified",
        "tumbleDryerVerified",
        "minimumOrderValue",
        "deliverySubsidyOwner",
        "experience",
        "bankName",
        "accountHolder",
        "accountNumber",
        "ifsc",
        "upiId",
        "openingTime",
        "closingTime",
        "weeklyOff",
        "pickupRadiusKm",
        "deliveryRadiusKm",
        "latitude",
        "longitude",
        "lat",
        "lng",
        "isVerified",
        "status",
    )
    for k in direct_fields:
        if k in patch and patch[k] is not None:
            data[k] = patch[k]

    if "storeName" in patch and patch["storeName"] and "businessName" not in data:
        data["businessName"] = patch["storeName"]
    if "businessName" in data:
        data["businessName"] = str(data["businessName"]).strip()
        data["storeName"] = data["businessName"]
        data["name"] = data["businessName"]
    if "phone" in patch and patch["phone"] is not None:
        norm_ph = normalize_phone_strict(patch["phone"])
        if norm_ph:
            data["phone"] = norm_ph
            data["ownerPhone"] = norm_ph
    if "email" in patch and patch["email"] is not None:
        data["email"] = str(patch["email"]).strip().lower()
    if "isOpen" in patch and patch["isOpen"] is not None:
        data["isOpen"] = bool(patch["isOpen"])
        data["isStoreOpen"] = bool(patch["isOpen"])
    elif "isStoreOpen" in patch and patch["isStoreOpen"] is not None:
        data["isOpen"] = bool(patch["isStoreOpen"])
        data["isStoreOpen"] = bool(patch["isStoreOpen"])

    if "partnerType" in data:
        pt = str(data["partnerType"] or "independent").strip().lower()
        data["partnerType"] = pt if pt in VALID_PARTNER_TYPES else "independent"
    if "deliverySubsidyOwner" in data:
        sub_o = str(data["deliverySubsidyOwner"] or "partner").strip().lower()
        data["deliverySubsidyOwner"] = sub_o if sub_o in ("partner", "platform") else "partner"
    if "minimumOrderValue" in data:
        data["minimumOrderValue"] = float(data["minimumOrderValue"])
        data["minOrderValue"] = int(round(data["minimumOrderValue"]))
    if "deliveryFleetMode" in patch or "usesOwnRiders" in patch:
        own_flag = bool(
            patch.get("deliveryFleetMode") == "partner_own_fleet"
            or (patch.get("usesOwnRiders") is True and patch.get("deliveryFleetMode") != "quickpress_fleet")
        )
        data["deliveryFleetMode"] = "partner_own_fleet" if own_flag else "quickpress_fleet"
        data["usesOwnRiders"] = own_flag
    if "servicePincodes" in patch and isinstance(patch["servicePincodes"], list):
        data["servicePincodes"] = [str(x).strip() for x in patch["servicePincodes"] if str(x).strip()]

    if any(k in data for k in ("entityType", "gstRegistrationType", "gstin", "pan")):
        if "entityType" in data:
            ent_t = str(data["entityType"] or "").strip().lower()
            if ent_t not in VALID_ENTITY_TYPES:
                raise HTTPException(status_code=400, detail="entityType must be individual_huf or company_llp_firm.")
            data["entityType"] = ent_t
        if "gstRegistrationType" in data:
            try:
                reg_t = assert_valid_gst_registration_type(data["gstRegistrationType"])
            except ValueError as err:
                raise HTTPException(status_code=400, detail=str(err))
            data["gstRegistrationType"] = reg_t
            if reg_t == "regular":
                cand_gstin = str(data.get("gstin") or existing.get("gstin") or "").replace(" ", "").strip().upper()
                if not is_valid_gstin(cand_gstin):
                    raise HTTPException(status_code=400, detail="Valid 15-character GSTIN is required for Regular GST registration.")
                data["gstin"] = cand_gstin
        elif "gstin" in data and str(data["gstin"] or "").strip():
            cand_gstin = str(data["gstin"]).replace(" ", "").strip().upper()
            if not is_valid_gstin(cand_gstin):
                raise HTTPException(status_code=400, detail="Valid 15-character GSTIN is required.")
            data["gstin"] = cand_gstin
        if "pan" in data and str(data["pan"] or "").strip():
            cand_pan = str(data["pan"]).replace(" ", "").strip().upper()
            if not is_valid_pan(cand_pan):
                raise HTTPException(status_code=400, detail="Valid 10-character PAN is required.")
            data["pan"] = cand_pan

        tax_prof = resolve_partner_tax_profile({**existing, **data})
        data["entityType"] = tax_prof["entityType"]
        data["gstRegistrationType"] = tax_prof["gstRegistrationType"]
        data["is_gst_registered"] = tax_prof["isGstRegistered"]
        data["isGstRegistered"] = tax_prof["isGstRegistered"]

    if any(k in data for k in ("latitude", "longitude", "lat", "lng", "address", "city")):
        explicit_coords = extract_valid_lat_lng(
            {
                "latitude": data.get("latitude", data.get("lat")),
                "longitude": data.get("longitude", data.get("lng")),
            }
        )
        if explicit_coords:
            resolved_coords = explicit_coords
        elif not extract_valid_lat_lng(existing):
            resolved_coords = await resolve_store_coordinates(
                address=data.get("address") or existing.get("address"),
                city=data.get("city") or existing.get("city"),
            )
        else:
            resolved_coords = None
        if resolved_coords:
            data["latitude"] = resolved_coords[0]
            data["longitude"] = resolved_coords[1]
            data["lat"] = resolved_coords[0]
            data["lng"] = resolved_coords[1]
            data["location"] = {
                "lat": resolved_coords[0],
                "lng": resolved_coords[1],
                "latitude": resolved_coords[0],
                "longitude": resolved_coords[1],
                "address": data.get("address") or existing.get("address") or "",
            }

    if any(k in data for k in ("bankName", "accountNumber", "ifsc", "accountHolder", "upiId")):
        merged_bank = {
            **(existing.get("bankDetails") if isinstance(existing.get("bankDetails"), dict) else {}),
            "bankName": data.get("bankName", existing.get("bankName") or ""),
            "accountNumber": data.get("accountNumber", existing.get("accountNumber") or ""),
            "ifsc": str(data.get("ifsc", existing.get("ifsc") or "")).upper(),
            "accountHolder": data.get("accountHolder", existing.get("accountHolder") or existing.get("ownerName") or ""),
            "upiId": data.get("upiId", existing.get("upiId") or ""),
        }
        data["bankDetails"] = merged_bank
        if "ifsc" in data and data["ifsc"]:
            data["ifsc"] = str(data["ifsc"]).upper()

    if "tags" in patch and isinstance(patch["tags"], list):
        data["tags"] = [str(t).strip() for t in patch["tags"] if str(t).strip()]

    id_filter = {"$or": [{"_id": pid}, {"id": pid}, {"partnerId": pid}]}
    await database.update("partner_profiles", id_filter, data)
    await database.update("partners", id_filter, data)
    await database.update("admin_partners", id_filter, data)
    await database.update("stores", id_filter, data)

    sync_fields = (
        "deliveryFleetMode",
        "usesOwnRiders",
        "partnerType",
        "parentBrandName",
        "franchiseNocUrl",
        "franchiseNocVerified",
        "tumbleDryerVerified",
        "minimumOrderValue",
        "minOrderValue",
        "deliverySubsidyOwner",
        "gstRegistrationType",
        "gstin",
        "entityType",
        "isVerified",
        "status",
        "isOpen",
        "isStoreOpen",
        "openingTime",
        "closingTime",
        "servicePincodes",
        "latitude",
        "longitude",
        "lat",
        "lng",
        "location",
        "address",
        "city",
        "pincode",
        "businessName",
        "storeName",
        "name",
    )
    mirror_patch = {k: data[k] for k in sync_fields if k in data}
    if mirror_patch:
        await database.update("partner_settings", {"_id": pid}, mirror_patch, upsert=True)
        await database.update("catalog_partners", id_filter, mirror_patch)

    # Sync linked user account fields (phone/email/display_name/city)
    if linked_uids:
        user_sync: Dict[str, Any] = {}
        if "phone" in data:
            user_sync["phone"] = data["phone"]
        if "email" in data:
            user_sync["email"] = data["email"]
        if "ownerName" in data or "businessName" in data:
            user_sync["display_name"] = data.get("ownerName") or data.get("businessName")
        if "city" in data:
            user_sync["city"] = data["city"]
        if user_sync:
            await database.update("users", {"_id": {"$in": linked_uids}}, user_sync)

    # Sync custom commissionRate into unified_finance_service overrides too
    if patch.get("commissionRate") is not None:
        raw_comm = float(patch["commissionRate"])
        await admin_partner_repository.update_commission(pid, raw_comm, None, admin_id)

    if patch.get("status") is not None:
        await sync_entity_status(
            "partner",
            pid,
            str(patch["status"]),
            reason=str(patch.get("statusReason") or patch.get("reason") or "Updated via Admin CRM"),
            admin_id=admin_id,
            admin_name=admin_name,
        )

    await database.insert_one(
        "admin_audit_logs",
        {
            "id": f"audit_{uuid.uuid4().hex[:10]}",
            "action": "crm_partner_profile_synced",
            "adminId": admin_id,
            "adminName": admin_name,
            "entityType": "partner",
            "entityId": pid,
            "changes": patch,
            "reason": str(patch.get("auditReason") or patch.get("reason") or "CRM partner profile update"),
            "createdAt": now,
        },
    )

    sock_payload = {"partnerId": pid, "id": pid, **mirror_patch}
    await _emit_socket_safe("partner.updated", sock_payload, room="admins")
    await _emit_socket_safe("partner.updated", sock_payload, room=f"partner:{pid}")
    await _emit_socket_safe("partner.updated", sock_payload, room=f"partner_{pid}")
    await _emit_socket_safe("partner.status_changed", sock_payload)

    await invalidate_crm_and_admin_caches(pid)
    return await admin_partner_repository.get_partner_360(pid)


async def sync_rider_profile(
    rider_id: str,
    patch: Dict[str, Any],
    *,
    admin_id: str,
    admin_name: str,
) -> Dict[str, Any]:
    rid, existing, linked_uids = await resolve_entity_records("rider", rider_id)
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rider not found")

    now = now_iso()
    data: Dict[str, Any] = {"updatedAt": now}

    for k in (
        "fullName",
        "name",
        "fatherName",
        "dob",
        "gender",
        "address",
        "city",
        "state",
        "pincode",
        "zone",
        "vehicleType",
        "vehicleNumber",
        "vehicle",
        "plate",
        "dlNumber",
        "dlExpiry",
        "rcNumber",
        "insuranceNumber",
        "insuranceValidTill",
        "pollutionExpiry",
        "emergencyContact",
        "emergencyContactName",
        "emergencyContactPhone",
        "aadhaar",
        "pan",
        "bankName",
        "accountHolder",
        "accountNumber",
        "accountLast4",
        "ifsc",
        "upiId",
        "kycStatus",
        "deliveryFleetMode",
        "riderType",
        "employerPartnerId",
        "partnerId",
    ):
        if k in patch and patch[k] is not None:
            data[k] = patch[k]

    if "fullName" in data and "name" not in data:
        data["name"] = str(data["fullName"]).strip()
        data["fullName"] = data["name"]
    elif "name" in data and "fullName" not in data:
        data["fullName"] = str(data["name"]).strip()
        data["name"] = data["fullName"]

    if "phone" in patch and patch["phone"] is not None:
        norm_ph = normalize_phone_strict(patch["phone"])
        if norm_ph:
            data["phone"] = norm_ph
    if "email" in patch and patch["email"] is not None:
        data["email"] = str(patch["email"]).strip().lower()
    if "vehicleType" in data and "vehicle" not in data:
        data["vehicle"] = data["vehicleType"]
    if "vehicleNumber" in data and "plate" not in data:
        data["plate"] = str(data["vehicleNumber"]).strip().upper()
        data["vehicleNumber"] = data["plate"]
    if "codLimit" in patch and patch["codLimit"] is not None:
        data["codLimit"] = float(patch["codLimit"])
    if "assignedPincodes" in patch and isinstance(patch["assignedPincodes"], list):
        data["assignedPincodes"] = [str(x).strip() for x in patch["assignedPincodes"] if str(x).strip()]
    if "isOnline" in patch and patch["isOnline"] is not None:
        data["isOnline"] = bool(patch["isOnline"])
        data["is_available"] = bool(patch["isOnline"])
    if "tags" in patch and isinstance(patch["tags"], list):
        data["tags"] = [str(t).strip() for t in patch["tags"] if str(t).strip()]
    if "ifsc" in data and data["ifsc"]:
        data["ifsc"] = str(data["ifsc"]).upper()

    id_filter = {"$or": [{"_id": rid}, {"id": rid}, {"riderId": rid}]}
    await database.update("rider_profiles", id_filter, data)
    await database.update("admin_riders", id_filter, data)

    legacy_rider_patch: Dict[str, Any] = {}
    if "name" in data:
        legacy_rider_patch["name"] = data["name"]
    if "phone" in data:
        legacy_rider_patch["phone"] = data["phone"]
    if "city" in data:
        legacy_rider_patch["city"] = data["city"]
    if "vehicleType" in data:
        legacy_rider_patch["vehicle_type"] = data["vehicleType"]
    if "plate" in data:
        legacy_rider_patch["vehicle_number"] = data["plate"]
    if "isOnline" in data:
        legacy_rider_patch["is_available"] = bool(data["isOnline"])
    if legacy_rider_patch:
        await database.update(
            "riders",
            {"$or": [{"_id": rid}, {"id": rid}, {"rider_id": rid}, {"user_id": {"$in": linked_uids}}]},
            legacy_rider_patch,
        )

    if any(k in data for k in ("bankName", "accountNumber", "ifsc", "accountHolder", "upiId")):
        await database.update(
            "rider_bank_accounts",
            {"$or": [{"_id": rid}, {"riderId": rid}, {"userId": rid}]},
            {
                "riderId": rid,
                "bankName": data.get("bankName", existing.get("bankName") or ""),
                "accountNumber": data.get("accountNumber", existing.get("accountNumber") or ""),
                "accountHolder": data.get("accountHolder", existing.get("accountHolder") or data.get("fullName") or ""),
                "ifsc": data.get("ifsc", existing.get("ifsc") or ""),
                "upiId": data.get("upiId", existing.get("upiId") or ""),
                "updatedAt": now,
            },
            upsert=True,
        )

    if linked_uids:
        user_sync: Dict[str, Any] = {}
        if "phone" in data:
            user_sync["phone"] = data["phone"]
        if "email" in data:
            user_sync["email"] = data["email"]
        if "fullName" in data:
            user_sync["display_name"] = data["fullName"]
        if "city" in data:
            user_sync["city"] = data["city"]
        if user_sync:
            await database.update("users", {"_id": {"$in": linked_uids}}, user_sync)

    if patch.get("status") is not None:
        await sync_entity_status(
            "rider",
            rid,
            str(patch["status"]),
            reason=str(patch.get("statusReason") or patch.get("reason") or "Updated via Admin CRM"),
            admin_id=admin_id,
            admin_name=admin_name,
        )

    await database.insert_one(
        "admin_audit_logs",
        {
            "id": f"audit_{uuid.uuid4().hex[:10]}",
            "action": "crm_rider_profile_synced",
            "adminId": admin_id,
            "adminName": admin_name,
            "entityType": "rider",
            "entityId": rid,
            "changes": patch,
            "reason": str(patch.get("auditReason") or patch.get("reason") or "CRM captain profile update"),
            "createdAt": now,
        },
    )

    await _emit_socket_safe("rider.updated", {"riderId": rid, "id": rid, **data}, room="admins")
    await _emit_socket_safe("rider.updated", {"riderId": rid, "id": rid, **data}, room=f"rider:{rid}")
    await _emit_socket_safe("rider.updated", {"riderId": rid, "id": rid, **data}, room=f"rider_{rid}")

    await invalidate_crm_and_admin_caches(rid)
    return await admin_rider_repository.get_rider_360(rid)


async def sync_wallet_adjustment(
    entity_type: str,
    entity_id: str,
    amount: float,
    tx_type: str,
    reason: str,
    *,
    admin_id: str,
    admin_name: str,
    tx_kind: Optional[str] = None,
    tx_title: Optional[str] = None,
) -> Dict[str, Any]:
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Adjustment amount must be positive.")

    e_type = entity_type.lower().strip()
    cid, _, linked_uids = await resolve_entity_records(e_type, entity_id)
    role_coll = f"{e_type}_wallets" if e_type in ("customer", "partner", "rider") else "user_wallets"
    id_set = list({cid, entity_id, *linked_uids})
    now = now_iso()

    uw = await database.find_one("user_wallets", {"$or": [{"_id": {"$in": id_set}}, {"userId": {"$in": id_set}}]}) or {}
    rw = await database.find_one(role_coll, {"$or": [{"_id": {"$in": id_set}}, {"userId": {"$in": id_set}}, {"partnerId": {"$in": id_set}}, {"riderId": {"$in": id_set}}]}) or {}
    app_wallet = None
    if e_type == "customer":
        wlt_ids = [f"wlt-{x}" for x in id_set] + id_set
        app_wallet = await database.find_one(
            "wallets",
            {"$or": [{"_id": {"$in": wlt_ids}}, {"user_id": {"$in": id_set}}]},
        )

    if e_type == "customer" and app_wallet is not None and app_wallet.get("balance") is not None:
        current_balance = round(float(app_wallet.get("balance") or 0.0), 2)
    elif rw.get("balance") is not None:
        current_balance = round(float(rw.get("balance") or 0.0), 2)
    else:
        current_balance = round(float(uw.get("balance") or 0.0), 2)

    t_low = tx_type.lower().strip()
    if t_low != "credit" and abs(float(amount)) > current_balance:
        raise ValueError(f"Insufficient customer wallet balance (available ₹{current_balance:,.2f})")

    delta = float(amount) if t_low == "credit" else -abs(float(amount))
    new_balance = round(max(0.0, current_balance + delta), 2)

    await database.update(
        "user_wallets",
        {"_id": cid},
        {"_id": cid, "userId": cid, "balance": new_balance, "updatedAt": now},
        upsert=True,
    )
    if role_coll != "user_wallets":
        role_key = "partnerId" if e_type == "partner" else ("riderId" if e_type == "rider" else "userId")
        await database.update(
            role_coll,
            {"_id": cid},
            {"_id": cid, role_key: cid, "balance": new_balance, "updatedAt": now},
            upsert=True,
        )

    tx_id = f"tx_crm_{uuid.uuid4().hex[:10]}"

    if e_type == "customer":
        wlt_doc_id = str((app_wallet or {}).get("_id") or f"wlt-{cid}")
        await database.update(
            "wallets",
            {"_id": wlt_doc_id},
            {
                "_id": wlt_doc_id,
                "user_id": cid,
                "balance": new_balance,
                "pending_balance": float((app_wallet or {}).get("pending_balance") or 0.0),
                "reward_balance": float((app_wallet or {}).get("reward_balance") or 0.0),
                "membership_credits": float((app_wallet or {}).get("membership_credits") or 0.0),
                "currency": str((app_wallet or {}).get("currency") or "INR"),
                "created_at": str((app_wallet or {}).get("created_at") or now),
                "updated_at": now,
            },
            upsert=True,
        )
        cust_kind = tx_kind or ("refund" if "refund" in (reason or "").lower() else "admin-adjustment")
        cust_title = tx_title or (
            "Refund Credited"
            if cust_kind == "refund"
            else ("Wallet Credited by QuickPress" if t_low == "credit" else "Wallet Debited by QuickPress")
        )
        await database.insert_one(
            "wallet_transactions",
            {
                "_id": f"wtx-{uuid.uuid4().hex[:12]}",
                "user_id": cid,
                "kind": cust_kind,
                "title": cust_title,
                "description": reason or cust_title,
                "amount": round(abs(float(amount)), 2),
                "direction": "credit" if t_low == "credit" else "debit",
                "status": "success",
                "balance_after": new_balance,
                "method": "wallet",
                "reference": tx_id,
                "created_at": now,
            },
        )
        try:
            from app.services import wallet_ledger as ledger

            await ledger.append_entry(
                account_id=cid,
                role="customer",
                direction="credit" if t_low == "credit" else "debit",
                reason="refund" if cust_kind == "refund" else "wallet-topup",
                amount=round(abs(float(amount)), 2),
                note=reason or cust_title,
                reference=tx_id,
                status="success",
            )
        except Exception:
            pass

    if e_type == "rider":
        await database.update(
            "rider_profiles",
            {"$or": [{"_id": {"$in": id_set}}, {"riderId": {"$in": id_set}}]},
            {"balance": new_balance, "walletBalance": new_balance, "updatedAt": now},
        )
        await database.insert_one(
            "wallet_ledger",
            {
                "_id": f"tx_rdr_{uuid.uuid4().hex[:8]}",
                "userId": cid,
                "riderId": cid,
                "type": f"crm_admin_{t_low}",
                "amount": delta,
                "balanceBefore": current_balance,
                "balanceAfter": new_balance,
                "reason": reason or "Admin CRM Adjustment",
                "createdAt": now,
            },
        )

    await database.insert_one(
        "admin_wallet_transactions",
        {
            "id": tx_id,
            "_id": tx_id,
            "userId": cid,
            "accountId": cid,
            "targetId": cid,
            "entityType": e_type,
            "role": e_type,
            "kind": f"Manual {t_low.capitalize()}",
            "amount": float(amount),
            "type": t_low,
            "reason": reason or "Admin CRM Adjustment",
            "status": "Completed",
            "adminId": admin_id,
            "adminName": admin_name,
            "balanceBefore": current_balance,
            "balanceAfter": new_balance,
            "createdAt": now,
        },
    )
    await database.insert_one(
        "admin_audit_logs",
        {
            "id": f"audit_{uuid.uuid4().hex[:10]}",
            "action": f"crm_wallet_{t_low}",
            "adminId": admin_id,
            "adminName": admin_name,
            "entityType": e_type,
            "entityId": cid,
            "amount": float(amount),
            "reason": reason,
            "createdAt": now,
        },
    )

    if e_type == "customer":
        try:
            from app.services.socket_service import broadcast_wallet_event

            for target_uid in id_set:
                await broadcast_wallet_event(
                    target_uid,
                    {"totalBalance": new_balance, "updatedAt": now},
                )
        except Exception:
            pass

    await invalidate_crm_and_admin_caches(cid)
    return {
        "status": "ok",
        "entityId": cid,
        "previousBalance": current_balance,
        "newBalance": new_balance,
        "transactionId": tx_id,
    }


async def sync_loyalty_adjustment(
    customer_id: str,
    points_delta: int,
    reason: str,
    *,
    admin_id: str,
    admin_name: str,
) -> Dict[str, Any]:
    cid, existing, linked_uids = await resolve_entity_records("customer", customer_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Customer not found")

    now = now_iso()
    id_set = list({cid, customer_id, *linked_uids})
    loy_acct = await database.find_one(
        "loyalty_accounts",
        {"$or": [{"_id": {"$in": id_set}}, {"userId": {"$in": id_set}}]},
    )
    loy = await database.find_one("user_loyalty", {"_id": cid}) or {}
    if loy_acct is not None and loy_acct.get("pointsBalance") is not None:
        old_pts = int(loy_acct.get("pointsBalance") or 0)
    elif loy.get("points") is not None:
        old_pts = int(loy.get("points") or 0)
    else:
        old_pts = int(existing.get("loyaltyPoints") or 0)

    if points_delta < 0 and abs(int(points_delta)) > old_pts:
        raise ValueError(f"Insufficient loyalty points (available {old_pts} pts)")

    new_pts = max(0, old_pts + int(points_delta))
    effective_delta = new_pts - old_pts
    level = (
        "Platinum Tier"
        if new_pts >= 1000
        else ("Gold Tier" if new_pts >= 500 else ("Silver Tier" if new_pts >= 200 else "Bronze Tier"))
    )

    acct_id = str((loy_acct or {}).get("_id") or cid)
    prev_earned = int((loy_acct or {}).get("lifetimeEarned") or 0)
    prev_redeemed = int((loy_acct or {}).get("lifetimeRedeemed") or 0)
    await database.update(
        "loyalty_accounts",
        {"_id": acct_id},
        {
            "_id": acct_id,
            "userId": cid,
            "pointsBalance": new_pts,
            "pendingPoints": int((loy_acct or {}).get("pendingPoints") or 0),
            "lifetimeEarned": prev_earned + max(0, effective_delta),
            "lifetimeRedeemed": prev_redeemed + max(0, -effective_delta),
            "createdAt": str((loy_acct or {}).get("createdAt") or now),
            "updatedAt": now,
        },
        upsert=True,
    )
    await database.insert_one(
        "loyalty_ledger",
        {
            "_id": f"lgt-{uuid.uuid4().hex[:12]}",
            "userId": cid,
            "kind": "admin_adjustment",
            "points": effective_delta,
            "newPoints": new_pts,
            "reason": reason or "Admin Loyalty Adjustment",
            "actor": admin_name,
            "description": (
                f"{'Credited' if effective_delta >= 0 else 'Deducted'} {abs(effective_delta)} loyalty points"
                + (f": {reason}" if reason else "")
            ),
            "createdAt": now,
        },
    )

    await database.update(
        "user_loyalty",
        {"_id": cid},
        {"_id": cid, "userId": cid, "points": new_pts, "level": level, "updatedAt": now},
        upsert=True,
    )
    await database.update("users", {"_id": {"$in": id_set}}, {"loyaltyPoints": new_pts, "loyaltyLevel": level, "updatedAt": now})
    await database.update("customers", {"_id": {"$in": id_set}}, {"loyaltyPoints": new_pts, "loyaltyLevel": level, "updatedAt": now})
    await database.insert_one(
        "admin_audit_logs",
        {
            "id": f"audit_{uuid.uuid4().hex[:10]}",
            "action": "crm_loyalty_adjusted",
            "adminId": admin_id,
            "adminName": admin_name,
            "entityType": "customer",
            "entityId": cid,
            "pointsDelta": effective_delta,
            "newPoints": new_pts,
            "reason": reason,
            "createdAt": now,
        },
    )

    for target_uid in id_set:
        await _emit_socket_safe("loyalty.updated", {"pointsBalance": new_pts, "updatedAt": now}, room=f"user:{target_uid}")
        await _emit_socket_safe("loyalty.updated", {"pointsBalance": new_pts, "updatedAt": now}, room=f"customer:{target_uid}")

    await invalidate_crm_and_admin_caches(cid)
    return {"ok": True, "entityId": cid, "previousPoints": old_pts, "newPoints": new_pts, "level": level}


async def sync_entity_status(
    entity_type: str,
    entity_id: str,
    new_status: str,
    *,
    reason: Optional[str],
    admin_id: str,
    admin_name: str,
) -> Dict[str, Any]:
    st = new_status.lower().strip()
    if st not in ("active", "approved", "suspended", "blocked", "inactive", "rejected"):
        raise HTTPException(status_code=400, detail="Invalid status.")

    e_type = entity_type.lower().strip()
    cid, _, linked_uids = await resolve_entity_records(e_type, entity_id)
    now = now_iso()
    eff_reason = reason or f"Updated to {st} via Admin CRM"

    if e_type == "customer":
        norm_st = "active" if st in ("active", "approved") else st
        is_restr = norm_st in ("blocked", "suspended")
        id_set = list({cid, entity_id, *linked_uids})
        user_status_patch: Dict[str, Any] = {
            "status": norm_st,
            "statusReason": None if norm_st == "active" else eff_reason,
            "statusUpdatedAt": now,
        }
        if norm_st == "active":
            user_status_patch.update({
                "suspensionReason": None,
                "blockReason": None,
                "suspendedAt": None,
                "blockedAt": None,
                "active_session_id": None,
            })
        elif norm_st == "suspended":
            user_status_patch.update({"suspensionReason": eff_reason, "suspendedAt": now})
        elif norm_st == "blocked":
            user_status_patch.update({"blockReason": eff_reason, "blockedAt": now})

        cust_status_patch: Dict[str, Any] = {
            "status": norm_st,
            "isBlocked": norm_st == "blocked",
            "isSuspended": norm_st == "suspended",
            "statusReason": None if norm_st == "active" else eff_reason,
            "suspensionReason": eff_reason if norm_st == "suspended" else None,
            "blockReason": eff_reason if norm_st == "blocked" else None,
            "statusUpdatedAt": now,
        }
        await database.update(
            "users",
            {"$or": [{"_id": {"$in": id_set}}, {"id": {"$in": id_set}}]},
            user_status_patch,
        )
        await database.update(
            "customers",
            {"$or": [{"_id": {"$in": id_set}}, {"id": {"$in": id_set}}, {"user_id": {"$in": id_set}}]},
            cust_status_patch,
        )
        await database.update("admin_customers", {"_id": {"$in": id_set}}, cust_status_patch)
        if is_restr:
            await revoke_entity_sessions("customer", cid, admin_id=admin_id, admin_name=admin_name, log_audit=False)
            for uid in id_set:
                await _emit_socket_safe(
                    "account.restricted",
                    {"role": "customer", "userId": uid, "entityId": cid, "accountStatus": norm_st, "reason": eff_reason},
                    room=f"user:{uid}",
                )
        else:
            for uid in id_set:
                await _emit_socket_safe(
                    "account.unblocked",
                    {"role": "customer", "userId": uid, "entityId": cid, "accountStatus": "active"},
                    room=f"user:{uid}",
                )
    elif e_type == "rider":
        norm_st = "active" if st in ("active", "approved") else st
        await admin_rider_repository.set_status(cid, norm_st, reason=eff_reason)
        if norm_st in ("blocked", "suspended", "rejected"):
            await revoke_entity_sessions("rider", cid, admin_id=admin_id, admin_name=admin_name, log_audit=False)
            id_set = list({cid, entity_id, *linked_uids})
            for target in id_set:
                await _emit_socket_safe(
                    "account.restricted",
                    {"role": "rider", "entityId": cid, "accountStatus": norm_st, "reason": eff_reason},
                    room=f"rider:{target}",
                )
                await _emit_socket_safe(
                    "account.restricted",
                    {"role": "rider", "entityId": cid, "accountStatus": norm_st, "reason": eff_reason},
                    room=f"user:{target}",
                )
    elif e_type == "partner":
        norm_st = "active" if st in ("active", "approved") else st
        id_filter = {"$or": [{"_id": cid}, {"id": cid}, {"partnerId": cid}]}
        if norm_st == "active":
            await admin_partner_repository.unblock(cid, eff_reason or "Activated via Admin CRM", admin_id)
            p_patch = {"status": "active", "isOpen": True, "isStoreOpen": True, "isVerified": True, "statusReason": None, "updatedAt": now}
        elif norm_st == "suspended":
            await admin_partner_repository.suspend(cid, eff_reason, now[:10], now[:10], eff_reason, admin_id)
            p_patch = {"status": "suspended", "isOpen": False, "isStoreOpen": False, "statusReason": eff_reason, "updatedAt": now}
            await revoke_entity_sessions("partner", cid, admin_id=admin_id, admin_name=admin_name, log_audit=False)
        elif norm_st == "blocked":
            await admin_partner_repository.block(cid, eff_reason, eff_reason, admin_id)
            p_patch = {"status": "blocked", "isOpen": False, "isStoreOpen": False, "statusReason": eff_reason, "updatedAt": now}
            await revoke_entity_sessions("partner", cid, admin_id=admin_id, admin_name=admin_name, log_audit=False)
        else:
            p_patch = {"status": norm_st, "isOpen": False, "isStoreOpen": False, "statusReason": eff_reason, "updatedAt": now}

        await database.update("partner_profiles", id_filter, p_patch)
        await database.update("partners", id_filter, p_patch)
        await database.update("admin_partners", id_filter, p_patch)
        await database.update("stores", id_filter, p_patch)
        await database.update("catalog_partners", id_filter, p_patch)
        await database.update("partner_settings", {"_id": cid}, p_patch, upsert=True)
        if linked_uids:
            await database.update(
                "users",
                {"_id": {"$in": linked_uids}},
                {"status": norm_st, "statusReason": None if norm_st == "active" else eff_reason, "active_session_id": None if norm_st == "active" else None},
            )
        if norm_st in ("suspended", "blocked"):
            await _emit_socket_safe(
                "account.restricted",
                {"role": "partner", "entityId": cid, "accountStatus": norm_st, "reason": eff_reason},
                room=f"partner:{cid}",
            )
            for uid in linked_uids:
                await _emit_socket_safe(
                    "account.restricted",
                    {"role": "partner", "entityId": cid, "userId": uid, "accountStatus": norm_st, "reason": eff_reason},
                    room=f"user:{uid}",
                )
        await _emit_socket_safe("partner.status_changed", {"partnerId": cid, "id": cid, **p_patch})

    await database.insert_one(
        "admin_audit_logs",
        {
            "id": f"audit_{uuid.uuid4().hex[:10]}",
            "action": f"crm_status_change_to_{st}",
            "adminId": admin_id,
            "adminName": admin_name,
            "entityType": e_type,
            "entityId": cid,
            "newStatus": st,
            "reason": eff_reason,
            "createdAt": now,
        },
    )

    await invalidate_crm_and_admin_caches(cid)
    return {"status": "ok", "entityId": cid, "newStatus": st}


async def sync_kyc_review(
    entity_type: str,
    entity_id: str,
    decision: str,
    *,
    reason: Optional[str],
    rejected_documents: Optional[List[str]],
    admin_id: str,
    admin_name: str,
) -> Dict[str, Any]:
    e_type = entity_type.lower().strip()
    cid, _, _ = await resolve_entity_records(e_type, entity_id)
    dec = decision.lower().strip()
    if dec not in ("verified", "approved", "active", "rejected"):
        raise HTTPException(status_code=400, detail="KYC decision must be verified/approved or rejected.")

    if e_type == "partner":
        target_st = "verified" if dec in ("verified", "approved", "active") else "rejected"
        res = await admin_partner_repository.update_kyc(cid, target_st, reason, admin_id)
        if rejected_documents:
            await database.update("partner_profiles", {"$or": [{"_id": cid}, {"partnerId": cid}]}, {"rejectedDocuments": rejected_documents})
        await invalidate_crm_and_admin_caches(cid)
        return {"ok": True, "entityId": cid, **res}
    elif e_type == "rider":
        target_st = "active" if dec in ("verified", "approved", "active") else "rejected"
        res = await admin_rider_repository.set_status(
            cid,
            target_st,
            reason=reason,
            rejected_documents=rejected_documents,
        )
        await invalidate_crm_and_admin_caches(cid)
        return {"ok": True, "entityId": cid, "rider": res}
    raise HTTPException(status_code=400, detail="KYC review is only applicable to Partners and Captains.")


async def revoke_entity_sessions(
    entity_type: str,
    entity_id: str,
    *,
    admin_id: str,
    admin_name: str,
    log_audit: bool = True,
) -> Dict[str, Any]:
    from app.db.repositories import refresh_tokens

    e_type = entity_type.lower().strip()
    cid, existing, linked_uids = await resolve_entity_records(e_type, entity_id)
    id_set = list({cid, entity_id, *linked_uids})
    now_dt = datetime.now(timezone.utc)
    now = now_dt.isoformat()
    revoked_sid = f"revoked_{uuid.uuid4().hex[:12]}"

    revoked_tokens_count = 0
    for uid in id_set:
        try:
            await refresh_tokens.revoke_all_for_user(uid)
            revoked_tokens_count += 1
        except Exception:
            pass
        u_doc = await database.find_one("users", {"$or": [{"_id": uid}, {"id": uid}]})
        if u_doc and u_doc.get("firebase_uid"):
            try:
                from app.core.firebase import revoke_refresh_tokens

                revoke_refresh_tokens(str(u_doc["firebase_uid"]))
            except Exception:
                pass

    await database.update(
        "users",
        {"$or": [{"_id": {"$in": id_set}}, {"id": {"$in": id_set}}, {"linked_id": cid}]},
        {
            "active_session_id": revoked_sid,
            "logged_out_at": now_dt,
            "fcm_tokens": [],
            "fcm_token": None,
            "updatedAt": now,
        },
    )
    if e_type == "rider":
        await database.update(
            "rider_profiles",
            {"$or": [{"_id": cid}, {"riderId": cid}]},
            {"activeSessionId": revoked_sid, "isOnline": False, "updatedAt": now},
        )
        await _emit_socket_safe("rider.force_logout", {"riderId": cid, "reason": "Revoked by Admin CRM"}, room=f"rider:{cid}")
        await _emit_socket_safe("rider.force_logout", {"riderId": cid, "reason": "Revoked by Admin CRM"}, room=f"rider_{cid}")
    for uid in id_set:
        await _emit_socket_safe("auth:force_logout", {"userId": uid, "reason": "Revoked by Admin CRM"}, room=f"user:{uid}")

    if log_audit:
        await database.insert_one(
            "admin_audit_logs",
            {
                "id": f"audit_{uuid.uuid4().hex[:10]}",
                "action": "crm_sessions_revoked",
                "adminId": admin_id,
                "adminName": admin_name,
                "entityType": e_type,
                "entityId": cid,
                "revokedAt": now,
                "createdAt": now,
            },
        )

    await invalidate_crm_and_admin_caches(cid)
    return {"ok": True, "entityId": cid, "revokedAt": now, "accountsCleared": len(id_set)}


async def anonymize_dpdp_entity(
    entity_type: str,
    entity_id: str,
    reason: str,
    *,
    admin_id: str,
    admin_name: str,
) -> Dict[str, Any]:
    """Execute DPDP Act 2023 Section 12 Right-to-Erasure (anonymizes PII, retains GST ledger IDs)."""
    e_type = entity_type.lower().strip()
    cid, existing, linked_uids = await resolve_entity_records(e_type, entity_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Entity not found")

    now = now_iso()
    short_hash = uuid.uuid4().hex[:8]
    anon_name = f"Anonymized {e_type.title()} #{short_hash}"
    anon_email = f"erased-{short_hash}@dpdp-erased.invalid"
    anon_phone = f"+0000{short_hash[:6]}"
    id_set = list({cid, entity_id, *linked_uids})

    await revoke_entity_sessions(e_type, cid, admin_id=admin_id, admin_name=admin_name, log_audit=False)

    pii_patch = {
        "name": anon_name,
        "fullName": anon_name,
        "display_name": anon_name,
        "ownerName": anon_name,
        "phone": anon_phone,
        "email": anon_email,
        "address": "Anonymized under DPDP Section 12",
        "aadhaar": None,
        "aadhaarNumber": None,
        "aadhaarFront": None,
        "aadhaarBack": None,
        "panCard": None,
        "selfieUrl": None,
        "profilePhoto": None,
        "photo_url": None,
        "emergencyContact": None,
        "emergencyContactPhone": None,
        "status": "erased",
        "dpdpErased": True,
        "dpdpErasedAt": now,
        "dpdpErasureReason": reason or "DPDP Section 12 Statutory Request",
        "updatedAt": now,
    }

    await database.update("users", {"_id": {"$in": id_set}}, pii_patch)
    if e_type == "customer":
        await database.update(
            "customers",
            {"$or": [{"_id": {"$in": id_set}}, {"user_id": {"$in": id_set}}]},
            pii_patch,
        )
        col_addr = database.collection("customer_addresses")
        if hasattr(col_addr, "delete_many"):
            await col_addr.delete_many({"userId": {"$in": id_set}})
    elif e_type == "rider":
        id_filter = {"$or": [{"_id": cid}, {"riderId": cid}]}
        await database.update("rider_profiles", id_filter, pii_patch)
        await database.update("admin_riders", id_filter, pii_patch)
        await database.update("riders", {"$or": [{"_id": cid}, {"rider_id": cid}]}, {"name": anon_name, "phone": anon_phone, "status": "erased", "is_available": False})
    elif e_type == "partner":
        id_filter = {"$or": [{"_id": cid}, {"partnerId": cid}]}
        await database.update("partner_profiles", id_filter, pii_patch)
        await database.update("partners", id_filter, pii_patch)
        await database.update("admin_partners", id_filter, pii_patch)
        await database.update("stores", id_filter, {**pii_patch, "isOpen": False, "isStoreOpen": False})
        await database.update("catalog_partners", id_filter, {"status": "erased", "isOpen": False})

    await database.insert_one(
        "dpdp_erasure_logs",
        {
            "id": f"dpdp_{short_hash}",
            "entityType": e_type,
            "entityId": cid,
            "reason": reason or "DPDP Section 12 Statutory Erasure",
            "executedBy": admin_id,
            "executedByName": admin_name,
            "executedAt": now,
            "financialInvoicesPreserved": True,
        },
    )
    await database.insert_one(
        "admin_audit_logs",
        {
            "id": f"audit_{uuid.uuid4().hex[:10]}",
            "action": "crm_dpdp_statutory_erasure",
            "adminId": admin_id,
            "adminName": admin_name,
            "entityType": e_type,
            "entityId": cid,
            "reason": reason or "DPDP Section 12 Statutory Erasure",
            "createdAt": now,
        },
    )

    await invalidate_crm_and_admin_caches(cid)
    return {"ok": True, "entityId": cid, "dpdpErased": True, "erasedAt": now, "financialInvoicesPreserved": True}

