// Spins up a real Postgres (PGlite = Postgres compiled to WebAssembly)
// in memory, fakes the tiny part of Supabase that our SQL needs
// (auth.users, auth.uid(), the API roles) and loads our migrations.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text not null,
    raw_app_meta_data jsonb not null default '{}'
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
`;

export type TestDb = Awaited<ReturnType<typeof createTestDb>>;

export async function createTestDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const file of [
    "0001_core.sql",
    "0002_demo.sql",
    "0004_fare_update.sql",
    "0006_her_mode.sql",
    "0007_her_hardening.sql",
    "0008_ride_chat.sql",
    "0010_place_kind_city.sql",
    "0011_vizag_and_custom_places.sql",
    "0012_waitlist_and_demo_tools.sql",
    "0013_luggage_tripcode_trust_checkin.sql",
    "0014_upi_safety_watches.sql",
    "0015_complete_ride_rpc.sql",
    "0016_account_upi_credentials.sql",
  ]) {
    await db.exec(readFileSync(join(__dirname, "..", "supabase", "migrations", file), "utf8"));
  }

  /** Run SQL as the database owner (like the Supabase dashboard). */
  async function admin<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return (await db.query<T>(sql, params)).rows;
  }

  /** Run SQL as a logged-in app user, with RLS switched on. */
  async function as<T = Record<string, unknown>>(uid: string, sql: string, params: unknown[] = []) {
    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
      await tx.exec("set local role authenticated");
      return (await tx.query<T>(sql, params)).rows;
    });
  }

  /** Create a user with a finished profile. */
  async function makeUser(
    name: string,
    opts: { demo?: boolean; admin?: boolean; email?: string; gender?: string } = {},
  ) {
    const email = opts.email ?? `${name.toLowerCase().replace(/\s+/g, ".")}.${Math.random().toString(36).slice(2, 7)}@college.edu`;
    const [{ id }] = await admin<{ id: string }>(
      "insert into auth.users (email, raw_app_meta_data) values ($1, $2) returning id",
      [email, JSON.stringify({ is_demo: !!opts.demo })],
    );
    const phone = "9" + String(Math.floor(Math.random() * 1e9)).padStart(9, "0");
    await as(id, "select save_profile($1, $2, $3)", [name, phone, opts.gender ?? "prefer_not_to_say"]);
    if (opts.admin) await admin("update profiles set role = 'admin' where id = $1", [id]);
    return { id, email, phone, name };
  }

  /** Create a ride as `uid`, departing `minutes` from now. */
  async function makeRide(uid: string, minutes: number, seats = 4, fare = 900, from = "campus", to = "hyd-airport") {
    const [ride] = await as<{ id: string }>(
      uid,
      "select * from create_ride($1, $2, now() + make_interval(mins => $3), $4, $5, null)",
      [from, to, minutes, seats, fare],
    );
    return ride.id;
  }

  return { db, admin, as, makeUser, makeRide };
}
