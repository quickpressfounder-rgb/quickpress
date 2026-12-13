"""Authoritative Catalog Lookup Helpers (Zero Hardcoded Categories or Services).

All platform categories and services are managed live in Supabase (`admin_categories` &
`admin_services`) via the Admin Console so zero hardcoded/seed entries pollute Admin or Partner lists.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

MASTER_CATEGORIES: List[Dict[str, Any]] = []

MASTER_SERVICES: List[Dict[str, Any]] = []


def resolve_master_category(name_or_id: str) -> Optional[Dict[str, Any]]:
    return None


def resolve_master_service(name_or_id: str) -> Optional[Dict[str, Any]]:
    return None


def get_grouped_master_catalog() -> Dict[str, Any]:
    """Return empty static master catalog; live catalog reads Supabase directly."""
    return {
        "categories": [],
        "services": [],
        "totalCategories": 0,
        "totalServices": 0,
    }
