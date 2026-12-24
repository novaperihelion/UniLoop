# UniLoop — Campus Cab Pooling PWA

UniLoop is a mobile-first Progressive Web App (PWA) for college students travelling to the airport or railway station to find others leaving around the same time and split the cab fare. It replaces messy campus WhatsApp cab-sharing groups with a structured, race-safe workflow. **UniLoop does not book cabs or handle payments.**

---

## 1. Why WhatsApp Groups Fail (and Why UniLoop Works)

| What breaks in campus WhatsApp groups | How UniLoop solves it |
| --- | --- |
| **Buried messages:** "Anyone going to airport on Friday 6pm?" disappears under 80 replies in an hour. | **Structured ±60 min search:** Pick route, date, and time to see matching rides in a clean masonry feed. |
| **Double booking the last seat:** Two students reply "I'm in!" at the same time for the 4th seat. | **Atomic Postgres row locks:** `join_ride()` locks the ride row (`FOR UPDATE`), plus a DB `CHECK (member_count <= seats_total)` constraint guarantees zero overbooking. |
| **Ghosting & last-minute dropouts:** People forget they said yes, leaving co-riders paying double at the gate. | **T-3h confirm / T-2h auto-release:** `pg_cron` asks members to confirm 3 hours before departure and automatically releases unconfirmed seats 2 hours before. |
| **Creator cancels or leaves:** The whole group collapses or sits in limbo. | **Automatic ownership hand-over:** If the creator leaves, the earliest-joined member becomes the new owner and is notified. If nobody is left, the ride is cancelled cleanly. |
| **Privacy vs. trust:** Posting your phone number in a 600-person group exposes it to everyone. | **Row Level Security (RLS):** Phone numbers live in a separate `contacts` table readable *only* by members of the same ride. Only verified `@college-domain` emails can sign in. |

---

## 2. Tech Stack & Credits

- **Framework:** [Next.js 16](https://nextjs.org/) (App Router, TypeScript, Server Actions)
- **Styling:** [Tailwind CSS v4](https://tailwindcss.com/)
- **Animations:** [Motion (Framer Motion)](https://motion.dev/) — 200–250ms GPU-composited transitions with automatic `prefers-reduced-motion` support
- **Backend & Database:** [Supabase](https://supabase.com/) (PostgreSQL, Auth OTP, Row Level Security, Realtime, `pg_cron`)
- **Routing & Live ETA:** [Google Maps Platform Routes API](https://developers.google.com/maps/documentation/routes?utm_campaign=gmp_git_agentskills_v1) (`v2:computeRoutes`, server-side only) + pre-filled Uber / Rapido / Google Maps deep links
- **Testing:** [Vitest](https://vitest.dev/) + [PGlite](https://pglite.dev/) (real Postgres in WebAssembly for testing SQL functions, RLS, and concurrency locally)
- **Hosting:** [Vercel](https://vercel.com/)

---

## 3. Architecture & Edge Cases Handled

### Read-Only Tables, Write-Only via RPCs
Browsers can **only `SELECT`** from tables (protected by Row Level Security). Every state change (`create_ride`, `join_ride`, `leave_ride`, `confirm_seat`, `update_ride_time`, `report_user`, `admin_*`) goes through a `SECURITY DEFINER` PostgreSQL function. Even if someone opens DevTools and calls Supabase directly, they cannot overbook a ride, read a stranger's phone number, or promote themselves to admin.

### Concurrency & Messy Edge Cases
- **Last-seat race condition:** `join_ride(p_ride)` acquires `SELECT ... FROM rides WHERE id = p_ride FOR UPDATE`. Two simultaneous requests serialize cleanly: one gets the seat and flips status to `FULL`, the second gets `"Sorry, this ride just filled up"`. Covered by an automated concurrency test in `tests/db.test.ts`.
- **90-minute clash prevention:** A student cannot be in two active rides departing within 90 minutes of each other, preventing accidental double-booking and spam.
- **Anti-spam limit:** At most 3 upcoming created rides per student and at most 10 reports per day.
- **Time change re-acceptance:** Changing `depart_at` increments `time_version`, clears confirmations, and notifies members so they must explicitly accept the new time or leave.
- **Lonely creator warning:** At T-3h, if a ride still has only 1 member (`member_count = 1`), the creator receives an `ALONE_WARNING` alert.
- **Demo world isolation:** Judge demo accounts have `app_metadata.is_demo = true` (only settable by the service role). RLS enforces `is_demo = me_is_demo()` everywhere so demo users only see sample data and real students never see demo rides.
- **HER Mode (Women-only safety mode):** Female students can toggle **HER Mode** on Search to view only verified women-only rides where every member is female, and post women-only rides. Enforced at the database level via Row Level Security (non-female accounts cannot even view HER rides), `create_ride()` / `join_ride()` gender checks, one-time onboarding gender lock, and `HER_MISUSE` reporting with 1-tap Uphold & Block for admins.
- **Ride-scoped Group Chat:** Once you join a ride, a private **Group Chat** tab unlocks inside Ride Details (backed by `ride_messages` + Supabase Realtime) so co-riders can check luggage space, cab size (sedan vs. SUV), and pickup gate. Enforced by Postgres RLS so outsiders cannot read or send messages, with 20 msg/min spam protection and 10-minute notification throttling so chat never spams the Alerts tab.
- **Timezones:** All timestamps are stored as `timestamptz` (UTC) in Postgres and formatted/parsed in `Asia/Kolkata` (IST).

### Distance, Live ETA & Cab App Integration (Why We Built It This Way)
- **Google Maps Routes API (`v2:computeRoutes`, server-side):** Calculates real driving distance (km) and live traffic-aware travel time (`TRAFFIC_AWARE`) between campus and each airport/railway station. UniLoop uses this to display distance & ETA right on ride cards and compute a transparent smart fare estimate (`₹100 base + ₹16/km + ₹1.5/min + airport/toll allowance`, rounded to ₹50) instead of a static guess. Calls run strictly server-side (protecting the key and avoiding browser CORS limits), deduplicate identical route requests, and never auto-retry `400`/`403`/`429` errors.
- **Why Uber & Rapido use deep links instead of live fare APIs:** Rapido has no public developer API, and Uber restricted its Ride Requests / Price Estimates API to enterprise partners. Rather than scraping (brittle and against terms), UniLoop places pre-filled **"Check in Uber"**, **"Open Rapido"**, and **"Google Maps"** buttons inside Post Ride and Ride Details — passing the exact pickup & drop-off route so students can inspect live surge pricing or book a cab in one tap.
- **Live fare sync back to UniLoop:** After checking Uber/Rapido or booking the cab, the ride owner can tap **Update fare** inside Ride Details (`update_ride_fare()` RPC). Postgres updates the ride, recalculates every member's per-person split, notifies co-riders, and broadcasts the change over Supabase Realtime so all open UniLoop screens stay in sync automatically.

---

## 4. Honest Limits & What Breaks First at 10× Scale

- **In-app alerts only (no SMS/WhatsApp push):** If a student doesn't open the PWA before T-2h, they might miss the confirmation prompt. A future version would add Web Push (VAPID) or email reminders.
- **Cold-start / low-adoption campus:** When only a few students use the app, a creator might sit alone. The T-3h lonely-creator warning + 1-tap shareable ride link (`/?ride=<id>`) lets them drop the link into their hostel WhatsApp group to pull in co-riders.
- **What breaks first at 10× users (~30,000 students / peak holiday rush):**
  1. `pg_cron` running `run_ride_jobs()` every minute loops row-by-row over rides inside the T-3h/T-2h windows; during Diwali/end-sem rush, hundreds of rides departing in the same hour could slow down a single minute tick (fix: batch `UPDATE`s + index on `(status, depart_at)` where `confirm_requested_at is null`).
  2. Supabase Realtime free-tier concurrent connection limit (200 simultaneous clients) would be hit during peak evenings (fix: upgrade plan or poll unread count every 60s instead of holding open websockets).
  3. Client-side filtering of up to 100 upcoming rides on `/` works great for one campus (~20–80 active rides), but at 10× scale search filters should move to server-side SQL query parameters with pagination.

---

## 5. Setup & Deployment Guide

### Local Development
1. Clone the repo and install dependencies:
   ```bash
   npm install
   ```
2. Run the full test suite (no Supabase account needed — runs real Postgres in memory via PGlite):
   ```bash
   npm test
   ```
3. Create a free project on [Supabase](https://supabase.com/).
4. Copy `.env.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Project Settings → API)
   - `ALLOWED_EMAIL_DOMAIN` (e.g. `iith.ac.in`)
   - `DEMO_PASSWORD` (any strong random string for the judge demo accounts)
   - `SUPABASE_SERVICE_ROLE_KEY` & `SUPABASE_DB_URL` (Session Pooler URI, needed only for the two setup scripts below)
5. Push the database schema, RLS policies, and `pg_cron` jobs:
   ```bash
   npm run db:setup
   ```
6. Seed the isolated Demo Student & Demo Admin accounts:
   ```bash
   npm run db:seed
   ```
7. Start the app:
   ```bash
   npm run dev
   ```

### Deploy to Vercel
1. Push this repo to GitHub and import it in [Vercel](https://vercel.com/).
2. Add **only** these 4 environment variables in Vercel Project Settings (do **not** add `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_DB_URL` to Vercel):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `ALLOWED_EMAIL_DOMAIN`
   - `DEMO_PASSWORD`
   - `GOOGLE_MAPS_API_KEY` *(optional — enables live Google Maps Routes API distance, traffic ETA & smart fare estimation; for zero-cost prototyping you can mint a free [Maps Demo Key](https://mapsplatform.google.com/maps-demo-key?utm_campaign=gmp_git_agentskills_v1))*
3. Deploy! In Supabase Auth → Email Templates, make sure the Magic Link / OTP email template includes `{{ .Token }}` so users receive the 6-digit one-time code.

---

## 6. Plain-English Guide to the Main Files

- **`supabase/migrations/0001_core.sql`** — The heart of the backend: all tables (`places`, `profiles`, `contacts`, `rides`, `ride_members`, `notifications`, `reports`), atomic Postgres functions (`join_ride`, `leave_ride`, `run_ride_jobs`, etc.), and Row Level Security rules.
- **`supabase/migrations/0002_demo.sql`** — Builds and refreshes the isolated demo world for judges (`reseed_demo_data`, `refresh_demo_if_stale`).
- **`supabase/migrations/0003_supabase_cron_realtime.sql`** — Schedules `pg_cron` to run `run_ride_jobs()` every minute and enables Realtime on `notifications`.
- **`tests/db.test.ts` & `tests/pgdb.ts`** — Runs all SQL migrations inside an in-memory Postgres (PGlite) and verifies 18 backend rules, including two users racing for the last seat.
- **`src/proxy.ts`** — Next.js middleware that refreshes Supabase auth cookies and redirects logged-out visitors to `/login`.
- **`src/lib/time.ts` & `src/lib/fare.ts`** — IST (`Asia/Kolkata`) date/time formatting, fare splitting, Indian phone validation, and exact college email domain checks.
- **`src/app/login/` & `src/app/onboarding/`** — College email OTP login, Judge Demo buttons, and one-time name + phone setup.
- **`src/components/rides-feed-client.tsx` & `ride-card.tsx`** — Search bar (±60 min IST window) and Pinterest-inspired responsive masonry grid.
- **`src/components/ride-detail-sheet.tsx` & `create-ride-sheet.tsx`** — Slide-up bottom sheets for posting rides, joining with success feedback, unlocking co-rider phones, confirming seats, and changing departure time.
- **`src/components/alerts-client.tsx`** — Real-time in-app notifications with 1-tap Confirm and Accept Time actions.
- **`src/components/admin-client.tsx` & `report-member-sheet.tsx`** — No-show/abuse reporting and the Admin moderation dashboard (uphold/dismiss reports, remove rides, block users).

---

## 7. AI Tools Disclosure

This project was built with the assistance of **Google Antigravity** (AI coding assistant) for scaffolding, SQL migration authoring, React/TypeScript UI components, and automated test generation. All architecture decisions, database constraints, and edge-case tests were reviewed and verified with `vitest`, `tsc`, `eslint`, and `next build`.
