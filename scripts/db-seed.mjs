// Creates the 7 isolated demo accounts (Asha, Rohan, Priya, Kabir, Meera,
// Arjun, and Demo Admin), promotes any ADMIN_EMAILS to admin, and runs
// reseed_demo_data() so judges see fresh rides immediately.
// Usage: npm run db:seed

import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config({ path: ".env.local" });
dotenv.config();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const demoPassword = process.env.DEMO_PASSWORD;

if (!url || !serviceKey || !demoPassword) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or DEMO_PASSWORD in .env.local.");
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const DEMO_USERS = [
  "asha@demo.example.com",
  "rohan@demo.example.com",
  "priya@demo.example.com",
  "kabir@demo.example.com",
  "meera@demo.example.com",
  "arjun@demo.example.com",
  "admin@demo.example.com",
];

// 1. Ensure each demo auth user exists with app_metadata.is_demo = true
const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({ perPage: 200 });
if (listErr) {
  console.error("Failed to list users:", listErr.message);
  process.exit(1);
}

const existingByEmail = new Map(listData.users.map((u) => [(u.email ?? "").toLowerCase(), u]));

for (const email of DEMO_USERS) {
  const existing = existingByEmail.get(email);
  if (!existing) {
    const { error } = await supabase.auth.admin.createUser({
      email,
      password: demoPassword,
      email_confirm: true,
      app_metadata: { is_demo: true },
    });
    if (error) {
      console.error(`Failed to create ${email}:`, error.message);
      process.exit(1);
    }
    console.log(`Created demo user: ${email}`);
  } else {
    await supabase.auth.admin.updateUserById(existing.id, {
      password: demoPassword,
      email_confirm: true,
      app_metadata: { ...existing.app_metadata, is_demo: true },
    });
    console.log(`Updated demo user: ${email}`);
  }
}

// 2. Promote any configured ADMIN_EMAILS
const adminEmails = (process.env.ADMIN_EMAILS ?? "")
  .split(",")
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

for (const email of adminEmails) {
  const { data: contact } = await supabase
    .from("contacts")
    .select("user_id")
    .eq("email", email)
    .maybeSingle();
  if (contact?.user_id) {
    await supabase.from("profiles").update({ role: "admin" }).eq("id", contact.user_id);
    console.log(`Promoted ${email} to admin.`);
  }
}

// 3. Seed demo rides, notifications, and sample report
const { error: seedErr } = await supabase.rpc("reseed_demo_data");
if (seedErr) {
  console.error("Failed to run reseed_demo_data():", seedErr.message);
  process.exit(1);
}

console.log("Demo seed complete! Judges can now sign in with Demo Student or Demo Admin.");
