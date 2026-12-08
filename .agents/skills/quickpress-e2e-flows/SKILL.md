---
name: quickpress-e2e-flows
description: End-to-end functional verification workflow for QuickPress Customer, Partner, and Rider apps covering order lifecycle, OTPs, Zomato wave dispatch, ratings, wallets, and settlements.
---

# QuickPress End-to-End Flows Verification Skill

Use this skill (via `/quickpress-e2e-flows`) whenever verifying, debugging, or regression-testing the full QuickPress 3-console platform across **Customer**, **Partner**, **Rider (Captain)**, and **Backend API**.

> **Note:** Legacy `.agent/workflows/*.md` files have been superseded by modern `.agents/skills/<name>/SKILL.md` skills with first-class `/quickpress-e2e-flows` slash command discovery.

---

## 1. Full Platform Functional Flows Map

### A. Customer App Flows (`customer-frontend`)
1. **Onboarding & Profile:** OTP / Google sign-in, session restore, saved addresses (`addressBook`), and real-time reverse-geocode / pin coordinates (`latitude`, `longitude`).
2. **Store Discovery & Catalog:** Live Partner stores filtered by city (`GET /api/partners`), Bayesian Zomato ratings (`New`, `Super Partner`, `topTags`), turnaround ETA, and `minOrderValue` rules.
3. **Cart & Honest Checkout Validation:** Adding service items, preserving `partnerId` and `partnerName` on order submission (`POST /api/orders`), enforcing backend `422` checks (`minimumOrderValue`) without silent local fallback orders, and supporting COD & online payment modes.
4. **Live Order Tracking & OTP Visibility:** Canonical 13-step tracking (`placed` -> `partner_accepted` -> `rider_searching` -> `pickup_rider_assigned` -> `picked_up` -> `at_partner` -> `processing` -> `ready_for_delivery` -> `out_for_delivery` -> `delivered`), live Pickup/Delivery OTP display, and Captain rating/arrival chip.
5. **Post-Delivery Rating & Tipping:** Mutual `5★` Store & Captain review (`POST /api/orders/{id}/review`), quick tags, and optional 100%-captain tip (`₹0` / `₹10` / `₹20` / `₹50`).
6. **Cancellation Rules:** Customer cancel before pickup halts active dispatch waves and timers cleanly.

### B. Partner App Flows (`partner-frontend`)
1. **Auth, KYC & Store Availability:** Dual-token verification, verification gate (`isVerified`), and store Online/Offline toggle.
2. **Incoming Orders & Acceptance SLA:** Receiving new orders in `New`, setting prep SLA (`prepTimeMinutes`), and accepting (`POST /api/partner/orders/{id}/accept`) -> triggers automatic Ride 1 pickup dispatch.
3. **Intake Inspection & Processing Pipeline:** Confirming handover (`at_partner`), logging garment defects/photos, starting processing timer (`processing`), and marking ready (`ready_for_delivery`) -> generates Dispatch OTP & triggers Ride 2 delivery dispatch.
4. **Partner Rating Tier & Commission Modifiers:** Zomato rating profile (`GET /api/partners/{id}/rating-tier`), `Super Partner` `-1.5%` commission discount + `₹5` quality bonus vs `Quality Watch` `+2.0%` surcharge.
5. **Wallet & Double-Entry Settlements:** Accurate A–F net settlement ledger parity and transaction breakdown (`SettlementSummaryModal`, `EarningsScreen`).

### C. Rider / Captain App Flows (`rider-frontend`)
1. **Registration Gate & KYC:** Unregistered accounts blocked (`RIDER_NOT_REGISTERED` 403); verified Captains access dashboard, profile (`RiderProfileScreen`), ID card, and document vault.
2. **Duty Status & Live Telemetry:** Online/Offline toggle (`POST /api/rider/online`), GPS push (`POST /api/rider/location`) with mock/teleportation anti-spoofing, and floating bubble overlay.
3. **Zomato Concentric Wave Dispatch & Polling:** Strict same-city isolation, Wave 0 Nearest-Pod priority -> Wave 1 -> Wave 2 -> Wave 3 cascade, and `GET /api/rider/offers` returning `partner_accepted` / `rider_searching` pickup offers while filtering post-pickup/at-store orders.
4. **Atomic Claim & Pickup Leg (Ride 1):** Accepting trip with concurrency lock (`409 Conflict` for competing captains), arriving at customer, verifying **Pickup OTP** (`PICKED_UP`), and dropping garments at store (`AT_PARTNER`).
5. **Delivery Leg (Ride 2) & Dispatch/Delivery OTPs:** Receiving delivery offer on `ready_for_delivery`, verifying store handover / Dispatch OTP (`OUT_FOR_DELIVERY`), collecting COD cash within `maxCodLimit`, and verifying customer **Delivery OTP** (`DELIVERED`).
6. **Rating Tier, Quality Bonuses, Tips & Settlements:** `GET /api/riders/{id}/rating-tier` normalization (`perks` & `ratingTier`), idempotent wallet credits for `5★ Quality Rating Bonus` and `Customer Tips (100%)`, and Captain weekly settlement details (`RiderWalletScreen`, `RiderSettlementDetailModal`).

---

## 2. Verification & Functional Testing Commands

### Step 1: Run Backend All-Flows & Core Suites
```bash
cd backend-python
./venv/bin/pytest \
  tests/test_quickpress_all_flows_e2e.py \
  tests/test_live_order_e2e_full_lifecycle.py \
  tests/test_complete_otp_lifecycle_real.py \
  tests/test_order_lifecycle_e2e.py \
  tests/test_zomato_wave_dispatch.py \
  tests/test_unified_order_status_parity.py \
  tests/test_rating_payout_commission_engine.py \
  tests/test_finance_rules_precision.py \
  tests/test_cart_and_checkout_ux_real.py \
  tests/test_partner_authentication.py \
  tests/test_partner_real_settlements.py \
  tests/test_rider_registration_gate.py \
  tests/test_rider_cod_limit.py \
  tests/test_rider_fake_gps.py \
  tests/test_rider_settlements.py \
  -v --tb=short
```

### Step 2: Frontend TypeScript & Production Bundle Verification
```bash
npx --prefix customer-frontend tsc --noEmit
npm run build:customer
npm run build:partner
npm run build:rider
```

### Step 3: Live USB Android Device Debugging Checklist (`adb`)
1. Connect Android test device (`adb devices -l`) and install release APKs signed with production config (`VITE_API_BASE_URL=https://api.withquickpress.com`).
2. **Customer App:** Place COD order >= store `minimumOrderValue`, verify real `#ord-QP...` confirmation and `Pickup OTP`.
3. **Partner App:** Switch to `New`, tap **Accept Order**, verify `Active Queue` and status sync.
4. **Rider App:** Confirm `ON DUTY` green + real city GPS locked, accept pickup in `Trips -> Available`, enter Pickup OTP, confirm `At Store`.
5. **Partner Processing -> Delivery:** Mark **Processing** -> **Ready for Delivery** -> Rider completes Delivery OTP -> Customer submits **5★ Rating + Tip** -> verify **Rider Wallet** (`Quality Bonus` + `Customer Tips`) and **Partner Settlements**.

