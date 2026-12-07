"""Tests for upgraded Rider Help Center tickets, photo/GPS messages, and Admin-only resolve."""

import uuid
import pytest

from app.db.admin_repositories import support_repository as admin_support_repo
from app.db.support_repositories import SupportError, support_repository
from app.models.support import CreateTicketPayload, TicketLocation, TicketReplyPayload
from app.models.user import Role, User, UserStatus


def _make_rider() -> User:
    uid = f"usr-rdr-{uuid.uuid4().hex[:6]}"
    return User(
        id=uid,
        firebase_uid=f"fb-{uuid.uuid4().hex[:6]}",
        role=Role.rider,
        phone="+919876540001",
        display_name="Captain Vikram",
        status=UserStatus.active,
        is_verified=True,
    )


def _make_admin() -> User:
    return User(
        id="usr-admin-help",
        firebase_uid="fb-admin-help",
        role=Role.admin,
        phone="+919999990001",
        display_name="Ops Admin",
        status=UserStatus.active,
        is_verified=True,
    )


@pytest.mark.asyncio
async def test_rider_ticket_photo_gps_and_admin_only_resolve():
    rider = _make_rider()
    admin = _make_admin()

    created = await support_repository.create_ticket(
        rider,
        CreateTicketPayload(
            category="payment",
            subject="Payout & Wallet · Payout Not Credited",
            description="",
            attachmentUrl="https://cdn.example.com/payout-proof.jpg",
            photos=["https://cdn.example.com/payout-proof.jpg"],
            location=TicketLocation(lat=27.812, lng=78.648, address="Kasganj Hub"),
            callbackRequested=True,
        ),
    )

    assert created.status == "open"
    assert created.location is not None and created.location.lat == pytest.approx(27.812)
    assert created.attachmentUrl == "https://cdn.example.com/payout-proof.jpg"
    assert any(m.author == "rider" for m in created.messages)

    # Rider sends photo-only reply & location-only reply cleanly
    after_photo = await support_repository.reply(
        rider,
        created.id,
        TicketReplyPayload(
            body="",
            attachmentUrl="https://cdn.example.com/door-photo.jpg",
            photos=["https://cdn.example.com/door-photo.jpg"],
        ),
    )
    assert any(m.attachmentUrl == "https://cdn.example.com/door-photo.jpg" for m in after_photo.messages)

    after_gps = await support_repository.reply(
        rider,
        created.id,
        TicketReplyPayload(
            body="",
            location=TicketLocation(lat=27.815, lng=78.651, address="Drop Gate"),
        ),
    )
    assert any(m.location and m.location.address == "Drop Gate" for m in after_gps.messages)

    # Admin sees media/location via admin_support_repo.get()
    admin_view = await admin_support_repo.get(created.id)
    assert admin_view is not None
    assert admin_view["role"] == "Rider"
    assert any(r.get("location") for r in admin_view["replies"])
    assert any(r.get("attachmentUrl") == "https://cdn.example.com/door-photo.jpg" for r in admin_view["replies"])

    # Admin reply syncs to support_tickets / Captain ticket view
    await admin_support_repo.reply(
        ticket_id=created.id,
        body="Checking your bank payout ref now.",
        is_internal=False,
        admin_user=admin,
    )
    rider_view_after_admin_reply = await support_repository.get_ticket(rider, created.id)
    assert any("Checking your bank payout ref now." in m.body for m in rider_view_after_admin_reply.messages)

    # Admin resolves ticket -> Rider sees resolved and cannot reply anymore
    await admin_support_repo.update_status(
        ticket_id=created.id,
        new_status="Resolved",
        admin_user=admin,
        resolution_reason="Settled",
    )
    resolved_view = await support_repository.get_ticket(rider, created.id)
    assert resolved_view.status == "resolved"

    with pytest.raises(SupportError) as exc_info:
        await support_repository.reply(rider, created.id, TicketReplyPayload(body="Still open?"))
    assert exc_info.value.status_code == 409

