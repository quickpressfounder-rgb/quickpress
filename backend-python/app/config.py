"""Environment-driven settings. Nothing is hardcoded."""

import logging
import secrets
from functools import lru_cache
from typing import Any, List

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_log = logging.getLogger(__name__)

# Per-process ephemeral fallback secrets used strictly outside production when `.env` is absent.
_DEV_EPHEMERAL_JWT_SECRET = secrets.token_hex(32)
_DEV_EPHEMERAL_REFRESH_SECRET = secrets.token_hex(32)
_DEV_EPHEMERAL_DB_ENCRYPTION_KEY = secrets.token_hex(32)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("backend-python/.env", ".env"), extra="ignore")

    @model_validator(mode="before")
    @classmethod
    def strip_quotes_from_env(cls, data: Any) -> Any:
        if isinstance(data, dict):
            cleaned = {}
            for k, v in data.items():
                if isinstance(v, str):
                    s = v.strip()
                    if (s.startswith('"') and s.endswith('"')) or (s.startswith("'") and s.endswith("'")):
                        s = s[1:-1].strip()
                    cleaned[k] = s
                else:
                    cleaned[k] = v
            return cleaned
        return data

    # --- environment -------------------------------------------------
    app_env: str = "development"  # development | staging | production
    api_prefix: str = "/api"
    cors_origins: str = "https://withquickpress.com,https://www.withquickpress.com,https://app.withquickpress.com,https://quickpress.online,https://www.quickpress.online,https://ops.withquickpress.com,https://api.withquickpress.com"

    # --- Supabase / PostgreSQL Database (Loaded strictly from .env) --
    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    database_url: str = ""

    # --- Firebase Admin & Google OAuth --------------------------------
    firebase_project_id: str = ""
    # Either a path to the service-account JSON or the raw JSON itself.
    firebase_credentials_file: str = ""
    firebase_credentials_json: str = ""
    # Authorized OAuth 2.0 Web Client IDs for native Android/iOS Google Sign-In ID tokens.
    google_oauth_client_ids: str = ""

    # --- JWT & Field Encryption (Loaded strictly from .env in production) ---
    jwt_secret: str = ""
    # Optional dedicated refresh secret; falls back to jwt_secret when unset.
    jwt_refresh_secret: str = ""
    database_encryption_key: str = ""
    jwt_algorithm: str = "HS256"
    access_token_ttl_minutes: int = 30        # Short-lived access JWT (frontends rotate silently via refresh token)
    admin_access_token_ttl_minutes: int = 15  # Tighter TTL for Admin / Staff Console sessions
    refresh_token_ttl_days: int = 180         # 180 days (6 months) rotating refresh token

    # --- Cloudinary ------------------------------------------------------
    cloudinary_cloud_name: str = ""
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""

    # --- OTP ------------------------------------------------------------
    otp_ttl_seconds: int = 300
    otp_max_sends_per_hour: int = 5
    otp_resend_cooldown_seconds: int = 30
    otp_ip_max_sends_per_10m: int = 15
    allow_test_otp_bypass: bool = False

    # --- Razorpay Payment Gateway (Sole Official Gateway) ----------------
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""



    # --- Google Maps Platform --------------------------------------------
    # Server-side key (Geocoding, Places, Routes, Distance Matrix). NEVER sent
    # to the browser. `google_api_key` stays as a legacy fallback.
    google_maps_server_api_key: str = ""
    google_api_key: str = ""
    # Browser/render key — exposed to the frontends as VITE_GOOGLE_MAPS_API_KEY.
    google_maps_api_key: str = ""
    # Optional Google Cloud Vector Map ID for 3D tilt/heading Advanced Markers.
    google_maps_map_id: str = ""
    # Default serviceable radius used by /api/maps/delivery-area.
    delivery_radius_km: float = 8.0


    # --- Admin Security & Email Service (Hostinger, Resend & Gmail SMTP) --
    admin_2fa_enabled: bool = True
    cf_access_team_domain: str = ""
    cf_access_aud: str = ""
    admin_allowed_ips: str = ""
    require_payout_stepup: bool = True
    play_integrity_enforce: bool = False
    play_integrity_cloud_project_number: str = ""
    resend_api_key: str = ""
    resend_from_email: str = "QuickPress Security <onboarding@resend.dev>"
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 465
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from_name: str = "QuickPress"
    hostinger_email_api_key: str = ""
    hostinger_from_email: str = "QuickPress <info@withquickpress.com>"
    hostinger_smtp_host: str = "smtp.hostinger.com"
    hostinger_smtp_port: int = 465
    company_legal_name: str = ""
    company_signatory_name: str = ""
    notification_email: str = ""
    support_phone: str = ""
    support_whatsapp: str = ""
    # --- WhatsApp Business Cloud API (Meta Graph API) --------------------
    whatsapp_phone_number_id: str = ""
    whatsapp_access_token: str = ""
    whatsapp_business_account_id: str = ""
    whatsapp_webhook_verify_token: str = ""
    whatsapp_app_secret: str = ""
    whatsapp_template_language: str = "en_US"
    whatsapp_use_templates: bool = True
    whatsapp_otp_template_name: str = "quickpress_login_otp"
    whatsapp_order_confirmed_template: str = "order_confirmed"
    whatsapp_captain_assigned_template: str = "captain_assigned"
    whatsapp_pickup_otp_template: str = "pickup_otp"
    whatsapp_clothes_inspected_template: str = "clothes_inspected"
    whatsapp_out_for_delivery_template: str = "out_for_delivery"
    whatsapp_order_delivered_template: str = "order_delivered"
    whatsapp_broadcast_template: str = "quickpress_announcement"
    whatsapp_promo_template: str = "quickpress_promo_offer"
    otp_provider: str = "whatsapp"  # whatsapp | sms | auto
    # --- Indian SMS Gateways (Fast2SMS / MSG91) --------------------------
    fast2sms_api_key: str = ""
    msg91_auth_key: str = ""
    msg91_sender_id: str = "QKPRES"
    # --- Geofence Radius Threshold (Meters) ------------------------------
    geofence_radius_meters: float = 250.0
    # --- OneSignal Push Notifications ------------------------------------
    onesignal_app_id: str = ""
    onesignal_rest_api_key: str = ""
    # --- Distributed Cache & Sentry Monitoring ---------------------------
    redis_url: str = ""
    upstash_redis_rest_url: str = ""
    upstash_redis_rest_token: str = ""
    sentry_dsn: str = ""
    # --- KYC Document Vision & OCR Analysis ------------------------------
    gemini_api_key: str = ""
    openai_api_key: str = ""
    kyc_vision_provider: str = "auto"  # auto | gemini | openai | tesseract

    # --- Internal Backend-Only Platform Margin Guard ---------------------
    # Never expose or serialize to Customer, Partner, or Rider responses.
    min_platform_net_earning_inr: float = 50.0

    @model_validator(mode="after")
    def populate_non_prod_dev_secrets(self) -> "Settings":
        """Supply per-process ephemeral secrets strictly in non-production dev/test runs."""
        if (self.app_env or "development").strip().lower() not in ("production", "prod"):
            if not self.jwt_secret.strip():
                self.jwt_secret = _DEV_EPHEMERAL_JWT_SECRET
            if not self.jwt_refresh_secret.strip():
                self.jwt_refresh_secret = _DEV_EPHEMERAL_REFRESH_SECRET
            if not self.database_encryption_key.strip():
                self.database_encryption_key = self.jwt_secret or _DEV_EPHEMERAL_DB_ENCRYPTION_KEY
        return self

    @property
    def cors_origin_list(self) -> List[str]:
        raw_origins = [
            origin.strip().rstrip("/")
            for origin in self.cors_origins.split(",")
            if origin.strip()
        ]
        origins = [o for o in raw_origins if o != "*"]
        return origins

    @property
    def use_in_memory_db(self) -> bool:
        return not bool((self.database_url or "").strip() or (self.supabase_url or "").strip())

    @property
    def refresh_secret(self) -> str:
        return self.jwt_refresh_secret.strip() or self.jwt_secret

    @property
    def cloudinary_configured(self) -> bool:
        return bool(
            self.cloudinary_cloud_name.strip()
            and self.cloudinary_api_key.strip()
            and self.cloudinary_api_secret.strip()
        )

    @property
    def maps_server_key(self) -> str:
        """Server-side Maps key, preferring the dedicated server key."""
        return self.google_maps_server_api_key.strip() or self.google_api_key.strip()

    @property
    def google_maps_configured(self) -> bool:
        return bool(self.maps_server_key)

    @property
    def razorpay_configured(self) -> bool:
        return bool(self.razorpay_key_id.strip() and self.razorpay_key_secret.strip())

    @property
    def razorpay_is_production(self) -> bool:
        return self.razorpay_key_id.strip().startswith("rzp_live_")

    @property
    def firebase_configured(self) -> bool:
        return bool(self.firebase_credentials_file.strip() or self.firebase_credentials_json.strip())

    @property
    def whatsapp_configured(self) -> bool:
        return bool(self.whatsapp_phone_number_id.strip() and self.whatsapp_access_token.strip())

    @property
    def otp_bypass_active(self) -> bool:
        return False

    @property
    def fast2sms_configured(self) -> bool:
        return bool(self.fast2sms_api_key.strip())

    @property
    def msg91_configured(self) -> bool:
        return bool(self.msg91_auth_key.strip())


@lru_cache
def get_settings() -> Settings:
    """Load settings and warn loudly on an incomplete production configuration.

    We log rather than raise so that the server process stays alive and Render
    can route health-check / API traffic even while env-var issues are being
    fixed in the dashboard.  The missing vars are clearly visible in Render logs.
    """
    settings = Settings()
    if settings.app_env == "production":
        missing = []
        if not settings.jwt_secret.strip():
            missing.append("JWT_SECRET")
        if not (settings.database_encryption_key.strip() or settings.jwt_secret.strip()):
            missing.append("DATABASE_ENCRYPTION_KEY")
        # A production deploy must talk to real Supabase PostgreSQL — never silently
        # degrade to the in-memory preview store.
        if not (settings.database_url.strip() or settings.supabase_url.strip()):
            missing.append("DATABASE_URL / SUPABASE_URL")
        # Wildcard / localhost CORS is not acceptable with credentials enabled.
        origins = settings.cors_origin_list
        if not origins or any(
            o == "*" or "localhost" in o or "127.0.0.1" in o for o in origins
        ):
            missing.append("CORS_ORIGINS (explicit https frontend origins)")
        if missing:
            _log.warning(
                "QUICKPRESS PRODUCTION CONFIG WARNING — missing/invalid env vars: %s  "
                "Fix these in the Render dashboard → Environment tab.",
                ", ".join(missing),
            )
        if settings.allow_test_otp_bypass:
            _log.critical(
                "CRITICAL SECURITY ALERT: ALLOW_TEST_OTP_BYPASS=true in production! "
                "Set ALLOW_TEST_OTP_BYPASS=false in GitHub Secrets / EC2 .env before public launch."
            )
        if not settings.razorpay_is_production:
            _log.warning(
                "PRODUCTION PAYMENT CHECK: RAZORPAY_KEY_ID is not a live rzp_live_ key or is missing."
            )
    return settings

