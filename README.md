# QuickPress — Hyper-Local On-Demand Laundry, Garment Care & Fleet Logistics Platform

**QuickPress** is a four-sided hyper-local garment care marketplace and logistics operating system built for India's urban & Tier-2/Tier-3 cities. It connects **Customers**, **Laundromat Partners**, **Delivery Captains (Riders)**, and **Platform Operations (Super Admin + B2B Enterprise)** through four synchronized React + Capacitor apps powered by a unified **Python 3.12 + FastAPI** backend and **Supabase PostgreSQL**.

---

## Table of Contents

1. [Business Plan & Marketplace Model](#1-business-plan--marketplace-model)
   - [Market Problem & QuickPress Solution](#market-problem--quickpress-solution)
   - [Four-Sided Value Proposition](#four-sided-value-proposition)
   - [Revenue Model & Monetization Streams](#revenue-model--monetization-streams)
   - [Partner Commission Tiers & 0% Rider Commission Guarantee](#partner-commission-tiers--0-rider-commission-guarantee)
   - [Financial Settlement & Tax Compliance Formula](#financial-settlement--tax-compliance-formula)
   - [Retention Engines: QuickPress Plus & Loyalty Scratch Cards](#retention-engines-quickpress-plus--loyalty-scratch-cards)
   - [Hyper-Local Expansion & B2B Enterprise Growth](#hyper-local-expansion--b2b-enterprise-growth)
2. [Engineering Architecture](#2-engineering-architecture)
   - [Monorepo Structure & Application Matrix](#monorepo-structure--application-matrix)
   - [System Architecture Diagram](#system-architecture-diagram)
   - [Technology Stack](#technology-stack)
   - [Core Backend Engines](#core-backend-engines)
   - [Deterministic Order Lifecycle & Zomato-Style Wave Dispatch](#deterministic-order-lifecycle--zomato-style-wave-dispatch)
   - [Governance, KYC & Approval Engine](#governance-kyc--approval-engine)
3. [Local Development & Build Commands](#3-local-development--build-commands)
4. [Android APK / AAB & iOS Release Pipeline](#4-android-apk--aab--ios-release-pipeline)
5. [Project Documentation & Memory](#5-project-documentation--memory)

---

## 1. Business Plan & Marketplace Model

### Market Problem & QuickPress Solution

Unorganized neighborhood dry cleaners and laundromats lack live booking discovery, reliable pickup/delivery fleets, transparent pricing, digital invoicing, and SLA accountability. Customers deal with missed pickups, inconsistent garment care, and zero order tracking.

QuickPress transforms fragmented local laundromats into verified digital fulfillment hubs backed by:
- **Standardized Master Service Catalog** governed by Super Admin (`admin_categories` & `admin_services`), where Partners subscribe at transparent custom rates.
- **Dedicated Two-Trip Micro-Logistics (`Smart 2-Ride Engine`)** separating pickup from drop-off across concentric micro-zone pods.
- **Deterministic Fintech & Tax Ledger** handling GST, Section 194-O TDS (`1%`), TCS (`1%`), COD float risk, and automated weekly settlements.

### Four-Sided Value Proposition

| Stakeholder | Core Value Delivered | Primary Surface |
| --- | --- | --- |
| **Customers** | Doorstep laundry & specialty care booking (`Standard` & `15-Min Express`), live map tracking, dual-pin OTP handovers, digital receipts, loyalty scratch cards, and `QuickPress Plus` savings | Customer Web + Android/iOS (`com.quickpress.customer`) |
| **Laundromat Partners** | Zero marketing overhead, live incoming order ring/lockscreen alerts, rate card & store hours studio, GST/settlement transparency, volume-based fee discounts, and rating quality bonuses | Partner Console + Android/iOS (`com.quickpress.partner`) |
| **Delivery Captains (Riders)** | **0% platform commission** (100% net fare + 100% customer tips), micro-zone pod fairness, surge pay, quality bonuses, and COD ledger tracking | Captain App + Android/iOS (`com.quickpress.rider`) |
| **Enterprise B2B Clients & Admin** | Bulk contract pricing (hotels, hostels, salons, hospitals), dual-scale weigh-in verification, HSN `9987` GST tax invoices, city-level operations, and real-time financial reconciliation | Admin Console + B2B Portal |

### Revenue Model & Monetization Streams

1. **Marketplace Order Commission (Primary B2C Revenue):**
   - Tiered partner commission (`25%` Standard -> `22%` Silver -> `20%` Gold) adjusted dynamically by Bayesian store rating modifiers and Super Admin custom overrides.
2. **QuickPress Plus Memberships (Recurring Subscription Revenue):**
   - Multi-tier customer membership plans (`Free`, `Silver`, `Gold`, `Premium` — monthly & annual billing cycles stored in `membership_plans`) unlocking free pickup/delivery thresholds, express priority, and member perks.
3. **B2B Commercial Contracts (High-Volume Predictable Revenue):**
   - Corporate & institutional accounts billed against negotiated per-kg/per-piece rate cards with credit limits, 20 kg free commercial trials, and monthly GST invoices (`HSN 9987`).
4. **Express Priority & Surge Delivery Fees:**
   - Convenience/delivery charges and rush-hour surge pricing managed via `distance_rate_engine.py` and `surge_engine.py`.
5. **Partner Growth & Supplies:**
   - Merchant ads/sponsored store placements and branded packaging bags/tag roll supplies deducted cleanly inside weekly settlement statements.

### Partner Commission Tiers & 0% Rider Commission Guarantee

Defined and persisted live in [`commission_engine.py`](backend-python/app/services/commission_engine.py):

| Partner Tier | Monthly Completed Orders | Base Platform Fee | Additional Incentives |
| --- | --- | --- | --- |
| **Standard** | `0 – 99` orders/month | **25%** | Standard search visibility + rating tier modifier |
| **Silver** | `100 – 299` orders/month | **22%** | Priority ranking + rating modifier + quality bonuses |
| **Gold** | `300+` orders/month | **20%** | Top search placement + dedicated account manager |

- **Bayesian Rating Incentive:** Stores achieving high verified customer ratings (`4.7★+`) unlock extra commission fee reductions and per-order quality bonuses (`rating_metrics_engine.py`).
- **Delivery Captain Guarantee:** Riders retain **100% of net delivery fare + 100% of customer tips** with **0% platform commission deduction**, plus instant 5-star quality bonuses credited straight to the rider wallet.

### Financial Settlement & Tax Compliance Formula

Implemented deterministically in [`settlement_engine.py`](backend-python/app/services/settlement_engine.py):

```text
Est. Net Partner Payout = (A + B) - (C + D + E + F)
```

- **(A) Net Order Value:** Items Subtotal + Customer GST - Partner Promos
- **(B) Additions:** TDS 194H/C Credits + Target / Quality / On-Time Incentives
- **(C) Order-Level Deductions:** Platform Commission + Damage/Missing Claim Penalties + Cancellation Fees
- **(D) Statutory Tax Deductions:** `18%` GST on Platform Service Fee (ITC claimable) + `1%` TDS (Sec 194-O) + `1%` TCS
- **(E) Growth Spend:** Merchant Ads & Sponsored Listing Spend
- **(F) Supplies Spend:** QuickPress Laundry Packaging Bags & Tag Rolls

All monetary transactions flow through a double-entry `general_ledger_service.py` + `unified_finance_service.py` architecture covering Razorpay, Cashfree, UPI, Wallet Credits, and Fleet COD Float reconciliation.

### Retention Engines: QuickPress Plus & Loyalty Scratch Cards

- **Loyalty Scratch Cards ([`loyalty.py`](backend-python/app/api/loyalty.py)):** Post-order atomic scratch card rewards governed from the Admin Finance Console (configurable total budget in INR, target order count, reward mode `% of order` vs `fixed` vs `range`, min order value, and redemption minimum). Points convert directly into real wallet cash at **10 Loyalty Points = ₹1**.
- **QuickPress Plus ([`membership_repositories.py`](backend-python/app/db/membership_repositories.py)):** Lifecycle-enforced customer memberships (`subscribe`, `renew`, `upgrade`, `cancel`, `expire`) with idempotent transaction ledgers (`membership_transactions`).

### Hyper-Local Expansion & B2B Enterprise Growth

1. **Pod-by-Pod City Launch:** Each city (`admin_cities`) spins up local laundry supply hubs with PIN-code and radial geo-fencing (`pickupRadiusKm`, `deliveryRadiusKm`) paired with concentric Captain dispatch pods (`0–1.8 km`, `1.8–4.0 km`, `4.0–8.0 km`).
2. **Low-Friction B2B Onboarding:** Dedicated landing funnel (`POST /api/b2b/register`) offering **20 kg Free Commercial Trials**, 1-click lead-to-contract conversion, weigh-in scale discrepancy logging, and downloadable GST PDF tax statements.

---

## 2. Engineering Architecture

### Monorepo Structure & Application Matrix

Each frontend application is **self-contained** (no cross-app frontend imports; database credentials and business secrets stay exclusively inside `backend-python/`).

| Directory / App | Role | Package / Version | Bundle ID | Local Port |
| --- | --- | --- | --- | --- |
| [`customer-frontend/`](customer-frontend/) | Customer Consumer App | `quickpress-customer-frontend` (`v1.0.8`) | `com.quickpress.customer` | `8081` |
| [`partner-frontend/`](partner-frontend/) | Laundromat Partner App | `quickpress-partner-frontend` (`v1.0.13`) | `com.quickpress.partner` | `8082` |
| [`rider-frontend/`](rider-frontend/) | Delivery Captain App | `quickpress-rider-frontend` (`v1.0.17`) | `com.quickpress.rider` | `8083` |
| [`admin-frontend/`](admin-frontend/) | Super Admin & Ops Console | `quickpress-admin-frontend` (`v1.0.3`) | — | `8084` |
| [`website/`](website/) | Public SEO Website & APK Portal | `figma-make-app` (`v1.0.0`) | — | `8080` |
| [`backend-python/`](backend-python/) | Core FastAPI API & Realtime Engine | Python `3.12` + FastAPI | — | `8000` |
| [`apks/`](apks/) | Signed Release APK & Play Store AAB Artifacts | — | — | — |
| [`Memory/`](Memory/) | Engineering History & Finance Architecture Docs | — | — | — |

### System Architecture Diagram

```text
┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────┐
│  Customer App      │  │  Partner Console   │  │  Captain App       │  │  Admin + B2B       │
│  Web + Android/iOS │  │  Web + Android/iOS │  │  Web + Android/iOS │  │  Operations Web    │
└─────────┬──────────┘  └─────────┬──────────┘  └─────────┬──────────┘  └─────────┬──────────┘
          │                       │                       │                       │
          └───────────────────────┴───────────┬───────────┴───────────────────────┘
                                              │  HTTPS REST + Socket.IO + SSE
                                              ▼
                       ┌──────────────────────────────────────────────┐
                       │   backend-python (FastAPI + Uvicorn + ASGI)  │
                       │  Auth · Orders · Dispatch · Finance · Admin  │
                       └───────┬───────────────┬──────────────┬───────┘
                               │               │              │
              ┌────────────────▼─┐    ┌────────▼───────┐   ┌──▼──────────────────────┐
              │ Supabase Postgres│    │ Redis / Hybrid │   │ External Integrations   │
              │ (asyncpg + JSONB │    │ Cache & Async  │   │ Firebase Auth/FCM,      │
              │  + GIN Indexes)  │    │ Task Queue     │   │ Razorpay, Cashfree,     │
              └──────────────────┘    └────────────────┘   │ Google Maps, Cloudinary,│
                                                           │ WhatsApp Business API   │
                                                           └─────────────────────────┘
```

### Technology Stack

- **Frontend Applications:** React `19.2`, TypeScript `5.8`, TanStack Router & TanStack Start (`@tanstack/react-router`, `@tanstack/react-start`), Vite `8`, Tailwind CSS `4`, Recharts, Leaflet, Socket.IO Client, Firebase JS SDK, Sonner.
- **Native Mobile Shells:** Capacitor `8.5` (Android Gradle SDK `36` / minSdk `24`, native Firebase Messaging + Google Sign-In bridge, custom lockscreen incoming-order ring service for Partner & Captain).
- **Backend API & Workers:** Python `3.12`, FastAPI, Pydantic, asyncpg, Socket.IO (`python-socketio`), SSE (`realtime_sse.py`), PDF generation (`invoice_pdf_generator.py`, `b2b_invoice_generator.py`, agreement PDFs), asyncio background workers & schedulers.
- **Database & Storage:** Supabase PostgreSQL (`asyncpg` accessed via a unified collection abstraction in [`backend-python/app/db/client.py`](backend-python/app/db/client.py) with JSONB + GIN indexing and automatic dev fallback), Cloudinary media CDN, Firebase Storage rules.

### Core Backend Engines

All critical business logic lives inside [`backend-python/app/services/`](backend-python/app/services/):

| Engine / Service | Purpose |
| --- | --- |
| `order_lifecycle.py` & `order_timeline_engine.py` | 7-stage garment workflow state machine & 5s polling SLA guard (`5m` Partner acceptance SLA, `2m` Rider acceptance SLA) |
| `zomato_dispatch_engine.py` & `smart_2ride_engine.py` | Concentric wave rider matching across spatial pods, priority fairness scoring, and split pickup/drop-off rides |
| `commission_engine.py` & `rating_metrics_engine.py` | Tiered Partner commission (`25%/22%/20%` editable live in Admin Finance Engine), Admin overrides, Bayesian `4.7★+` incentives, and `0%` Captain commission |
| `settlement_engine.py` & `unified_finance_service.py` | Automated double-entry ledgers, weekly/instant payouts, UTR records, and Tax Invoice / GSTR exports |
| `general_ledger_service.py` & `financial_anomaly_service.py` | Double-entry accounting balance checks, reconciliation (`reconciliation_api.py`), and anomaly alerts |
| `cod_risk_service.py` | Captain Cash-on-Delivery float ceiling tracking and deposit risk control |
| `approval_engine.py` | Mandatory Admin review queue for Partner service additions/edits, KYC documents, bank changes, and sensitive profile updates |
| `partner_auto_schedule_engine.py` | 15s IST background scheduler opening/closing partner stores by operating hours, weekly holidays, and timed breaks |
| `kyc_document_analyzer.py` & `identity_verification.py` | Automated KYC document inspection + Aadhaar, PAN, GSTIN, IFSC, and bank verification |
| `distance_rate_engine.py` & `surge_engine.py` | Dynamic distance-based delivery pricing and surge multipliers |
| `dpdp_anonymization_service.py` | Account deletion & DPDP privacy data anonymization routines |

### Deterministic Order Lifecycle & Zomato-Style Wave Dispatch

```text
Customer Places Order ─▶ Pending Partner Acceptance (5m SLA)
                              │
                              ▼
                    Partner Accepts Order
                              │
                              ▼
             Zomato Concentric Wave Dispatch (Pickup Ride)
          ┌── Wave 1: 0.0 – 1.8 km pod (15s exclusive) ──┐
          ├── Wave 2: 1.8 – 4.0 km neighboring pods      ──┤
          └── Wave 3: 4.0 – 8.0 km city fallback         ──┘
                              │
                              ▼
         Captain Picked Up (OTP) ─▶ Partner Intake Verified
                              │
                              ▼
       Processing ─▶ Ironing ─▶ Ready for Delivery (2nd Ride Wave)
                              │
                              ▼
        Out for Delivery ─▶ Delivered (Customer OTP + Scratch Card)
```

### Governance, KYC & Approval Engine

To keep marketplace rates, store identities, and bank payouts fraud-proof:
1. **Master Catalog Single Source of Truth:** Only active categories/services in `admin_categories` and `admin_services` can be listed in customer search; deleting an item in Admin tombstones it globally across Partner menus and Customer cache.
2. **Partner Change Governance (`approval_engine.py`):**
   - Creating a new service (`POST /api/partner/services`) or modifying price/turnaround/description submits a `service_create` / `service_update` request to Admin before going live.
   - Updating store `businessName`, `phone`, `email`, `bank`, or `KYC` triggers a `profile_update` / `bank_update` / `kyc_update` approval request, while non-sensitive operational settings (radius, PIN codes, hours, category, tagline) apply immediately.

---

## 3. Local Development & Build Commands

### Prerequisites
- **Node.js `22.x`** & `npm`
- **Python `3.12+`** (virtualenv in `backend-python/venv`)
- **Android SDK (API 36)** & **Java 21** (for Android builds)
- **Xcode** (optional, for iOS sync)

### Start Services Locally

```bash
# 1. Start FastAPI Backend (port 8000)
npm run dev:backend

# 2. Start Individual Frontends
npm run dev:customer   # Customer App  -> http://localhost:8081
npm run dev:partner    # Partner App   -> http://localhost:8082
npm run dev:rider      # Captain App   -> http://localhost:8083
npm run dev:admin      # Admin Console -> http://localhost:8084
npm run dev:website    # Marketing Site-> http://localhost:8080
```

### Typecheck & Production Builds

```bash
# Typecheck each app cleanly
npm run typecheck:customer
npm run typecheck:partner
npm run typecheck:rider
npm run typecheck:admin

# Production Vite/Nitro builds
npm run build:customer
npm run build:partner
npm run build:rider
npm run build:admin
npm run build:website
```

---

## 4. Android APK / AAB & iOS Release Pipeline

QuickPress automates SSR HTML pre-rendering, Capacitor asset synchronization, Android Gradle release builds, Play Store `.aab` bundles, signature verification, and EC2 APK hosting via [`build_all_apks.py`](build_all_apks.py) and [`build_all_ios.py`](build_all_ios.py):

```bash
# Build & sign specific app APK + AAB (and deploy to EC2)
python3 build_all_apks.py customer   # -> apks/QuickPress-Customer.apk & .aab
python3 build_all_apks.py partner    # -> apks/QuickPress-Partner.apk & .aab
python3 build_all_apks.py rider      # -> apks/QuickPress-Captain.apk & .aab

# Build all 3 apps sequentially
python3 build_all_apks.py all

# Build / sync iOS projects (macOS)
python3 build_all_ios.py all
```

### What `build_all_apks.py` Executes Per App
1. Builds production client + SSR server targeting `VITE_API_BASE_URL=https://api.withquickpress.com`.
2. Patches Nitro SSR runtime helpers (`__exportAll` / `Object.defineProperty`) and renders static `<base href="/">` `index.html`.
3. Syncs `.output/public` into `android/app/src/main/assets/public` and clears any external dev `server` override in `capacitor.config.json`.
4. Runs `./gradlew clean assembleRelease` and `./gradlew bundleRelease` signed with `keystore.properties` (v2 + v3 APK signatures).
5. Saves artifacts to `apks/`, mirrors APKs to `website/public/apks/`, and deploys live to `https://withquickpress.com/apks/`.

---

## 5. Project Documentation & Memory

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — Frontend/Backend boundary rules & legacy notes
- [`AGENTS.md`](AGENTS.md) — Engineering standards, financial precision, live-data & git workflow rules
- [`Memory/WORK_HISTORY.md`](Memory/WORK_HISTORY.md) — Chronological engineering log of all releases, migrations, and features
- [`Memory/quickpress_unified_finance_engine_architecture_roadmap.md`](Memory/quickpress_unified_finance_engine_architecture_roadmap.md) — Unified Finance Engine architecture & roadmap
