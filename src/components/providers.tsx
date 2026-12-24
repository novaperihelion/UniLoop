"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { MotionConfig } from "motion/react";

const STORAGE_KEY = "uniloop-her-theme";

interface HerThemeContextValue {
  isHerTheme: boolean;
  toggleHerTheme: (triggerEl?: HTMLElement | null) => void;
  setHerTheme: (next: boolean, triggerEl?: HTMLElement | null) => void;
}

const HerThemeContext = createContext<HerThemeContextValue>({
  isHerTheme: false,
  toggleHerTheme: () => {},
  setHerTheme: () => {},
});

export function useHerTheme() {
  return useContext(HerThemeContext);
}

function applyRootTheme(active: boolean) {
  const root = document.documentElement;
  if (active) {
    root.setAttribute("data-theme", "her");
  } else {
    root.removeAttribute("data-theme");
  }
  try {
    localStorage.setItem(STORAGE_KEY, active ? "her" : "default");
  } catch {
    // Storage unavailable (private mode); visual state still works in memory.
  }
}

/**
 * Wraps the app in MotionConfig (respecting OS reduced-motion), manages the
 * persistent HER visual theme with a 600ms expanding-circle View Transition,
 * and registers the lightweight PWA service worker in production.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  const [isHerTheme, setIsHerTheme] = useState<boolean>(() => {
    if (typeof document === "undefined") return false;
    return document.documentElement.getAttribute("data-theme") === "her";
  });

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Non-fatal: app works normally without a service worker.
      });
    }
  }, []);

  const setHerTheme = useCallback((next: boolean, triggerEl?: HTMLElement | null) => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const commit = () => {
      flushSync(() => {
        setIsHerTheme(next);
      });
      applyRootTheme(next);
    };

    const docWithVT = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };

    // Quick fade only when reduced motion is preferred
    if (prefersReduced) {
      if (typeof docWithVT.startViewTransition === "function") {
        const vt = docWithVT.startViewTransition(commit);
        vt.ready.then(() => {
          document.documentElement.animate(
            { opacity: [0.6, 1] },
            { duration: 150, easing: "ease-out", pseudoElement: "::view-transition-new(root)" },
          );
        }).catch(() => {});
      } else {
        commit();
      }
      return;
    }

    // Standard View Transitions API: 600ms expanding circle from the HER button
    if (typeof docWithVT.startViewTransition === "function") {
      const rect = triggerEl?.getBoundingClientRect();
      const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y),
      );

      const transition = docWithVT.startViewTransition(commit);
      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${endRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 600,
              easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
              pseudoElement: "::view-transition-new(root)",
            },
          );
        })
        .catch(() => {
          // Graceful fallback if transition was aborted
        });
      return;
    }

    // Simple cross-fade fallback for browsers without View Transitions API
    document.documentElement.classList.add("theme-crossfade");
    commit();
    window.setTimeout(() => {
      document.documentElement.classList.remove("theme-crossfade");
    }, 320);
  }, []);

  const toggleHerTheme = useCallback(
    (triggerEl?: HTMLElement | null) => {
      setHerTheme(!isHerTheme, triggerEl);
    },
    [isHerTheme, setHerTheme],
  );

  return (
    <HerThemeContext.Provider value={{ isHerTheme, toggleHerTheme, setHerTheme }}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </HerThemeContext.Provider>
  );
}
