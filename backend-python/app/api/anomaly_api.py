"""Financial Anomaly & Risk Monitoring API Router for QuickPress.

Prefix: `/api/finance-anomalies`
Provides real-time exception feeds for the 'Attention Required' bar on the Finance Dashboard.
"""

from __future__ import annotations

import logging
from typing import Any, Dict

from fastapi import APIRouter, Depends

from app.core.deps import require_roles
from app.models.user import Role
from app.services.financial_anomaly_service import financial_anomaly_service

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/finance-anomalies",
    tags=["finance-anomalies"],
    dependencies=[Depends(require_roles(Role.admin))],
)


@router.get("/attention-required", summary="Get Live Financial & Geofence Exceptions for Attention Required Bar")
async def get_attention_required() -> Dict[str, Any]:
    """Returns real-time financial and rider geofence exceptions across the Admin Console."""
    summary = await financial_anomaly_service.get_active_anomalies_summary()
    return {"ok": True, **summary}


@router.get("/geofence-alerts", summary="Get Open Rider Location Bypass Alerts")
async def get_geofence_alerts() -> Dict[str, Any]:
    """Returns active rider location-bypass alerts with exact rider name and voided ride metadata."""
    summary = await financial_anomaly_service.get_active_anomalies_summary()
    alerts = summary.get("geofenceAlerts") or []
    return {"ok": True, "alerts": alerts, "count": len(alerts), "generatedAt": summary.get("generatedAt")}


@router.post("/{anomaly_id}/resolve", summary="Resolve an active anomaly or geofence alert")
async def resolve_anomaly_alert(anomaly_id: str) -> Dict[str, Any]:
    """Marks a specific anomaly/geofence alert resolved."""
    return await financial_anomaly_service.resolve_anomaly(anomaly_id)
