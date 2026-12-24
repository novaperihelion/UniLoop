"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { useHerTheme } from "@/components/providers";
import { getSupabase } from "@/lib/supabase/client";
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
  const [extraUnread, setExtraUnread] = useState(0);
  const { isHerTheme, toggleHerTheme } = useHerTheme();
  const [herBurst, setHerBurst] = useState(false);
  const headerHerBtnRef = useRef<HTMLButtonElement | null>(null);

  // Live unread badge via Supabase Realtime on notifications.
  useEffect(() => {
    const supabase = getSupabase();
    const channel = supabase
      .channel(`notif-badge-${profile.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${profile.id}`,
        },
        () => {
          setExtraUnread((n) => n + 1);
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile.id]);

  const unread = pathname === "/alerts" ? 0 : initialUnread + extraUnread;
  const showHeaderHerToggle = profile.gender === "female" || isHerTheme;

  function handleHeaderHerToggle() {
    setHerBurst(true);
    toggleHerTheme(headerHerBtnRef.current);
    window.setTimeout(() => setHerBurst(false), 560);
  }

  return (
    <div className="min-h-dvh pb-28 md:pb-12">
      {/* Demo / Blocked status banners */}
      {profile.is_demo && (
        <div className="border-b border-[var(--border)] bg-[var(--btn-secondary-bg)] px-4 py-2 text-center text-xs font-medium text-[var(--btn-secondary-ink)]">
          Demo mode ({profile.role === "admin" ? "Admin" : "Student"}): viewing isolated sample data.
        </div>
      )}
      {profile.is_blocked && (
        <div className="bg-[var(--danger)] px-4 py-2.5 text-center text-xs font-semibold text-white">
          Your account is currently blocked. You cannot create or join rides.
        </div>
      )}

      {/* Floating Liquid Glass Top Header */}
      <div className="sticky top-0 z-30 px-3 pt-3 sm:px-6">
        <header className="glass-panel mx-auto flex h-14 max-w-5xl items-center justify-between rounded-full px-3 sm:h-16 sm:px-5">
          <Link href="/" className="flex items-center gap-2.5 rounded-full pr-2">
            <span className="brand-badge flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold">
              U
            </span>
            <span className="text-base font-bold tracking-tight sm:text-lg">UniLoop</span>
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
                  className={`btn-fluid relative flex items-center gap-2 px-4 py-2 text-sm font-semibold ${
                    active
                      ? "bg-[var(--accent)] text-[var(--accent-ink)] shadow-sm"
                      : "text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                  {item.href === "/alerts" && unread > 0 && (
                    <span className="ml-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--btn-secondary-bg)] px-1.5 text-[11px] font-bold text-[var(--btn-secondary-ink)]">
                      {unread > 9 ? "9+" : unread}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Right actions: HER Theme Toggle + Admin link */}
          <div className="flex items-center gap-1.5">
            {showHeaderHerToggle && (
              <button
                ref={headerHerBtnRef}
                type="button"
                aria-pressed={isHerTheme}
                onClick={handleHeaderHerToggle}
                className={`btn-fluid inline-flex h-9 items-center gap-1.5 border px-3 text-xs font-bold tracking-wide ${
                  herBurst ? "her-pulse" : ""
                } ${
                  isHerTheme
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)] shadow-sm"
                    : "border-[var(--her-border)] bg-[var(--her-soft)] text-[var(--her)] hover:border-[var(--her)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${isHerTheme ? "bg-white" : "bg-[var(--her)]"}`}
                />
                <span>HER</span>
              </button>
            )}

            {profile.role === "admin" && (
              <Link
                href="/admin"
                className={`btn-fluid inline-flex h-9 items-center px-3.5 text-xs font-semibold ${
                  pathname.startsWith("/admin")
                    ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                    : "bg-[var(--accent-soft)] text-[var(--accent-text)] hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]"
                }`}
              >
                Admin
              </Link>
            )}
          </div>
        </header>
      </div>

      {/* Page content with smooth 500ms fluid entrance */}
      <motion.main
        key={pathname}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
        className="mx-auto max-w-5xl px-4 py-6 sm:px-6"
      >
        {children}
      </motion.main>

      {/* Mobile Floating Liquid Glass Bottom Dock */}
      <div className="pb-safe pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 md:hidden">
        <nav
          aria-label="Mobile navigation"
          className="glass-panel pointer-events-auto mx-auto grid max-w-md grid-cols-4 rounded-full p-1.5"
        >
          {NAV_ITEMS.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`btn-fluid relative flex min-h-12 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                  active
                    ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <span className="relative">
                  <Icon className="h-5 w-5" />
                  {item.href === "/alerts" && unread > 0 && (
                    <span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--btn-secondary-bg)] px-1 text-[10px] font-bold text-[var(--btn-secondary-ink)]">
                      {unread > 9 ? "9+" : unread}
                    </span>
                  )}
                </span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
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
