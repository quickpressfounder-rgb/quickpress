# QuickPress Multi-Console Marketplace Platform

QuickPress is a hyper-local on-demand laundry and garment care marketplace connecting Customers, Laundromat Partners, and Delivery Captains.

## Technology Stack
- **Frontend Applications:** React 19 + TanStack Router / TanStack Start + Vite + Tailwind CSS
- **Admin Console:** TanStack Router + React + Vite + Tailwind CSS
- **Customer / Partner / Rider Web Apps:** TanStack Router + React + Vite + Tailwind CSS
- **Backend API:** Python 3.12 + FastAPI
- **Database:** Supabase PostgreSQL (JSONB + GIN Indexing)
- **Payments & Treasury:** Razorpay, Cashfree, UPI, and Fleet COD Float

## Core Engineering Principles
1. **Financial Precision:** All financial calculations, double-entry ledgers, and settlements must balance exactly without rounding loss.
2. **Real Data Integration:** Zero mock or fake seed data; all metrics must aggregate directly from live Supabase collections.
3. **Clean Code & Git History:** Maintain documentation integrity, run build verifications before pushing, and maintain linear git history.
4. **Automatic Git Push:** Always commit and push changes directly to GitHub `main` immediately after completing verified changes.

## Pre-Work & Post-Work Verification Protocol
1. **Inspect Before Editing:** Before modifying any file, read its exact implementation, parent routes, API contracts, TypeScript types, and backend DTOs. Never assume symbol names, endpoints, or schema fields from memory.
2. **Design & Impact Check First:** For major UI or architecture changes, map out all affected components, mobile/desktop responsiveness, state wiring, and edge cases (empty/loading/error states) before writing code.
3. **End-to-End Wiring Verification:** Every button, form, filter, tab, modal, and navigation link added or touched must execute a real, complete action (API call, router transition, or verified UI state). Never leave `TODO`, `console.log`, no-op handlers, or dead links.
4. **Mandatory Build & Test Gate:** Before committing or reporting completion, run the relevant compiler/build/test commands (`npx tsc --noEmit`, `npm run build`, `pytest`, etc.) and verify zero errors, warnings from your edits, or broken layouts.
5. **Security & Margin Confidentiality:** Never expose internal business rules (such as backend-only margin-guard logic, profit floors, or shortfall calculations) in Customer, Partner, or Rider responses or UI copy.

## Human-Crafted Product & UI Standard (Zero "AI-Generated" Feel)
1. **No AI Design Clichés:** Strictly avoid generic AI-template aesthetics — no black/neon dark-mode backgrounds unless explicitly requested, no decorative glowing gradients, no floating/bouncing status badges, no unnecessary "LIVE"/"AI"/"HOT" pill clutter, and no sparkle (`✨`) or gimmick icons.
2. **Intentional Brand Palette & Hierarchy:** Build on clean daylight surfaces (`#FFFFFF`, `#F9FAFC`), hairline borders (`#DDE5ED`), crisp dark ink (`#0C0C0C`), and QuickPress Emerald (`#05AC5F` / `#048A4C`). Let typography scale, alignment, and generous whitespace establish hierarchy instead of extra cards or borders.
3. **Real Copy, Never Fluff:** Write crisp, factual product copy grounded in real QuickPress operations (`15-Min Express Pickup`, `24-Hour Return`, `OTP Bag Tagging`, `Kasganj & Everyday India`, legal entity `QUICKPRESS TECHNOLOGIES PRIVATE LIMITED`). Avoid hollow buzzwords ("Elevate", "Revolutionize", "Seamless Next-Gen").
4. **Restrained, Physical Motion:** Keep animations purposeful and smooth (cubic-bezier `[0.22, 1, 0.36, 1]`, subtle scroll/state transitions) so pages feel like a polished native consumer app rather than a demo showcase.
5. **Senior Code Craftsmanship:** Reuse existing shared hooks, utilities, and UI primitives; remove unused imports/files immediately; never duplicate logic across components; and never recreate removed tracking docs such as `Memory/WORK_HISTORY.md`.
