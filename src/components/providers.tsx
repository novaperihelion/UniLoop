"use client";

import { MotionConfig } from "motion/react";

/**
 * Wraps the app in MotionConfig with reducedMotion="user" so every animation
 * automatically respects the user's OS reduced-motion preference.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
