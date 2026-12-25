// Database rule tests. These run our real SQL migrations inside an
// in-memory Postgres (PGlite), so they test the actual functions and
// Row Level Security policies that run in production.
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./pgdb";

let t: TestDb;

beforeAll(async () => {
  t = await createTestDb();
});

async function ride(id: string) {
  const [r] = await t.admin<{ status: string; member_count: number; creator_id: string; seats_total: number }>(
    "select status, member_count, creator_id, seats_total from rides where id = $1",
    [id],
  );
  return r;
}

describe("joining and the last seat", () => {
  it("two users racing for the last seat: exactly one wins", async () => {
    const owner = await t.makeUser("Owner One");
    const b = await t.makeUser("Racer B");
    const c = await t.makeUser("Racer C");
    const rideId = await t.makeRide(owner.id, 600, 2); // 2 seats: owner + 1

    const results = await Promise.allSettled([
      t.as(b.id, "select join_ride($1)", [rideId]),
      t.as(c.id, "select join_ride($1)", [rideId]),
    ]);

    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(String(failed[0].reason.message)).toMatch(/filled up/);

    const r = await ride(rideId);
    expect(r.member_count).toBe(2);
    expect(r.status).toBe("FULL");
    const [{ n }] = await t.admin<{ n: number }>("select count(*)::int as n from ride_members where ride_id = $1", [rideId]);
    expect(n).toBe(2);
  });

  it("the database itself refuses overbooking even without the function", async () => {
    const owner = await t.makeUser("Owner Two");
    const rideId = await t.makeRide(owner.id, 600, 2);
    await expect(t.admin("update rides set member_count = 3 where id = $1", [rideId])).rejects.toThrow(/no_overbooking/);
  });

  it("a duplicate join is rejected", async () => {
    const owner = await t.makeUser("Owner Three");
    const b = await t.makeUser("Joiner Dup");
    const rideId = await t.makeRide(owner.id, 700);
    await t.as(b.id, "select join_ride($1)", [rideId]);
    await expect(t.as(b.id, "select join_ride($1)", [rideId])).rejects.toThrow(/already in this ride/);
    expect((await ride(rideId)).member_count).toBe(2);
  });

  it("you cannot be in two rides within 90 minutes", async () => {
    const a = await t.makeUser("Owner Clash");
    const b = await t.makeUser("Owner Clash2");
    const u = await t.makeUser("Busy User");
    const r1 = await t.makeRide(a.id, 1000);
    const r2 = await t.makeRide(b.id, 1060);
    await t.as(u.id, "select join_ride($1)", [r1]);
    await expect(t.as(u.id, "select join_ride($1)", [r2])).rejects.toThrow(/another ride/);
  });

  it("allows custom manually entered pickup and drop locations in Visakhapatnam", async () => {
    const u = await t.makeUser("Vizag Student");
    const [r] = await t.as<{ id: string; from_place: string; to_place: string }>(
      u.id,
      "select * from create_ride('campus', 'NAD Junction', now() + interval '4 hours', 3, 450, 'Near NAD flyover', false)",
    );
    expect(r.from_place).toBe("campus");
    expect(r.to_place).toBe("NAD Junction");

    // Same custom place (case-insensitive) is still rejected
    await expect(
      t.as(u.id, "select * from create_ride('MVP Colony', 'mvp colony', now() + interval '8 hours', 3, 300, null, false)"),
    ).rejects.toThrow(/different places/);
  });

  it("users without name and phone cannot create rides", async () => {
    const [{ id }] = await t.admin<{ id: string }>(
      "insert into auth.users (email) values ('nophone@college.edu') returning id",
    );
    await expect(
      t.as(id, "select create_ride('campus','hyd-airport', now() + interval '5 hours', 4, 900, null)"),
    ).rejects.toThrow(/name and phone/);
  });
});

describe("leaving", () => {
  it("creator leaves: the next member takes over; last one leaving cancels", async () => {
    const owner = await t.makeUser("Leaving Owner");
    const b = await t.makeUser("Second Member");
    const c = await t.makeUser("Third Member");
    const rideId = await t.makeRide(owner.id, 2000);
    await t.as(b.id, "select join_ride($1)", [rideId]);
    await t.admin(
      "update ride_members set joined_at = joined_at - interval '1 minute' where ride_id = $1 and user_id = $2",
      [rideId, b.id],
    );
    await t.as(c.id, "select join_ride($1)", [rideId]);

    await t.as(owner.id, "select leave_ride($1)", [rideId]);
    let r = await ride(rideId);
    expect(r.creator_id).toBe(b.id);
    expect(r.member_count).toBe(2);
    expect(r.status).toBe("OPEN");

    const notes = await t.admin("select kind from notifications where user_id = $1 and ride_id = $2", [b.id, rideId]);
    expect(notes.map((n) => n.kind)).toContain("OWNER_CHANGED");

    await t.as(b.id, "select leave_ride($1)", [rideId]);
    await t.as(c.id, "select leave_ride($1)", [rideId]);
    r = await ride(rideId);
    expect(r.member_count).toBe(0);
    expect(r.status).toBe("CANCELLED");
  });

  it("a full ride re-opens when someone leaves", async () => {
    const owner = await t.makeUser("Full Owner");
    const b = await t.makeUser("Full Member");
    const rideId = await t.makeRide(owner.id, 2200, 2);
    await t.as(b.id, "select join_ride($1)", [rideId]);
    expect((await ride(rideId)).status).toBe("FULL");
    await t.as(b.id, "select leave_ride($1)", [rideId]);
    expect((await ride(rideId)).status).toBe("OPEN");
  });
});

describe("privacy and permissions", () => {
  it("phone numbers are only visible to members of the same ride", async () => {
    const owner = await t.makeUser("Private Owner");
    const outsider = await t.makeUser("Outsider");
    const member = await t.makeUser("Insider");
    const rideId = await t.makeRide(owner.id, 2400);

    // Outsider: cannot read the owner's contact row, cannot list members.
    expect(await t.as(outsider.id, "select phone from contacts where user_id = $1", [owner.id])).toHaveLength(0);
    await expect(t.as(outsider.id, "select * from get_ride_members($1)", [rideId])).rejects.toThrow(/Join the ride/);

    await t.as(member.id, "select join_ride($1)", [rideId]);
    const rows = await t.as<{ phone: string }>(member.id, "select phone from contacts where user_id = $1", [owner.id]);
    expect(rows[0].phone).toBe(owner.phone);
    const members = await t.as(member.id, "select * from get_ride_members($1)", [rideId]);
    expect(members).toHaveLength(2);
  });

  it("users cannot write to tables directly", async () => {
    const u = await t.makeUser("Sneaky");
    await expect(
      t.as(u.id, "insert into rides (creator_id, from_place, to_place, depart_at, seats_total, est_fare) values ($1, 'campus', 'hyd-airport', now() + interval '1 day', 4, 900)", [u.id]),
    ).rejects.toThrow(/permission denied/);
    await expect(t.as(u.id, "update profiles set role = 'admin' where id = $1", [u.id])).rejects.toThrow(/permission denied/);
  });

  it("sign-up is limited to the allowed college domain", async () => {
    await t.admin("insert into app_settings values ('allowed_domain', 'college.edu')");
    await expect(t.admin("insert into auth.users (email) values ('x@gmail.com')")).rejects.toThrow(/college.edu/);
    await t.admin("insert into auth.users (email) values ('ok@college.edu')");
    await t.admin("delete from app_settings where key = 'allowed_domain'");
  });

  it("demo users only see demo rides, real users never see demo rides", async () => {
    const realOwner = await t.makeUser("Real Owner");
    const demo = await t.makeUser("Demo Judge", { demo: true });
    const realRide = await t.makeRide(realOwner.id, 3000);
    const demoRide = await t.makeRide(demo.id, 3100);

    const demoSees = await t.as<{ id: string }>(demo.id, "select id from ride_feed");
    expect(demoSees.map((r) => r.id)).toContain(demoRide);
    expect(demoSees.map((r) => r.id)).not.toContain(realRide);

    const realSees = await t.as<{ id: string }>(realOwner.id, "select id from ride_feed");
    expect(realSees.map((r) => r.id)).not.toContain(demoRide);

    await expect(t.as(demo.id, "select join_ride($1)", [realRide])).rejects.toThrow(/not found/);
  });

  it("blocked users cannot join and are removed from upcoming rides", async () => {
    const admin = await t.makeUser("Admin Person", { admin: true });
    const owner = await t.makeUser("Block Owner");
    const bad = await t.makeUser("Bad Actor");
    const rideId = await t.makeRide(owner.id, 3300);
    await t.as(bad.id, "select join_ride($1)", [rideId]);

    await expect(t.as(owner.id, "select admin_set_blocked($1, true)", [bad.id])).rejects.toThrow(/Admins only/);
    await t.as(admin.id, "select admin_set_blocked($1, true)", [bad.id]);
    expect((await ride(rideId)).member_count).toBe(1);

    const other = await t.makeRide(owner.id, 6000);
    await expect(t.as(bad.id, "select join_ride($1)", [other])).rejects.toThrow(/blocked/);
  });
});

describe("time changes, confirmations and the scheduled job", () => {
  it("time change: members must accept again, or lose the seat at T-2h", async () => {
    const owner = await t.makeUser("Time Owner");
    const b = await t.makeUser("Time Member");
    const rideId = await t.makeRide(owner.id, 4000);
    await t.as(b.id, "select join_ride($1)", [rideId]);

    // Owner moves the ride to 2h50m from now (inside the 3-hour window).
    await t.as(owner.id, "select update_ride_time($1, now() + interval '170 minutes')", [rideId]);
    const [mine] = await t.as<{ needs_time_accept: boolean; needs_confirm: boolean }>(
      b.id, "select needs_time_accept, needs_confirm from my_ride_feed where id = $1", [rideId]);
    expect(mine.needs_time_accept).toBe(true);
    expect(mine.needs_confirm).toBe(true);

    // Job asks everyone to confirm.
    await t.admin("select run_ride_jobs()");
    const asked = await t.admin("select 1 from notifications where user_id = $1 and kind = 'CONFIRM_REQUEST' and ride_id = $2", [b.id, rideId]);
    expect(asked).toHaveLength(1);

    // Fast-forward: pretend we're now 1h55m before departure and they were asked 20 minutes ago.
    await t.admin("update rides set depart_at = now() + interval '115 minutes', confirm_requested_at = now() - interval '20 minutes' where id = $1", [rideId]);
    await t.admin("select run_ride_jobs()");
    const r = await ride(rideId);
    expect(r.member_count).toBe(1); // only the owner (who auto-accepted) stays
    const released = await t.admin("select 1 from notifications where user_id = $1 and kind = 'SEAT_RELEASED'", [b.id]);
    expect(released.length).toBeGreaterThan(0);
  });

  it("confirmed members keep their seat; late joiners count as confirmed", async () => {
    const owner = await t.makeUser("Confirm Owner");
    const b = await t.makeUser("Confirmer");
    const late = await t.makeUser("Late Joiner");
    const rideId = await t.makeRide(owner.id, 170); // within 3h, owner auto-confirmed
    await t.as(b.id, "select join_ride($1)", [rideId]); // joined within 3h => confirmed

    await t.admin("update rides set depart_at = now() + interval '110 minutes', confirm_requested_at = now() - interval '30 minutes' where id = $1", [rideId]);
    await t.admin("select run_ride_jobs()");
    expect((await ride(rideId)).member_count).toBe(2);

    await t.as(late.id, "select join_ride($1)", [rideId]);
    const [m] = await t.admin<{ confirmed_at: string | null }>(
      "select confirmed_at from ride_members where ride_id = $1 and user_id = $2", [rideId, late.id]);
    expect(m.confirmed_at).not.toBeNull();
  });

  it("warns a creator who is still alone three hours before", async () => {
    const owner = await t.makeUser("Lonely Owner");
    const rideId = await t.makeRide(owner.id, 175);
    await t.admin("select run_ride_jobs()");
    const warn = await t.admin("select 1 from notifications where user_id = $1 and kind = 'ALONE_WARNING' and ride_id = $2", [owner.id, rideId]);
    expect(warn).toHaveLength(1);
    await t.admin("select run_ride_jobs()"); // running again does not spam
    const again = await t.admin("select 1 from notifications where user_id = $1 and kind = 'ALONE_WARNING' and ride_id = $2", [owner.id, rideId]);
    expect(again).toHaveLength(1);
  });

  it("marks old rides as completed", async () => {
    const owner = await t.makeUser("Old Owner");
    const rideId = await t.makeRide(owner.id, 5000);
    await t.admin("update rides set depart_at = now() - interval '3 hours' where id = $1", [rideId]);
    await t.admin("select run_ride_jobs()");
    expect((await ride(rideId)).status).toBe("COMPLETED");
  });

  it("owner can update estimated fare and co-riders get notified", async () => {
    const owner = await t.makeUser("Fare Owner");
    const rider = await t.makeUser("Fare Rider");
    const rideId = await t.makeRide(owner.id, 5400, 4, 900);
    await t.as(rider.id, "select join_ride($1)", [rideId]);

    await expect(t.as(rider.id, "select update_ride_fare($1, 1200)", [rideId])).rejects.toThrow(/Only the ride owner/);
    await t.as(owner.id, "select update_ride_fare($1, 1200)", [rideId]);

    const [feed] = await t.as<{ est_fare: number; share_now: number }>(
      rider.id,
      "select est_fare, share_now from ride_feed where id = $1",
      [rideId],
    );
    expect(feed.est_fare).toBe(1200);
    expect(feed.share_now).toBe(600);

    const alerts = await t.admin("select kind from notifications where user_id = $1 and ride_id = $2", [rider.id, rideId]);
    expect(alerts.map((a) => a.kind)).toContain("FARE_UPDATED");
  });
});

describe("reports", () => {
  it("members can report a no-show after departure; admin upholds it", async () => {
    const admin = await t.makeUser("Report Admin", { admin: true });
    const owner = await t.makeUser("Report Owner");
    const ghost = await t.makeUser("Ghost Rider");
    const rideId = await t.makeRide(owner.id, 5200);
    await t.as(ghost.id, "select join_ride($1)", [rideId]);

    await expect(t.as(owner.id, "select report_user($1, $2, 'NO_SHOW', 'never came')", [rideId, ghost.id])).rejects.toThrow(/around departure/);
    await t.admin("update rides set depart_at = now() - interval '10 minutes' where id = $1", [rideId]);
    await t.as(owner.id, "select report_user($1, $2, 'NO_SHOW', 'never came')", [rideId, ghost.id]);
    await expect(t.as(owner.id, "select report_user($1, $2, 'NO_SHOW', null)", [rideId, ghost.id])).rejects.toThrow(/already reported/);

    const reports = await t.as<{ id: number; reported_id: string }>(admin.id, "select * from admin_list_reports()");
    const mine = reports.find((r) => r.reported_id === ghost.id)!;
    await t.as(admin.id, "select admin_resolve_report($1, true, 'confirmed')", [mine.id]);
    const [p] = await t.admin<{ no_show_count: number }>("select no_show_count from profiles where id = $1", [ghost.id]);
    expect(p.no_show_count).toBe(1);
  });
});

describe("HER mode (women-only rides)", () => {
  it("only female students can create, view, and join HER rides", async () => {
    const female1 = await t.makeUser("Diya", { gender: "female" });
    const female2 = await t.makeUser("Neha", { gender: "female" });
    const male = await t.makeUser("Vikram", { gender: "male" });

    // Male cannot create a HER ride
    await expect(
      t.as(
        male.id,
        "select * from create_ride('campus', 'hyd-airport', now() + interval '6 hours', 4, 1100, null, true)",
      ),
    ).rejects.toThrow(/Only female students/);

    // Female creates a HER ride
    const [herRide] = await t.as<{ id: string }>(
      female1.id,
      "select * from create_ride('campus', 'hyd-airport', now() + interval '6 hours', 4, 1100, 'HER cab', true)",
    );

    // RLS hides HER rides from male users
    const maleSees = await t.as<{ id: string }>(male.id, "select id from ride_feed where id = $1", [herRide.id]);
    expect(maleSees).toHaveLength(0);

    // Male cannot join even if given the ride UUID directly
    await expect(t.as(male.id, "select join_ride($1)", [herRide.id])).rejects.toThrow(/women-only/);

    // Another female sees it with women_only = true & all_members_female = true and can join
    const [feedRow] = await t.as<{ women_only: boolean; all_members_female: boolean }>(
      female2.id,
      "select women_only, all_members_female from ride_feed where id = $1",
      [herRide.id],
    );
    expect(feedRow.women_only).toBe(true);
    expect(feedRow.all_members_female).toBe(true);

    await t.as(female2.id, "select join_ride($1)", [herRide.id]);
    expect((await ride(herRide.id)).member_count).toBe(2);

    // A user in an active HER ride cannot switch gender away from female
    await expect(
      t.as(female2.id, "select save_profile('Neha', '9876543210', 'male')"),
    ).rejects.toThrow(/Leave your active HER/);

    // A male student cannot self-switch gender to female after onboarding
    await expect(
      t.as(male.id, "select save_profile('Vikram', '9876543211', 'female')"),
    ).rejects.toThrow(/locked after onboarding/);
  });

  it("supports HER_MISUSE reporting and immediate admin blocking", async () => {
    const admin = await t.makeUser("HER Admin", { admin: true, gender: "prefer_not_to_say" });
    const f1 = await t.makeUser("Kavya", { gender: "female" });
    const f2 = await t.makeUser("Misuser", { gender: "female" });

    const [herRide] = await t.as<{ id: string }>(
      f1.id,
      "select * from create_ride('campus', 'secunderabad', now() + interval '8 hours', 4, 700, null, true)",
    );
    await t.as(f2.id, "select join_ride($1)", [herRide.id]);

    // Report for HER_MISUSE (allowed immediately, does not require waiting for departure)
    await t.as(f1.id, "select report_user($1, $2, 'HER_MISUSE', 'Fake gender profile')", [herRide.id, f2.id]);

    const reports = await t.as<{ id: number; reason: string; reported_id: string }>(
      admin.id,
      "select * from admin_list_reports()",
    );
    const rep = reports.find((r) => r.reported_id === f2.id && r.reason === "HER_MISUSE")!;
    expect(rep).toBeDefined();

    // Admin upholds & blocks: offender is immediately removed from the HER ride
    await t.as(admin.id, "select admin_resolve_report($1, true, 'Blocked for HER misuse')", [rep.id]);
    await t.as(admin.id, "select admin_set_blocked($1, true)", [f2.id]);
    expect((await ride(herRide.id)).member_count).toBe(1);
  });
});

describe("ride group chat", () => {
  it("only members of the same ride can read and send messages, with throttled alerts", async () => {
    const owner = await t.makeUser("Chat Owner");
    const rider = await t.makeUser("Chat Rider");
    const outsider = await t.makeUser("Chat Outsider");
    const rideId = await t.makeRide(owner.id, 6200);
    await t.as(rider.id, "select join_ride($1)", [rideId]);

    // Outsider cannot read or send messages in this ride
    await expect(t.as(outsider.id, "select * from get_ride_messages($1)", [rideId])).rejects.toThrow(/Join the ride/);
    await expect(t.as(outsider.id, "select * from send_ride_message($1, 'hi')", [rideId])).rejects.toThrow(/Join the ride/);
    expect(await t.as(outsider.id, "select * from ride_messages where ride_id = $1", [rideId])).toHaveLength(0);

    // Members send messages about luggage
    await t.as(owner.id, "select * from send_ride_message($1, 'I have 1 big suitcase, will it fit?')", [rideId]);
    await t.as(owner.id, "select * from send_ride_message($1, 'Also a backpack')", [rideId]);
    await t.as(rider.id, "select * from send_ride_message($1, 'Yes! Sedan boot is plenty.')", [rideId]);

    const msgs = await t.as<{ body: string; sender_name: string }>(
      rider.id,
      "select * from get_ride_messages($1)",
      [rideId],
    );
    expect(msgs).toHaveLength(3);
    expect(msgs[0].body).toContain("suitcase");

    // Two messages within 10 minutes only triggered 1 throttled notification to rider
    const chatAlerts = await t.admin(
      "select 1 from notifications where user_id = $1 and ride_id = $2 and kind = 'CHAT_MESSAGE'",
      [rider.id, rideId],
    );
    expect(chatAlerts).toHaveLength(1);

    // Cancelled ride blocks new chat messages
    await t.as(owner.id, "select cancel_ride($1)", [rideId]);
    await expect(t.as(owner.id, "select * from send_ride_message($1, 'hello?')", [rideId])).rejects.toThrow(/cancelled/);
  });
});

describe("waitlist and demo admin tools", () => {
  it("waitlists a FULL ride and alerts the waitlisted user when a seat opens", async () => {
    const owner = await t.makeUser("WL Owner", { gender: "female" });
    const rider = await t.makeUser("WL Rider", { gender: "female" });
    const waiter = await t.makeUser("WL Waiter", { gender: "female" });
    const male = await t.makeUser("WL Male", { gender: "male" });

    // Create a 2-seat HER ride and fill it
    const [herRide] = await t.as<{ id: string }>(
      owner.id,
      "select * from create_ride('campus', 'vtz-airport', now() + interval '10 hours', 2, 650, null, true)",
    );
    await t.as(rider.id, "select join_ride($1)", [herRide.id]);
    expect((await ride(herRide.id)).status).toBe("FULL");

    // Male cannot waitlist a HER ride
    await expect(t.as(male.id, "select join_waitlist($1)", [herRide.id])).rejects.toThrow(/women-only/);

    // Female joins waitlist
    await t.as(waiter.id, "select join_waitlist($1)", [herRide.id]);
    const [feedBefore] = await t.as<{ i_am_waitlisted: boolean; waitlist_count: number }>(
      waiter.id,
      "select i_am_waitlisted, waitlist_count from ride_feed where id = $1",
      [herRide.id],
    );
    expect(feedBefore.i_am_waitlisted).toBe(true);
    expect(feedBefore.waitlist_count).toBe(1);

    // Rider leaves -> ride re-opens -> waitlisted user gets WAITLIST_OPEN alert
    await t.as(rider.id, "select leave_ride($1)", [herRide.id]);
    const alerts = await t.admin(
      "select kind from notifications where user_id = $1 and ride_id = $2",
      [waiter.id, herRide.id],
    );
    expect(alerts.map((a) => a.kind)).toContain("WAITLIST_OPEN");

    // Waiter joins -> automatically cleared from waitlist
    await t.as(waiter.id, "select join_ride($1)", [herRide.id]);
    const [feedAfter] = await t.as<{ i_am_waitlisted: boolean; waitlist_count: number }>(
      waiter.id,
      "select i_am_waitlisted, waitlist_count from ride_feed where id = $1",
      [herRide.id],
    );
    expect(feedAfter.i_am_waitlisted).toBe(false);
    expect(feedAfter.waitlist_count).toBe(0);
  });

  it("demo admin tools are blocked for real campus admins", async () => {
    const realAdmin = await t.makeUser("Real Admin", { admin: true, demo: false });
    await expect(t.as(realAdmin.id, "select admin_run_demo_jobs(true)")).rejects.toThrow(/Demo Admin/);
    await expect(t.as(realAdmin.id, "select admin_reset_demo_world()")).rejects.toThrow(/Demo Admin/);
  });
});

describe("luggage, flight/train code, trust score & pickup check-in", () => {
  it("tracks luggage total_bags, normalizes trip_code, computes completed_rides, and enforces pickup check-in window", async () => {
    const owner = await t.makeUser("Trip Owner");
    const rider = await t.makeUser("Trip Rider");

    const [created] = await t.as<{ id: string; trip_code: string }>(
      owner.id,
      "select * from create_ride('campus', 'vtz-airport', now() + interval '4 hours', 4, 700, null, false, ' 6e-512 ', 2)",
    );
    expect(created.trip_code).toBe("6E-512");

    await t.as(rider.id, "select join_ride($1, 2)", [created.id]);
    const [feed1] = await t.as<{ total_bags: number; trip_code: string }>(
      rider.id,
      "select total_bags, trip_code from ride_feed where id = $1",
      [created.id],
    );
    expect(feed1.total_bags).toBe(4);
    expect(feed1.trip_code).toBe("6E-512");

    // Rider updates their bags to 3 -> total_bags becomes 5 (SUV territory)
    await t.as(rider.id, "select update_my_bags($1, 3)", [created.id]);
    const [feed2] = await t.as<{ total_bags: number }>(
      rider.id,
      "select total_bags from ride_feed where id = $1",
      [created.id],
    );
    expect(feed2.total_bags).toBe(5);

    // Pickup check-in fails > 45 min before departure
    await expect(t.as(rider.id, "select mark_at_pickup($1)", [created.id])).rejects.toThrow(/45 minutes/);

    // Move inside 20 min before departure -> check-in succeeds and notifies owner
    await t.admin("update rides set depart_at = now() + interval '20 minutes' where id = $1", [created.id]);
    await t.as(rider.id, "select mark_at_pickup($1)", [created.id]);
    const members = await t.as<{ user_id: string; bags: number; at_pickup_at: string | null }>(
      owner.id,
      "select user_id, bags, at_pickup_at from get_ride_members($1)",
      [created.id],
    );
    const riderRow = members.find((m) => m.user_id === rider.id)!;
    expect(riderRow.bags).toBe(3);
    expect(riderRow.at_pickup_at).not.toBeNull();

    const pickupAlerts = await t.admin(
      "select kind from notifications where user_id = $1 and ride_id = $2 and kind = 'AT_PICKUP'",
      [owner.id, created.id],
    );
    expect(pickupAlerts).toHaveLength(1);

    // Completing the ride increments completed_rides trust count
    await t.admin("update rides set status = 'COMPLETED' where id = $1", [created.id]);
    const [prof] = await t.as<{ completed_rides: number }>(rider.id, "select completed_rides from get_my_profile()");
    expect(prof.completed_rides).toBe(1);
  });
});

describe("cab plate history, UPI settlement & passive route watches", () => {
  it("keeps cab plate & UPI private to members, preserves cab details in past history, and tracks UPI settlement", async () => {
    const owner = await t.makeUser("Cab Owner");
    const rider = await t.makeUser("Cab Rider");
    const outsider = await t.makeUser("Cab Outsider");

    const rideId = await t.makeRide(owner.id, 6600, 4, 650, "campus", "vtz-airport");
    await t.as(rider.id, "select join_ride($1, 1)", [rideId]);

    // Owner logs cab plate, model & UPI ID
    await t.as(owner.id, "select update_ride_cab_and_upi($1, 'ap 31 tv 4821', 'White Dzire', 'owner@okaxis')", [rideId]);

    // Outsider cannot read private details via RPC or direct RLS query
    await expect(t.as(outsider.id, "select * from get_ride_private_details($1)", [rideId])).rejects.toThrow(/Join the ride/);
    expect(await t.as(outsider.id, "select * from ride_private_details where ride_id = $1", [rideId])).toHaveLength(0);

    // Rider reads normalized plate & UPI
    const [priv] = await t.as<{ cab_plate: string; cab_model: string; payer_upi: string }>(
      rider.id,
      "select * from get_ride_private_details($1)",
      [rideId],
    );
    expect(priv.cab_plate).toBe("AP 31 TV 4821");
    expect(priv.payer_upi).toBe("owner@okaxis");

    // Rider marks paid -> owner confirms received
    await t.as(rider.id, "select mark_fare_paid($1)", [rideId]);
    await t.as(owner.id, "select confirm_fare_received($1, $2)", [rideId, rider.id]);

    // Complete ride -> cab plate & settled payment remain visible in My Rides history
    await t.admin("update rides set status = 'COMPLETED' where id = $1", [rideId]);
    const [historyRow] = await t.as<{ cab_plate: string; cab_model: string; my_paid_confirmed_at: string | null }>(
      rider.id,
      "select cab_plate, cab_model, my_paid_confirmed_at from my_ride_feed where id = $1",
      [rideId],
    );
    expect(historyRow.cab_plate).toBe("AP 31 TV 4821");
    expect(historyRow.cab_model).toBe("White Dzire");
    expect(historyRow.my_paid_confirmed_at).not.toBeNull();
    // Non-owner cannot mark completed, owner can, and co-rider is notified
    const rManual = await t.makeRide(owner.id, 3600);
    await t.as(rider.id, "select join_ride($1)", [rManual]);
    await expect(t.as(rider.id, "select complete_ride($1)", [rManual])).rejects.toThrow(/owner/i);
    const doneRows = await t.as<{ status: string }>(owner.id, "select status from complete_ride($1)", [rManual]);
    expect(doneRows[0].status).toBe("COMPLETED");
    const doneNotif = await t.admin("select kind from notifications where user_id = $1 and ride_id = $2", [
      rider.id,
      rManual,
    ]);
    expect(doneNotif.map((n) => n.kind)).toContain("RIDE_COMPLETED");
  });

  it("notifies passive route watchers when a matching ride is posted (respecting HER Mode)", async () => {
    const fWatcher = await t.makeUser("Female Watcher", { gender: "female" });
    const mWatcher = await t.makeUser("Male Watcher", { gender: "male" });
    const fPoster = await t.makeUser("Female Poster", { gender: "female" });

    // Both watch GITAM -> Duvvada ~12 hours from now
    await t.as(fWatcher.id, "select watch_route('campus', 'duvvada', now() + interval '12 hours', true)");
    await t.as(mWatcher.id, "select watch_route('campus', 'duvvada', now() + interval '12 hours', false)");

    // Female posts a HER ride on that route 12h20m from now
    const [herRide] = await t.as<{ id: string }>(
      fPoster.id,
      "select * from create_ride('campus', 'duvvada', now() + interval '12 hours 20 minutes', 4, 750, null, true)",
    );

    // Female watcher gets WATCH_MATCH; male watcher must NOT be alerted about a HER ride
    const fAlerts = await t.admin(
      "select kind from notifications where user_id = $1 and ride_id = $2 and kind = 'WATCH_MATCH'",
      [fWatcher.id, herRide.id],
    );
    const mAlerts = await t.admin(
      "select kind from notifications where user_id = $1 and ride_id = $2 and kind = 'WATCH_MATCH'",
      [mWatcher.id, herRide.id],
    );
    expect(fAlerts).toHaveLength(1);
    expect(mAlerts).toHaveLength(0);
  });

  it("stores optional account UPI QR, UPI ID & UPI number privately and exposes them to ride members", async () => {
    const owner = await t.makeUser("UPI Owner");
    const ownerBlank = await t.makeUser("No UPI Owner");
    const rider = await t.makeUser("UPI Rider");
    const outsider = await t.makeUser("UPI Outsider");
    const sampleQr = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    // Optional: saving with null UPI values works cleanly
    await t.as(
      ownerBlank.id,
      "select save_profile('No UPI Owner', '9876543210', null, null, null, null, true)",
    );
    const [blankProf] = await t.as<{ upi_id: string | null; upi_number: string | null; upi_qr_data: string | null }>(
      ownerBlank.id,
      "select upi_id, upi_number, upi_qr_data from get_my_profile()",
    );
    expect(blankProf.upi_id).toBeNull();
    expect(blankProf.upi_number).toBeNull();
    expect(blankProf.upi_qr_data).toBeNull();

    // Invalid UPI inputs are rejected by Postgres validation
    await expect(
      t.as(owner.id, "select save_profile('UPI Owner', '9876543211', null, 'not-a-upi', null, null, true)"),
    ).rejects.toThrow(/valid UPI ID/i);
    await expect(
      t.as(owner.id, "select save_profile('UPI Owner', '9876543211', null, null, '12345', null, true)"),
    ).rejects.toThrow(/10-digit/i);
    await expect(
      t.as(owner.id, "select save_profile('UPI Owner', '9876543211', null, null, null, 'https://evil.example/qr.png', true)"),
    ).rejects.toThrow(/PNG, JPEG, or WebP/i);

    // Owner saves optional UPI credentials on their account
    await t.as(
      owner.id,
      "select save_profile('UPI Owner', '9876543211', null, 'Owner.Gitam@OKAXIS', '9876501234', $1, true)",
      [sampleQr],
    );
    const [savedProf] = await t.as<{ upi_id: string; upi_number: string; upi_qr_data: string }>(
      owner.id,
      "select upi_id, upi_number, upi_qr_data from get_my_profile()",
    );
    expect(savedProf.upi_id).toBe("owner.gitam@okaxis");
    expect(savedProf.upi_number).toBe("9876501234");
    expect(savedProf.upi_qr_data).toBe(sampleQr);

    // Ride members see owner's account UPI QR, UPI ID & UPI number even before cab plate is logged
    const rideId = await t.makeRide(owner.id, 6800, 4, 700, "campus", "vtz-airport");
    await t.as(rider.id, "select join_ride($1, 1)", [rideId]);

    await expect(t.as(outsider.id, "select * from get_ride_private_details($1)", [rideId])).rejects.toThrow(/Join the ride/);

    const [priv] = await t.as<{
      cab_plate: string | null;
      payer_upi: string | null;
      payer_upi_number: string | null;
      payer_upi_qr: string | null;
    }>(rider.id, "select * from get_ride_private_details($1)", [rideId]);
    expect(priv.cab_plate).toBeNull();
    expect(priv.payer_upi).toBe("owner.gitam@okaxis");
    expect(priv.payer_upi_number).toBe("9876501234");
    expect(priv.payer_upi_qr).toBe(sampleQr);

    // Per-ride UPI ID overrides account UPI ID while preserving account QR & UPI number
    await t.as(owner.id, "select update_ride_cab_and_upi($1, 'AP 31 AB 1234', 'Innova', 'override@ybl')", [rideId]);
    const [priv2] = await t.as<{
      payer_upi: string | null;
      payer_upi_number: string | null;
      payer_upi_qr: string | null;
    }>(rider.id, "select * from get_ride_private_details($1)", [rideId]);
    expect(priv2.payer_upi).toBe("override@ybl");
    expect(priv2.payer_upi_number).toBe("9876501234");
    expect(priv2.payer_upi_qr).toBe(sampleQr);

    // When owner hasn't shared any UPI credentials, joined member gets cleanly nullable fields
    const rideBlank = await t.makeRide(ownerBlank.id, 7000, 4, 700, "campus", "vtz-airport");
    await t.as(rider.id, "select join_ride($1, 1)", [rideBlank]);
    const [privBlank] = await t.as<{
      payer_upi: string | null;
      payer_upi_number: string | null;
      payer_upi_qr: string | null;
    }>(rider.id, "select * from get_ride_private_details($1)", [rideBlank]);
    expect(privBlank.payer_upi).toBeNull();
    expect(privBlank.payer_upi_number).toBeNull();
    expect(privBlank.payer_upi_qr).toBeNull();
  });
});

describe("demo seed", () => {
  it("reseed_demo_data builds a demo world", async () => {
    for (const name of ["asha", "rohan", "priya", "kabir", "meera", "arjun", "admin"]) {
      await t.admin("insert into auth.users (email, raw_app_meta_data) values ($1, '{\"is_demo\": true}')", [`${name}@demo.example.com`]);
    }
    await t.admin("select reseed_demo_data()");
    const [{ n }] = await t.admin<{ n: number }>("select count(*)::int as n from rides where is_demo and status in ('OPEN','FULL')");
    expect(n).toBeGreaterThanOrEqual(7);
    // Running twice is safe.
    await t.admin("select reseed_demo_data()");
  });
});
