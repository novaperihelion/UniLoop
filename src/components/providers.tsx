"use client";

import { useEffect } from "react";
import { MotionConfig } from "motion/react";

/**
 * Wraps the app in MotionConfig with reducedMotion="user" and registers
 * the lightweight PWA service worker in production.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Non-fatal: app works normally without a service worker.
      });
    }
  }, []);

  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
