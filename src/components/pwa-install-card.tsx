"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { motion } from "motion/react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const emptySubscribe = () => () => {};

function getIsStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const standaloneMatch = window.matchMedia?.("(display-mode: standalone)").matches;
  const iosStandalone = Boolean((window.navigator as { standalone?: boolean }).standalone);
  return Boolean(standaloneMatch || iosStandalone);
}

function getIsIos(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/**
 * Clean, non-intrusive PWA install card for Profile.
 * Uses Chrome/Android's native beforeinstallprompt when available and
 * shows a crisp 1-line Add-to-Home-Screen guide on iOS Safari.
 */
export function PwaInstallCard() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [justInstalled, setJustInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);

  const isStandalone = useSyncExternalStore(emptySubscribe, getIsStandalone, () => false);
  const isIos = useSyncExternalStore(emptySubscribe, getIsIos, () => false);
  const installed = isStandalone || justInstalled;

  useEffect(() => {
    function onBeforeInstall(e: Event) {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    }
    function onInstalled() {
      setJustInstalled(true);
      setDeferredPrompt(null);
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function handleInstall() {
    if (!deferredPrompt) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setJustInstalled(true);
      }
      setDeferredPrompt(null);
    } finally {
      setInstalling(false);
    }
  }

  return (
    <div className="card-shadow rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-bold text-[var(--ink)]">Install UniLoop on your phone</p>
          {installed ? (
            <p className="mt-1 text-xs font-medium text-[var(--success)]">
              Installed as an app on this device ✓
            </p>
          ) : deferredPrompt ? (
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Add UniLoop to your home screen for 1-tap access and full-screen mode.
            </p>
          ) : isIos ? (
            <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
              On iPhone/iPad: tap <strong>Share (↑)</strong> in Safari, then choose{" "}
              <strong>Add to Home Screen</strong>.
            </p>
          ) : (
            <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
              Open your browser menu (<strong>⋮</strong>) and tap <strong>Install app</strong> or{" "}
              <strong>Add to Home screen</strong>.
            </p>
          )}
        </div>

        {!installed && deferredPrompt && (
          <motion.button
            type="button"
            disabled={installing}
            whileTap={{ scale: 0.96 }}
            onClick={handleInstall}
            className="h-10 shrink-0 rounded-full bg-[var(--ink)] px-4 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
          >
            {installing ? "Opening…" : "Install app"}
          </motion.button>
        )}
      </div>
    </div>
  );
}
