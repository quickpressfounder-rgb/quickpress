"""Tests verifying 100% canonical order status & label parity across Customer, Partner, and Rider projections."""

from app.db.order_repositories import order_repository
from app.services import order_lifecycle as lifecycle


def _sample_order(status: str) -> dict:
    return {
        "_id": "ord-parity-1",
        "id": "ord-parity-1",
        "code": "QP-9999",
        "userId": "usr-cust-1",
        "status": status,
        "createdAt": "2026-12-08T10:00:00Z",
        "updatedAt": "2026-12-08T10:05:00Z",
        "customer": {"id": "usr-cust-1", "name": "Aarav", "phone": "+919999999999"},
        "partner": {"id": "prt-1", "name": "QuickPress Store"},
        "rider": {"id": "rdr-1", "name": "Ravi Captain", "phone": "+918888888888"},
        "address": {"label": "Home", "line": "12 MG Road", "city": "Kasganj", "phone": "+919999999999"},
        "totals": {"grandTotal": 499},
        "items": [{"id": "i1", "name": "Wash & Fold", "qty": 2, "price": 249}],
        "payment": {"mode": "online", "paid": True},
        "otp": {"pickup": {"code": "1234"}, "dispatch": {"code": "5678"}, "delivery": {"code": "4321"}},
    }


def test_canonical_status_and_label_match_across_customer_partner_rider():
    statuses = [
        lifecycle.PLACED,
        lifecycle.PARTNER_ACCEPTED,
        lifecycle.PICKUP_RIDER_ASSIGNED,
        lifecycle.PICKUP_RIDER_ACCEPTED,
        lifecycle.PICKED_UP,
        lifecycle.IN_TRANSIT_TO_STORE,
        lifecycle.AT_PARTNER,
        lifecycle.PROCESSING,
        lifecycle.WASHING,
        lifecycle.IRONING,
        lifecycle.READY_FOR_DELIVERY,
        lifecycle.DELIVERY_RIDER_ASSIGNED,
        lifecycle.DELIVERY_RIDER_ACCEPTED,
        lifecycle.DISPATCH_OTP_PENDING,
        lifecycle.OUT_FOR_DELIVERY,
        lifecycle.DELIVERY_OTP_PENDING,
        lifecycle.DELIVERED,
        lifecycle.CANCELLED,
    ]

    for st in statuses:
        raw = _sample_order(st)
        cust_resp = order_repository._to_order_response(raw)
        partner_resp = lifecycle.to_partner_order(raw)
        rider_resp = lifecycle.to_rider_delivery(raw)

        assert cust_resp.canonicalStatus == partner_resp["canonicalStatus"] == rider_resp["canonicalStatus"]
        assert cust_resp.statusLabel == partner_resp["statusLabel"] == rider_resp["statusLabel"]
        assert cust_resp.zomatoStage == partner_resp["zomatoStage"] == rider_resp["zomatoStage"]

    # Specifically verify Partner status no longer flattens out_for_delivery -> ready or pickup_rider_assigned -> accepted
    assert lifecycle.to_partner_order(_sample_order(lifecycle.PICKUP_RIDER_ASSIGNED))["status"] == "pickup_pending"
    assert lifecycle.to_partner_order(_sample_order(lifecycle.OUT_FOR_DELIVERY))["status"] == "out_for_delivery"
    assert lifecycle.to_partner_order(_sample_order(lifecycle.DELIVERY_OTP_PENDING))["status"] == "out_for_delivery"
    assert lifecycle.to_partner_order(_sample_order(lifecycle.OUT_FOR_DELIVERY))["zomatoStage"] == "out_for_delivery"

