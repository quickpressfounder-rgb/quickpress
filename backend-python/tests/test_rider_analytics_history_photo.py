from __future__ import annotations

from datetime import datetime, timezone
import asyncio

from app.api.rider import _extract_rider_photo
from app.db.client import database
from app.db.rider_repositories import (
    WALLET_TXNS,
    rider_analytics_repository,
    rider_delivery_repository,
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def test_extract_rider_photo_rejects_placeholders_and_reads_all_real_sources():
    assert _extract_rider_photo(None, {"photoUrl": "/captain_profile_real.jpg"}, {}, {}) == ""
    assert (
        _extract_rider_photo(
            None,
            {"profilePhoto": "https://cdn.example.com/cap-1.jpg"},
            {},
            {},
        )
        == "https://cdn.example.com/cap-1.jpg"
    )
    assert (
        _extract_rider_photo(
            None,
            {"documents": [{"id": "selfie", "documentUrl": "https://cdn.example.com/selfie.jpg"}]},
            {},
            {},
        )
        == "https://cdn.example.com/selfie.jpg"
    )
    assert (
        _extract_rider_photo(
            None,
            {"photoUrl": ""},
            {},
            {"photo_url": "/uploads/rider_123.jpg"},
        )
        == "/uploads/rider_123.jpg"
    )


def test_rider_history_and_analytics_real_aggregation():
    async def _run():
        rider_id = "CAP-998877"
        alt_rider_id = "rdr-998877"
        now_iso = _now_iso()

        await database.delete_many("customer_orders", {})
        await database.delete_many(WALLET_TXNS, {})
        await database.delete_many("rider_offers", {})
        await database.delete_many("ride_assignments", {})
        await database.delete_many("order_reviews", {})

        # 1. Completed full delivery with real wallet credit
        await database.insert(
            "customer_orders",
            {
                "_id": "ord-hist-1",
                "id": "ord-hist-1",
                "code": "QP9001",
                "status": "delivered",
                "riderId": rider_id,
                "rider": {"id": rider_id, "name": "Ramesh"},
                "partnerName": "Fresh Press",
                "customerName": "Anil",
                "distanceKm": 3.4,
                "durationMinutes": 24,
                "paymentMode": "upi",
                "deliveredAt": now_iso,
                "createdAt": now_iso,
                "updatedAt": now_iso,
            },
        )
        await database.insert(
            WALLET_TXNS,
            {
                "_id": "tx-1",
                "riderId": rider_id,
                "orderId": "ord-hist-1",
                "orderCode": "QP9001",
                "direction": "credit",
                "kind": "trip",
                "title": "Round Trip Payout",
                "amount": 72.0,
                "date": now_iso,
            },
        )
        await database.insert(
            WALLET_TXNS,
            {
                "_id": "tx-1-tip",
                "riderId": rider_id,
                "orderId": "ord-hist-1",
                "orderCode": "QP9001",
                "direction": "credit",
                "kind": "tip",
                "title": "Customer Tip",
                "amount": 15.0,
                "date": now_iso,
            },
        )

        # 2. Pickup leg settled + rider opted out while order is washing at store
        await database.insert(
            "customer_orders",
            {
                "_id": "ord-hist-2",
                "id": "ord-hist-2",
                "code": "QP9002",
                "status": "processing",
                "pickupRiderId": alt_rider_id,
                "originalRiderId": rider_id,
                "riderDeliveryOptOut": True,
                "pickupLegSettled": True,
                "pickupLegPayout": 35.0,
                "droppedAtPartnerAt": now_iso,
                "distanceKm": 1.8,
                "durationMinutes": 18,
                "partnerName": "Clean Hub",
                "customerName": "Suresh",
                "createdAt": now_iso,
                "updatedAt": now_iso,
            },
        )
        await database.insert(
            WALLET_TXNS,
            {
                "_id": "tx-2",
                "riderId": alt_rider_id,
                "orderId": "ord-hist-2",
                "orderCode": "QP9002",
                "direction": "credit",
                "kind": "pickup_fare",
                "title": "Pickup Leg Payout",
                "amount": 35.0,
                "date": now_iso,
            },
        )

        # 3. Active washing order where same rider still holds delivery leg
        await database.insert(
            "customer_orders",
            {
                "_id": "ord-hist-3",
                "id": "ord-hist-3",
                "code": "QP9003",
                "status": "processing",
                "riderId": rider_id,
                "rider": {"id": rider_id},
                "pickupLegSettled": True,
                "pickupLegPayout": 35.0,
                "droppedAtPartnerAt": now_iso,
                "distanceKm": 2.0,
                "partnerName": "Clean Hub",
                "customerName": "Ravi",
                "createdAt": now_iso,
                "updatedAt": now_iso,
            },
        )

        # 4. Missed offer in rider_offers using alt rider id format
        await database.insert(
            "rider_offers",
            {
                "_id": "off-missed-1",
                "orderId": "ord-missed-4",
                "orderCode": "QP9004",
                "riderId": alt_rider_id,
                "status": "declined",
                "estimatedEarning": 40.0,
                "distanceKm": 2.1,
                "createdAt": now_iso,
                "updatedAt": now_iso,
            },
        )

        # 5. Geofence-excluded order must stay excluded
        await database.insert(
            "customer_orders",
            {
                "_id": "ord-excluded-5",
                "id": "ord-excluded-5",
                "code": "QP9005",
                "status": "delivered",
                "riderId": rider_id,
                "rider": {"id": rider_id},
                "rideCountExcluded": True,
                "deliveredAt": now_iso,
                "createdAt": now_iso,
                "updatedAt": now_iso,
            },
        )

        history = await rider_delivery_repository.history(rider_id)
        by_code = {item["code"]: item for item in history}

        assert by_code["QP9001"]["outcome"] == "completed"
        assert by_code["QP9001"]["amount"] == 87.0  # 72 + 15 tip
        assert by_code["QP9001"]["tipAmount"] == 15.0

        assert by_code["QP9002"]["outcome"] == "completed"
        assert by_code["QP9002"]["rideType"] == "Pickup Leg"
        assert by_code["QP9002"]["amount"] == 35.0

        assert by_code["QP9003"]["outcome"] == "processing"
        assert by_code["QP9003"]["pickupLegSettled"] is True

        assert by_code["QP9004"]["outcome"] == "missed"
        assert by_code["QP9005"]["outcome"] == "excluded"
        assert by_code["QP9005"]["amount"] == 0.0

        summary = await rider_analytics_repository.summary(rider_id, period="today")
        assert summary["tripsCompleted"] == 2
        assert summary["inProcessTrips"] == 1
        assert summary["tripsMissed"] == 1
        assert summary["offersAccepted"] == 3
        assert summary["offersTotal"] == 4
        assert summary["acceptanceRate"] == 75.0
        assert summary["completionRate"] == 100.0
        assert summary["onTimeRate"] == 100.0
        assert summary["totalReviews"] == 0
        assert summary["customerRating"] == 0.0
        assert summary["totalEarnings"] == 122.0
        bk = summary["breakdown"]
        assert round(
            bk["baseFare"] + bk["distancePay"] + bk["surgeBonus"] + bk["questBonus"] + bk["qualityBonus"] + bk["tipAmount"],
            2,
        ) == 122.0
        assert len(summary["trends"]) == 4

    asyncio.run(_run())

