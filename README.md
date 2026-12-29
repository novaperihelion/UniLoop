# UniLoop — Campus Cab Pooling PWA

**Live App:** https://uniloop-iota.vercel.app  
**Focus Area:** Focus Area 1 — Travel & Cab Pooling (Built for **GITAM Visakhapatnam, Rushikonda**)

UniLoop is a mobile-first Progressive Web App (PWA) for college students travelling between campus and Visakhapatnam's Airport (VTZ), Railway Station (VSKP), Duvvada, RTC Bus Complex, or any city address to find co-riders leaving around the same time and split the cab fare fairly. It replaces chaotic campus WhatsApp cab-sharing groups with a structured, race-safe, privacy-first workflow. **UniLoop coordinates student pools and fare splits — it does not book cabs or process payments.**

---

## 1. Why Campus WhatsApp Groups Fail (and Why UniLoop Works)

| What breaks in campus WhatsApp groups | How UniLoop solves it |
| --- | --- |
| **Buried messages & duplicate cabs:** *"Anyone going to VTZ Friday 6pm?"* vanishes under 80 messages while two students book separate cabs 10 minutes apart. | **Structured search & duplicate-ride alerts:** 1-tap quick-destination tiles (`Airport`, `Station`, `RTC Bus`), ±60 min IST time matching, flight/train `#` search, en-route NH-16 corridor matching, and a duplicate-ride warning when posting within 60 min of an existing cab. |
| **Double booking the last seat:** Two students reply *"I'm in!"* simultaneously for the 4th seat. | **Atomic Postgres row locks:** `join_ride()` locks the ride row (`SELECT ... FOR UPDATE`), paired with `CHECK (member_count <= seats_total)` — zero overbooking (provable live via `/admin` → **Live race test**). |
| **4 AM no-shows & flaky dropouts:** Students oversleep or back out last minute, leaving co-riders paying double at the gate. | **T-3h confirm / T-2h auto-release + Calendar alarms:** `pg_cron` prompts riders to confirm 3h before departure, auto-releases unconfirmed seats at 2h to waitlisted students, and every ride supports 1-tap `.ics` Calendar export with built-in T-3h & T-45m alarms. |
| **Host leaves or cancels:** The group collapses or sits in limbo. | **Automatic ownership hand-over:** If the creator leaves, Postgres transfers ownership to the earliest-joined co-rider and notifies everyone. |
| **Phone number exposure & women's safety:** Posting your phone number in a 600-student chat leaks contacts to strangers; female students hesitate to ride with unknown men. | **Database-enforced RLS + HER Mode:** Phone numbers and UPI credentials live in a separate `contacts` table unlocked *only* for co-riders in the same ride. **HER Mode** restricts women-only rides at the Postgres RLS and RPC layer, with one-time locked onboarding gender and `HER_MISUSE` admin blocking. |
| **Luggage surprises & fare disputes:** Four students show up at the gate with 6 giant suitcases for a hatchback, or co-riders don't know the real Uber bill or host's UPI. | **Luggage meter, Group Chat & Transparent UPI Split:** Live luggage boot-fit indicator (`Sedan` vs. `SUV`), private ride group chat, optional account **UPI QR / copyable UPI ID & UPI Number** under **Cab & Pay**, and a co-rider prompt to **verify the final fare directly with the ride admin** before paying. |

---

## 2. Live Demo & Judge Walkthrough

Open **https://uniloop-iota.vercel.app** — no signup needed to test everything:

- **Judge / Demo Sandbox (isolated sample data via `is_demo = true`):**
  - **`Asha (HER)`** — Female student with HER Mode enabled.
  - **`Kabir (Student 2)`** — Male student (open in a second/incognito tab to test live 2-device sync, HER privacy isolation, group chat, cab plate logging, and UPI split).
  - **`Demo Admin (Moderation & Job Simulator)`** — Includes moderation tabs (`Reports`, `Rides`, `Users`), **Live race test** (fires two simultaneous `join_ride()` calls against live Supabase Postgres), **Simulate T-2h** seat release, and **Reset demo**.
- **Real Campus Auth:** Supports `@student.gitam.edu` college email magic-link / OTP login via `/auth/callback`, followed by one-time onboarding (name, phone, locked gender, and optional UPI QR/ID/Number).

---

## 3. Tech Stack & Open-Source Credits

- **Framework:** [Next.js 16](https://nextjs.org/) (App Router, Turbopack, TypeScript, Server Actions, Proxy middleware) & [React 19](https://react.dev/)
- **Styling & Motion:** [Tailwind CSS v4](https://tailwindcss.com/) & [Motion (`motion/react`)](https://motion.dev/)
- **Backend, Auth & Database:** [Supabase](https://supabase.com/) (`@supabase/supabase-js`, `@supabase/ssr`) — PostgreSQL, Row Level Security (RLS), Email Auth, Realtime WebSockets, and `pg_cron`
- **Maps, Autocomplete & Live ETA:** [Google Maps Platform](https://developers.google.com/maps) — Routes API (`v2:computeRoutes`), Places API (New) Autocomplete (`places:autocomplete`), and Nearby Search (`places:searchNearby`), called strictly server-side, with pre-filled **Uber** & **Google Maps** deep links
- **Testing:** [Vitest](https://vitest.dev/) + [PGlite](https://pglite.dev/) (real PostgreSQL in WebAssembly) — **46 automated tests** (29 DB/RLS/concurrency tests + 17 unit tests)
- **Hosting:** [Vercel](https://vercel.com/)

---

## 4. Architecture & Edge Cases Handled

### Read-Only Tables, Write-Only via `SECURITY DEFINER` RPCs
Clients can only `SELECT` rows permitted by Postgres **Row Level Security**. Every state change (`create_ride`, `join_ride`, `leave_ride`, `complete_ride`, `cancel_ride`, `confirm_seat`, `update_ride_time`, `update_ride_fare`, `update_ride_cab_and_upi`, `mark_fare_paid`, `confirm_fare_received`, `send_ride_message`, `mark_at_pickup`, `watch_route`, `report_user`, `admin_*`) executes inside a validated PostgreSQL function.

### Messy Real-World Edge Cases Handled
- **Last-seat race condition (`FOR UPDATE`):** `join_ride()` locks the ride row in Postgres before checking `member_count < seats_total`, preventing overbooking under simultaneous clicks. Verified both by automated tests in `tests/db.test.ts` and the live `/admin` Race Test.
- **90-minute clash prevention & anti-spam:** Blocks a student from joining or creating overlapping rides within 90 minutes, limits active created rides to 3, caps chat rate at 20 messages/minute (with 10-minute alert throttling), and caps reports to 10/day.
- **HER Mode database enforcement:** Male / non-female accounts cannot query `women_only` rides via RLS, cannot create or join them even by direct UUID, and cannot switch gender after onboarding (`save_profile()`). Admins can block reported `HER_MISUSE` accounts and immediately remove them from active rides.
- **Private Cab Safety & UPI History:** Cab plate/model and the ride host's optional account UPI QR (client-side `<canvas>` compressed, stored under RLS in `contacts`), UPI ID, and UPI Number are returned *only* to ride members via `get_ride_private_details()`, and stay permanently archived in **My rides → Past** even after completion. Every ride also includes a 1-tap **WhatsApp Family Safety Card** (with optional saved parent WhatsApp number in Profile).
- **Cold-start / partial campus adoption:** Passive **Route Watch** alerts notify students when someone later posts a matching route, **En-route corridor matching** surfaces cabs heading farther along NH-16, and 1-tap **WhatsApp / Copy invite link** (`/?ride=<id>`) bridges existing hostel groups.
- **Timezones:** All timestamps are stored as `timestamptz` (UTC) in Postgres and parsed/formatted in `Asia/Kolkata` (IST).

### Google Maps & Cab App Integration Trade-Off
- **Why Google Maps Routes + Places (server-side):** Real Visakhapatnam driving distance and live traffic duration power a transparent fare estimate (`₹100 base + ₹16/km + ₹1.5/min + airport/toll allowance`, rounded to ₹50) without exposing `GOOGLE_MAPS_API_KEY` to the browser (plus transient in-memory deduplication and a 400/403/429 error circuit breaker).
- **Why Uber uses pre-filled deep links instead of live fare scraping:** Uber restricts its Pricing/Ride Request API to enterprise partners and scraping violates Terms of Service. UniLoop provides 1-tap pre-filled **"Check in Uber"** and **"Route in Google Maps"** buttons with pickup & drop coordinates, lets the owner sync the real fare back via **Update fare**, and prompts co-riders to **verify the final bill directly with the ride admin** before paying.

---

## 5. Honest Limits & What Breaks First at 10× Scale

- **Notification delivery:** Uses live in-app Realtime alerts, optional browser notifications, and downloadable `.ics` calendar alarms rather than paid SMS/WhatsApp Business APIs.
- **Email OTP rate limit without custom SMTP:** Supabase's free built-in mailer caps emails per hour (solved in production by connecting a custom SMTP provider like Resend/SES).
- **What breaks first at 10× users (~30,000 students / holiday rush):**
  1. **Google Maps free quota & route fan-out:** Popular campus corridors (`GITAM → VTZ Airport`) should be cached in Postgres/Redis with a 10–15 min TTL instead of per-instance memory cache.
  2. **Supabase Realtime concurrent connections & chat fallback polling:** Free-tier Realtime connection limits and 3–6s visible-tab fallback polling would increase database load; scaling requires transaction pooling (PgBouncer), moving fully to Realtime + Web Push (VAPID), and removing fallback polling.
  3. **`run_ride_jobs()` row loop & client-side filtering:** Batch SQL `UPDATE`s with partial indexes on `(status, depart_at)` and server-side paginated search filters would replace the current 100-ride feed query.

---

## 6. Local Setup & Deployment

### Run Locally
1. Install dependencies and run all 46 tests (runs real Postgres in memory via PGlite — no cloud account required):
   ```bash
   npm install
   npm test
   ```
2. Create a free [Supabase](https://supabase.com/) project, copy `.env.example` to `.env.local`, and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `ALLOWED_EMAIL_DOMAIN` (e.g. `student.gitam.edu`)
   - `DEMO_PASSWORD` (random string for demo sandbox accounts; omit to hide demo login)
   - `GOOGLE_MAPS_API_KEY` *(optional — enables live Google Maps Routes, Places Autocomplete & Nearby GPS)*
   - `SUPABASE_SERVICE_ROLE_KEY` & `SUPABASE_DB_URL` *(used only by `db:setup` and `db:seed`)*
3. Initialize all 16 Postgres migrations and seed demo accounts:
   ```bash
   npm run db:setup
   npm run db:seed
   ```
4. Start the dev server:
   ```bash
   npm run dev
   ```

### Deploy on Vercel
1. Import this repository in [Vercel](https://vercel.com/) and add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `ALLOWED_EMAIL_DOMAIN`, `DEMO_PASSWORD` (optional), and `GOOGLE_MAPS_API_KEY` (optional). Do **not** add `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_DB_URL` to Vercel.
2. In **Supabase → Authentication → URL Configuration**, set **Site URL** to your production URL (`https://uniloop-iota.vercel.app`) and add `https://uniloop-iota.vercel.app/**` to **Redirect URLs**.

---

## 7. Key Files Map

- **`supabase/migrations/0001_core.sql` – `0016_account_upi_credentials.sql`** — Complete Postgres schema (`places`, `profiles`, `contacts`, `rides`, `ride_members`, `ride_messages`, `ride_private_details`, `ride_waitlist`, `ride_watches`, `notifications`, `reports`), RLS policies, `FOR UPDATE` locking, HER Mode enforcement, cab/UPI history, and `pg_cron` jobs.
- **`src/proxy.ts` & `src/app/auth/callback/route.ts`** — Session refresh middleware, route protection, and Supabase auth callback handler.
- **`src/app/rides/actions.ts`, `src/app/profile/actions.ts`, `src/app/admin/actions.ts`** — Next.js Server Actions validating inputs and calling Postgres RPCs (including the `/admin` Live Race Test).
- **`src/lib/routes.server.ts`** — Server-only Google Maps Routes API, Places API (New) Autocomplete & Nearby GPS lookup, smart fare calculation, and free-tier fallbacks.
- **`src/components/rides-feed-client.tsx`, `create-ride-sheet.tsx`, `ride-detail-sheet.tsx`, `ride-chat.tsx`, `upi-credentials-fields.tsx`** — Mobile-first Search, Post Ride timeline, 3-tab Ride Details (`Overview`, `Cab & Pay`, `Chat`), live Realtime sync, and canvas-compressed UPI QR uploader.
- **`tests/db.test.ts` & `tests/helpers.test.ts`** — 46 automated integration & unit tests covering concurrency locks, RLS privacy, HER Mode, chat, waitlists, luggage, UPI credentials, completion, and helper utilities.

---

## 8. AI Coding Tools Disclosure

In accordance with the Lambda Hackathon rules, this project was developed with assistance from **Google Antigravity** (AI coding assistant) for scaffolding, SQL migration drafting, React/TypeScript UI implementation, and test generation. All product requirements, campus workflow design, Visakhapatnam route & safety trade-offs, live two-device QA testing, and verification (`tsc`, `eslint`, `vitest`, `next build`, and live Supabase/Vercel deployment) were directed and validated by the team.
