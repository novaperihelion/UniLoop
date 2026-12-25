// Applies all SQL migrations in supabase/migrations/ to your live Supabase
// Postgres database and configures allowed_domain in app_settings.
// Usage: npm run db:setup

import dotenv from "dotenv";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

dotenv.config({ path: ".env.local" });
dotenv.config();

const dbUrl = process.env.SUPABASE_DB_URL;
if (!dbUrl) {
  console.error("Missing SUPABASE_DB_URL in .env.local (or environment).");
  process.exit(1);
}

const allowedDomain = (process.env.ALLOWED_EMAIL_DOMAIN ?? "").trim().toLowerCase().replace(/^@/, "");

const client = new pg.Client({
  connectionString: dbUrl,
  ssl: { rejectUnauthorized: false },
});

const migrations = [
  "0001_core.sql",
  "0002_demo.sql",
  "0003_supabase_cron_realtime.sql",
  "0004_fare_update.sql",
  "0005_supabase_rides_realtime.sql",
  "0006_her_mode.sql",
  "0007_her_hardening.sql",
  "0008_ride_chat.sql",
  "0009_supabase_chat_realtime.sql",
  "0010_place_kind_city.sql",
  "0011_vizag_and_custom_places.sql",
  "0012_waitlist_and_demo_tools.sql",
  "0013_luggage_tripcode_trust_checkin.sql",
  "0014_upi_safety_watches.sql",
  "0015_complete_ride_rpc.sql",
  "0016_account_upi_credentials.sql",
];

try {
  await client.connect();
  for (const file of migrations) {
    const sql = readFileSync(join(process.cwd(), "supabase", "migrations", file), "utf8");
    console.log(`Applying ${file}...`);
    await client.query(sql);
  }

  if (allowedDomain) {
    await client.query(
      `insert into public.app_settings (key, value) values ('allowed_domain', $1)
       on conflict (key) do update set value = excluded.value`,
      [allowedDomain],
    );
    console.log(`Configured allowed_domain = @${allowedDomain}`);
  } else {
    console.log("ALLOWED_EMAIL_DOMAIN is empty — any email domain will be accepted.");
  }

  console.log("Database setup complete!");
} catch (err) {
  console.error("Database setup failed:", err.message);
  process.exit(1);
} finally {
  await client.end();
}
