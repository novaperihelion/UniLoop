// TypeScript shapes of the rows our database returns.

export type RideStatus = "OPEN" | "FULL" | "COMPLETED" | "CANCELLED";
export type PlaceKind = "CAMPUS" | "AIRPORT" | "RAILWAY" | "CITY";
export type ReportReason = "NO_SHOW" | "HER_MISUSE" | "RUDE" | "SPAM" | "OTHER";
export type Gender = "female" | "male" | "other" | "prefer_not_to_say";

export interface Place {
  id: string;
  name: string;
  short_name: string;
  kind: PlaceKind;
  sort_order: number;
}

export interface MyProfile {
  id: string;
  full_name: string | null;
  email: string;
  phone: string | null;
  role: "student" | "admin";
  gender: Gender | null;
  is_demo: boolean;
  is_blocked: boolean;
  no_show_count: number;
  completed_rides: number;
  upi_id: string | null;
  upi_number: string | null;
  upi_qr_data: string | null;
}

/** One row of the ride_feed view. */
export interface Ride {
  id: string;
  from_place: string;
  to_place: string;
  depart_at: string; // ISO timestamp (UTC)
  seats_total: number;
  member_count: number;
  seats_left: number;
  est_fare: number;
  share_now: number;
  share_if_join: number;
  status: RideStatus;
  note: string | null;
  trip_code: string | null;
  creator_id: string;
  creator_name: string | null;
  creator_no_shows: number;
  creator_completed_rides: number;
  time_version: number;
  created_at: string;
  women_only: boolean;
  all_members_female: boolean;
  i_am_member: boolean;
  i_am_waitlisted: boolean;
  waitlist_count: number;
  total_bags: number;
}

/** One row of the my_ride_feed view (a ride I'm in). */
export interface MyRide extends Ride {
  joined_at: string;
  confirmed_at: string | null;
  accepted_version: number;
  my_bags: number;
  my_at_pickup_at: string | null;
  my_paid_at: string | null;
  my_paid_confirmed_at: string | null;
  cab_plate: string | null;
  cab_model: string | null;
  payer_upi: string | null;
  needs_time_accept: boolean;
  needs_confirm: boolean;
}

export interface RidePrivateDetails {
  cab_plate: string | null;
  cab_model: string | null;
  payer_upi: string | null;
  payer_upi_number: string | null;
  payer_upi_qr: string | null;
}

export interface RideWatch {
  id: number;
  from_place: string;
  to_place: string;
  target_at: string;
  women_only: boolean;
  notified_at: string | null;
  created_at: string;
}

export interface RideMember {
  user_id: string;
  full_name: string;
  phone: string;
  is_creator: boolean;
  joined_at: string;
  confirmed: boolean;
  accepted_current_time: boolean;
  no_show_count: number;
  completed_rides: number;
  bags: number;
  at_pickup_at: string | null;
  paid_at: string | null;
  paid_confirmed_at: string | null;
}

export interface AppNotification {
  id: number;
  ride_id: string | null;
  kind: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface RideMessage {
  id: number;
  ride_id: string;
  user_id: string;
  sender_name: string;
  body: string;
  created_at: string;
}
