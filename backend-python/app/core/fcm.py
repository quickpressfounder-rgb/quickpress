"""Firebase Cloud Messaging (FCM) — Real push notification dispatcher for QuickPress.

Sends real push notifications to Android / iOS / Web clients with deep linking.
"""

from __future__ import annotations

import datetime
import logging
from typing import Any, Dict, List, Optional, Union

from app.core.firebase import _firebase_app
from app.db.client import database

logger = logging.getLogger(__name__)


def resolve_webpush_https_link(raw_url: Optional[str], role: Optional[str] = None) -> str:
    """Resolve any deep-link path into a valid https:// URL required by Firebase WebpushFCMOptions."""
    raw = str(raw_url or "/").strip()
    if raw.startswith("https://"):
        return raw
    role_norm = str(role or "customer").strip().lower()
    if role_norm == "partner":
        origin = "https://quickpress.online"
    elif role_norm in ("admin", "super_admin", "operations", "finance", "support"):
        origin = "https://ops.withquickpress.com"
    else:
        origin = "https://app.withquickpress.com"
    if raw.startswith("http://"):
        # Upgrade plain http only when targeting a known QuickPress origin; otherwise fall back safely
        rest = raw[len("http://"):]
        if rest.startswith(("withquickpress.com", "app.withquickpress.com", "quickpress.online", "ops.withquickpress.com")):
            return f"https://{rest}"
        return f"{origin}/"
    path = "/" + raw.lstrip("/")
    return f"{origin}{path}"


async def register_fcm_token(user_id: str, fcm_token: str, device_type: str = "web") -> None:
    """Register or update an FCM token across all matching user, partner, and rider records (multi-device safe)."""
    if not user_id or not fcm_token:
        return
    try:
        uid_str = str(user_id).strip()
        # 1. Update all matching users records (up to 10 active device tokens per user)
        matched_users = await database.find_many(
            "users",
            {"$or": [{"_id": uid_str}, {"linked_id": uid_str}, {"linked_partner_id": uid_str}]},
        ) or []

        # Resolve linked profile docs too so multi-phone logins on same Store or Captain share all device tokens
        pp = await database.find_one(
            "partner_profiles",
            {"$or": [{"_id": uid_str}, {"partnerId": uid_str}, {"partner_id": uid_str}, {"userId": uid_str}]},
        )
        if pp and pp.get("userId") and not matched_users:
            extra_u = await database.find_one("users", {"_id": str(pp["userId"])})
            if extra_u:
                matched_users.append(extra_u)

        rp = await database.find_one(
            "rider_profiles",
            {"$or": [{"_id": uid_str}, {"riderId": uid_str}, {"rider_id": uid_str}, {"userId": uid_str}]},
        )
        if rp and rp.get("userId") and not matched_users:
            extra_u = await database.find_one("users", {"_id": str(rp["userId"])})
            if extra_u:
                matched_users.append(extra_u)

        seen_user_ids: set[str] = set()
        for user in matched_users:
            doc_id = str(user.get("_id") or user.get("id") or "")
            if not doc_id or doc_id in seen_user_ids:
                continue
            seen_user_ids.add(doc_id)
            is_rider_user = str(user.get("role") or "").lower() == "rider"
            if is_rider_user:
                # Single-device Rider policy: keep only the newest active phone's FCM token
                tokens = [fcm_token]
            else:
                tokens = [t for t in (user.get("fcm_tokens") or []) if t]
                if fcm_token in tokens:
                    tokens = [t for t in tokens if t != fcm_token]
                tokens.append(fcm_token)
                tokens = tokens[-10:]
            await database.collection("users").update_one(
                {"_id": doc_id},
                {"$set": {"fcm_tokens": tokens, "fcm_token": fcm_token, "device_type": device_type}},
            )

        # 2. Also maintain multi-device fcm_tokens on partner_profiles / rider_profiles
        if pp:
            p_tokens = [t for t in (pp.get("fcm_tokens") or []) if t]
            if pp.get("fcm_token") and pp["fcm_token"] not in p_tokens:
                p_tokens.append(pp["fcm_token"])
            if fcm_token in p_tokens:
                p_tokens = [t for t in p_tokens if t != fcm_token]
            p_tokens.append(fcm_token)
            p_tokens = p_tokens[-10:]
            await database.collection("partner_profiles").update_one(
                {"_id": pp.get("_id")},
                {"$set": {"fcm_tokens": p_tokens, "fcm_token": fcm_token, "device_type": device_type}},
            )

        if rp:
            # Single-device Rider policy: replace previous phone's FCM token so replaced phones never keep ringing
            await database.collection("rider_profiles").update_one(
                {"_id": rp.get("_id")},
                {"$set": {"fcm_tokens": [fcm_token], "fcm_token": fcm_token, "device_type": device_type}},
            )
    except Exception as e:
        logger.warning("Failed to register FCM token for user %s: %s", user_id, e)


async def unregister_fcm_token(user_id: str, fcm_token: Optional[str] = None) -> None:
    """Unregister an FCM token on user logout."""
    if not user_id:
        return
    try:
        if fcm_token:
            user = await database.find_one("users", {"_id": user_id})
            if user:
                tokens = [t for t in (user.get("fcm_tokens") or []) if t != fcm_token]
                single_token = user.get("fcm_token")
                if single_token == fcm_token:
                    single_token = tokens[-1] if tokens else None
                await database.collection("users").update_one(
                    {"_id": user_id},
                    {
                        "$set": {"fcm_tokens": tokens, "fcm_token": single_token},
                        "$pull": {"fcm_tokens": fcm_token},
                    }
                )
        else:
            # Clear all tokens for this user
            await database.collection("users").update_one(
                {"_id": user_id},
                {"$set": {"fcm_tokens": [], "fcm_token": None}}
            )
    except Exception as e:
        logger.warning("Failed to unregister FCM token for user %s: %s", user_id, e)


async def send_fcm_push(
    user_id_or_ids: Union[str, List[str]],
    *,
    title: str,
    body: str,
    data: Optional[Dict[str, str]] = None,
    badge: Optional[int] = None,
    icon: Optional[str] = None,
    role: Optional[str] = None,
    explicit_tokens: Optional[List[str]] = None,
) -> int:
    """Send FCM push notification to one or multiple users.
    
    Returns the number of successfully delivered messages.
    """
    app = _firebase_app()
    if not app:
        logger.debug("Firebase App not initialized; skipping live FCM push.")
        return 0

    try:
        from firebase_admin import messaging
    except ImportError:
        logger.warning("firebase_admin.messaging not available.")
        return 0

    user_ids = [user_id_or_ids] if isinstance(user_id_or_ids, str) else user_id_or_ids
    if not user_ids and not explicit_tokens:
        return 0

    # Collect all FCM tokens across explicit tokens or matching users/profiles
    tokens: List[str] = []
    if explicit_tokens:
        for t in explicit_tokens:
            if t and t not in tokens:
                tokens.append(t)

    def _add_doc_tokens(doc: Optional[Dict[str, Any]]) -> None:
        if not doc:
            return
        for t in (doc.get("fcm_tokens") or []):
            if t and t not in tokens:
                tokens.append(t)
        single = doc.get("fcm_token")
        if single and single not in tokens:
            tokens.append(single)

    for uid in user_ids:
        if not uid:
            continue
        uid_str = str(uid).strip()
        try:
            u_list = await database.find_many(
                "users",
                {
                    "$or": [
                        {"_id": uid_str},
                        {"linked_id": uid_str},
                        {"linked_partner_id": uid_str},
                        {"firebase_uid": uid_str},
                    ]
                },
            ) or []
            if not u_list:
                u_single = await database.find_one("users", {"_id": uid_str})
                if u_single:
                    u_list = [u_single]
            for u in u_list:
                _add_doc_tokens(u)

            pp = await database.find_one(
                "partner_profiles",
                {"$or": [{"_id": uid_str}, {"partnerId": uid_str}, {"partner_id": uid_str}, {"userId": uid_str}]},
            )
            if pp:
                _add_doc_tokens(pp)
                if pp.get("userId"):
                    linked_u = await database.find_one("users", {"_id": str(pp["userId"])})
                    _add_doc_tokens(linked_u)

            rp = await database.find_one(
                "rider_profiles",
                {"$or": [{"_id": uid_str}, {"riderId": uid_str}, {"rider_id": uid_str}, {"userId": uid_str}]},
            )
            if rp:
                _add_doc_tokens(rp)
                if rp.get("userId"):
                    linked_u = await database.find_one("users", {"_id": str(rp["userId"])})
                    _add_doc_tokens(linked_u)
        except Exception:
            pass

    if not tokens:
        return 0

    # Clean data payload (FCM only accepts string values in data dict)
    clean_data: Dict[str, str] = {}
    if data:
        for k, v in data.items():
            if v is not None:
                clean_data[str(k)] = str(v)

    # Always ensure title and body are available inside data payload for native background handlers
    clean_data["title"] = str(title)
    clean_data["body"] = str(body)

    # Ensure click_action / deep link URL is present
    click_url = clean_data.get("url") or "/"
    if "url" in clean_data and "click_action" not in clean_data:
        clean_data["click_action"] = clean_data["url"]

    # Determine notification category: stop-ring, session-terminated, order cancellation, or urgent new order alarm
    target_role = (role or clean_data.get("role") or "customer").lower()
    is_stop_ring = clean_data.get("kind") == "order-stop-ring" or clean_data.get("type") == "order.stop_ring"
    is_session_terminated = (
        clean_data.get("kind") == "session-terminated"
        or clean_data.get("type") in ("rider.session_replaced", "session.terminated")
    )
    is_cancel = clean_data.get("kind") == "order-cancelled" or clean_data.get("type") in (
        "order.cancelled", "order_cancelled", "ride.cancelled"
    )
    is_urgent = (not is_cancel) and (not is_stop_ring) and (not is_session_terminated) and (
        target_role in ("partner", "rider", "captain")
        or clean_data.get("type") in ("new_order_offer", "order.rider_offer", "order-new", "dispatch.offer")
    )

    if is_session_terminated:
        clean_data["priority"] = "high"
    elif is_cancel and target_role in ("partner", "rider", "captain"):
        clean_data["channel_id"] = "quickpress_order_cancelled"
        clean_data["type"] = "order.cancelled"
        clean_data["kind"] = "order-cancelled"
        clean_data["priority"] = "high"
        clean_data["wake_screen"] = "true"
        clean_data["ring_bell"] = "cancel_bell"
        clean_data["sound"] = "qp_cancel_bell"
    elif is_urgent:
        clean_data["channel_id"] = clean_data.get("channel_id") or "quickpress_urgent_dispatch_v2"
        clean_data["priority"] = "high"
        clean_data["wake_screen"] = "true"
        clean_data["ring_bell"] = "true"
        clean_data["sound"] = "order_alarm"

    notification_icon = icon or "/favicon.png"
    notification = messaging.Notification(title=title, body=body, image=icon)

    # For urgent orders, cancel bell, stop_ring, and forced session logout on partner/rider apps,
    # omitting top-level notification guarantees Android invokes QuickPressFirebaseService.onMessageReceived()
    # directly even when minimized or killed.
    use_pure_data = (
        is_stop_ring
        or is_session_terminated
        or is_urgent
        or (is_cancel and target_role in ("partner", "rider", "captain"))
    )
    top_notification = None if use_pure_data else notification

    if is_stop_ring or is_session_terminated:
        android_config = messaging.AndroidConfig(
            priority="high",
            ttl=datetime.timedelta(seconds=60),
        )
        apns_config = messaging.APNSConfig(
            headers={"apns-priority": "5"},
            payload=messaging.APNSPayload(aps=messaging.Aps(content_available=True)),
        )
    elif is_cancel and target_role in ("partner", "rider", "captain"):
        android_config = messaging.AndroidConfig(
            priority="high",
            ttl=datetime.timedelta(seconds=120),
        )
        apns_config = messaging.APNSConfig(
            headers={"apns-priority": "10"},
            payload=messaging.APNSPayload(
                aps=messaging.Aps(
                    alert=messaging.ApsAlert(title=title, body=body),
                    sound="qp_cancel_bell.caf",
                    badge=badge or 1,
                    category="order_cancelled",
                    content_available=True,
                )
            ),
        )
    elif is_urgent:
        android_config = messaging.AndroidConfig(
            priority="high",
            ttl=datetime.timedelta(seconds=300),
        )
        apns_config = messaging.APNSConfig(
            headers={"apns-priority": "10"},
            payload=messaging.APNSPayload(
                aps=messaging.Aps(
                    alert=messaging.ApsAlert(title=title, body=body),
                    sound="order_alarm.caf",
                    badge=badge or 1,
                    category=clean_data.get("category", "order_alert"),
                    content_available=True,
                )
            ),
        )
    else:
        android_notification = messaging.AndroidNotification(
            channel_id="quickpress_orders",
            sound="default",
            default_sound=True,
            priority="high",
            visibility="private",
            icon="ic_notification",
            color="#2563eb",
            click_action=click_url or "FLUTTER_NOTIFICATION_CLICK",
        )
        android_config = messaging.AndroidConfig(
            priority="high",
            notification=android_notification,
        )
        apns_config = messaging.APNSConfig(
            payload=messaging.APNSPayload(
                aps=messaging.Aps(
                    sound="default",
                    badge=badge,
                    category=clean_data.get("category", "order"),
                )
            )
        )

    webpush_link = resolve_webpush_https_link(click_url, target_role)
    if is_stop_ring or is_session_terminated:
        # Data/headers-only web push so service worker closes stale notifications without showing a blank toast
        webpush_config = messaging.WebpushConfig(
            headers={"Urgency": "high"},
            data=clean_data,
        )
    else:
        webpush_config = messaging.WebpushConfig(
            headers={"Urgency": "high"} if is_urgent else None,
            notification=messaging.WebpushNotification(
                title=title,
                body=body,
                icon=notification_icon,
                badge="/favicon.png",
                require_interaction=is_urgent,
                vibrate=[500, 200, 500, 200, 1000] if is_urgent else [200, 100, 200],
                data={"url": click_url, **clean_data},
            ),
            fcm_options=messaging.WebpushFCMOptions(link=webpush_link),
        )

    sent_count = 0
    # Send individually or multicast
    if len(tokens) == 1:
        try:
            msg = messaging.Message(
                token=tokens[0],
                notification=top_notification,
                data=clean_data,
                android=android_config,
                apns=apns_config,
                webpush=webpush_config,
            )
            messaging.send(msg)
            sent_count += 1
        except Exception as err:
            logger.debug("Failed sending FCM to single token: %s", err)
    else:
        try:
            multicast = messaging.MulticastMessage(
                tokens=tokens[:500],
                notification=top_notification,
                data=clean_data,
                android=android_config,
                apns=apns_config,
                webpush=webpush_config,
            )
            response = messaging.send_each_for_multicast(multicast)
            sent_count = response.success_count
        except Exception as err:
            logger.debug("Failed sending multicast FCM: %s", err)

    return sent_count


async def send_topic_push(
    topic: str,
    *,
    title: str,
    body: str,
    data: Optional[Dict[str, str]] = None,
    icon: Optional[str] = None,
    role: Optional[str] = None,
) -> bool:
    """Send push notification to a subscribed topic (e.g. 'all_riders_kasganj', 'partners_kasganj')."""
    app = _firebase_app()
    if not app:
        return False

    try:
        from firebase_admin import messaging
    except ImportError:
        return False

    clean_data: Dict[str, str] = {str(k): str(v) for k, v in (data or {}).items() if v is not None}
    click_url = clean_data.get("url") or "/"
    webpush_link = resolve_webpush_https_link(click_url, role)

    notification = messaging.Notification(title=title, body=body, image=icon)
    msg = messaging.Message(
        topic=topic,
        notification=notification,
        data=clean_data,
        webpush=messaging.WebpushConfig(
            fcm_options=messaging.WebpushFCMOptions(link=webpush_link)
        ),
    )
    try:
        messaging.send(msg)
        return True
    except Exception as err:
        logger.warning("Failed sending topic push to %s: %s", topic, err)
        return False

