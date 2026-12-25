"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ensureRealtimeAuth } from "@/lib/supabase/client";
import type { MyProfile } from "@/lib/types";

interface AppShellProps {
  profile: MyProfile;
  initialUnread: number;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/", label: "Search", icon: SearchIcon },
  { href: "/my-rides", label: "My rides", icon: CarIcon },
  { href: "/alerts", label: "Alerts", icon: BellIcon },
  { href: "/profile", label: "Profile", icon: UserIcon },
];

export function AppShell({ profile, initialUnread, children }: AppShellProps) {
  const pathname = usePathname();
  // Tie Realtime delta to the latest server-rendered initialUnread so router.refresh()
  // never double-counts notifications and visiting /alerts cleanly resets the badge to 0.
  const [realtimeDelta, setRealtimeDelta] = useState({ base: initialUnread, extra: 0 });
  const baseRef = useRef(initialUnread);
  const pathnameRef = useRef(pathname);

  useEffect(() => {
    baseRef.current = initialUnread;
    pathnameRef.current = pathname;
  }, [initialUnread, pathname]);

  // Live unread badge + optional browser alerts via authenticated Supabase Realtime.
  useEffect(() => {
    let active = true;
    let clientRef: Awaited<ReturnType<typeof ensureRealtimeAuth>> | null = null;
    let channelRef: ReturnType<Awaited<ReturnType<typeof ensureRealtimeAuth>>["channel"]> | null = null;

    const handleAlertsRead = () => {
      setRealtimeDelta({ base: baseRef.current, extra: 0 });
    };
    window.addEventListener("uniloop-alerts-read", handleAlertsRead);

    ensureRealtimeAuth().then((supabase) => {
      if (!active) return;
      clientRef = supabase;
      channelRef = supabase
        .channel(`notif-badge-${profile.id}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "notifications",
            filter: `user_id=eq.${profile.id}`,
          },
          (payload) => {
            if (!active) return;
            if (pathnameRef.current !== "/alerts") {
              setRealtimeDelta((prev) =>
                prev.base === baseRef.current
                  ? { base: prev.base, extra: prev.extra + 1 }
                  : { base: baseRef.current, extra: 1 },
              );
            }
            try {
              if (
                typeof window !== "undefined" &&
                "Notification" in window &&
                Notification.permission === "granted" &&
                localStorage.getItem("uniloop-browser-alerts") !== "off"
              ) {
                const row = payload.new as { title?: string; body?: string };
                if (row?.title) {
                  new Notification(row.title, {
                    body: row.body ?? "",
                    icon: "/icon",
                  });
                }
              }
            } catch {
              // Browser notifications not supported in this context; ignore safely.
            }
          },
        )
        .subscribe();
    });

    return () => {
      active = false;
      window.removeEventListener("uniloop-alerts-read", handleAlertsRead);
      if (clientRef && channelRef) clientRef.removeChannel(channelRef);
    };
  }, [profile.id]);

  const liveExtra = realtimeDelta.base === initialUnread ? realtimeDelta.extra : 0;
  const unread = pathname === "/alerts" ? 0 : initialUnread + liveExtra;

  return (
    <div className="min-h-dvh pb-24 md:pb-10">
      {/* Demo / Blocked status banners */}
      {profile.is_demo && (
        <div className="bg-[var(--ink)] px-4 py-1.5 text-center text-[11px] font-medium text-white sm:py-2 sm:text-xs">
          Demo mode ({profile.role === "admin" ? "Admin" : "Student"}) · Isolated sample data
        </div>
      )}
      {profile.is_blocked && (
        <div className="bg-[var(--danger)] px-4 py-2.5 text-center text-xs font-semibold text-white">
          Your account is currently blocked. You cannot create or join rides.
        </div>
      )}

      {/* Top header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)]/80 bg-[var(--bg)]/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:h-16 sm:px-6">
          <Link href="/" className="flex min-h-11 items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent)] text-sm font-bold text-white shadow-xs">
              U
            </span>
            <span className="text-lg font-bold tracking-tight">UniLoop</span>
          </Link>

          {/* Desktop navigation */}
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex min-h-10 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${
                    active
                      ? "bg-[var(--ink)] text-white"
                      : "text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                  {item.href === "/alerts" && unread > 0 && (
                    <span className="ml-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-[11px] font-bold text-white">
                      {unread > 9 ? "9+" : unread}
                    </span>
                  )}
                </Link>
              );
            })}
            {profile.role === "admin" && (
              <Link
                href="/admin"
                aria-current={pathname.startsWith("/admin") ? "page" : undefined}
                className={`ml-1 flex min-h-10 items-center rounded-full px-4 py-2 text-sm font-semibold transition ${
                  pathname.startsWith("/admin")
                    ? "bg-[var(--accent)] text-white"
                    : "bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                }`}
              >
                Admin
              </Link>
            )}
          </nav>

          {/* Mobile quick Admin pill if admin */}
          {profile.role === "admin" && (
            <Link
              href="/admin"
              aria-current={pathname.startsWith("/admin") ? "page" : undefined}
              className={`inline-flex min-h-10 items-center rounded-full px-3.5 text-xs font-semibold transition md:hidden ${
                pathname.startsWith("/admin")
                  ? "bg-[var(--accent)] text-white"
                  : "bg-[var(--accent-soft)] text-[var(--accent)]"
              }`}
            >
              Admin
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-4 sm:px-6 sm:py-6">{children}</main>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Mobile navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1 px-2 pt-2">
          {NAV_ITEMS.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-2xl text-xs font-semibold transition ${
                  active ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"
                }`}
              >
                <span
                  className={`relative flex h-7 w-12 items-center justify-center rounded-full transition ${
                    active ? "bg-[var(--accent-soft)]" : ""
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {item.href === "/alerts" && unread > 0 && (
                    <span className="absolute -right-0.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold text-white">
                      {unread > 9 ? "9+" : unread}
                    </span>
                  )}
                </span>
                <span className="leading-none">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function CarIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" />
      <circle cx="7" cy="17" r="2" />
      <path d="M9 17h6" />
      <circle cx="17" cy="17" r="2" />
    </svg>
  );
}

function BellIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

function UserIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="5" />
      <path d="M20 21a8 8 0 0 0-16 0" />
    </svg>
  );
}
