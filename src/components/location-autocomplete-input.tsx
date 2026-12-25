"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { suggestPlacesAction } from "@/app/rides/actions";
import type { PlacePrediction } from "@/lib/routes.server";
import type { Place } from "@/lib/types";

interface LocationAutocompleteInputProps {
  id: string;
  label: string;
  placeholder: string;
  displayText: string;
  places: Place[];
  onChangeText: (text: string) => void;
  onSelectPlace: (selected: {
    storedValue: string;
    displayText: string;
    placeId?: string;
  }) => void;
}

function makeSessionToken() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function presetMatchesQuery(preset: Place, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const hay = `${preset.name} ${preset.short_name} ${preset.id}`.toLowerCase();
  if (hay.includes(q)) return true;

  // Common Visakhapatnam student search aliases (e.g. "vizag airport", "vizag station", "campus")
  const norm = q.replace(/\bvizag\b/g, "visakhapatnam").replace(/\bstn\b/g, "station");
  if (hay.includes(norm)) return true;

  const tokens = norm.split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length > 0 && tokens.every((t) => hay.includes(t))) return true;
  if (preset.id === "campus" && /\b(gitam|rushikonda|campus|hostel)\b/.test(norm)) return true;
  if (preset.id === "vtz-airport" && /\b(airport|vtz|flight)\b/.test(norm)) return true;
  if (preset.id === "vskp-station" && /\b(railway|station|train|vskp)\b/.test(norm)) return true;
  if (preset.id === "duvvada" && /\b(duvvada|dvd)\b/.test(norm)) return true;
  if (preset.id === "rtc-complex" && /\b(rtc|dwaraka|bus)\b/.test(norm)) return true;
  if (preset.id === "maddilapalem" && /\b(maddilapalem)\b/.test(norm)) return true;
  return false;
}

function formatApproxKm(meters?: number): string | null {
  if (typeof meters !== "number" || meters <= 0) return null;
  const km = meters / 1000;
  return km < 1 ? `${Math.round(meters / 50) * 50} m` : `${km.toFixed(1)} km`;
}

/**
 * Direct-typing location input with live Visakhapatnam predictions as you type.
 * Renders the suggestion list inline right beneath the input so it never clips
 * off-screen behind mobile keyboards inside bottom sheets, and displays full
 * 2-line Visakhapatnam addresses cleanly.
 */
export function LocationAutocompleteInput({
  id,
  label,
  placeholder,
  displayText,
  places,
  onChangeText,
  onSelectPlace,
}: LocationAutocompleteInputProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const sessionTokenRef = useRef<string>(makeSessionToken());
  const lastQueryRef = useRef<string>("");

  const [hasTyped, setHasTyped] = useState(false);
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [provider, setProvider] = useState<"google_maps" | "osm" | null>(null);
  const [predictions, setPredictions] = useState<PlacePrediction[]>([]);
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  const trimmed = displayText.trim();
  const isExactPreset = useMemo(
    () =>
      places.some(
        (p) =>
          p.name.toLowerCase() === trimmed.toLowerCase() ||
          p.id.toLowerCase() === trimmed.toLowerCase(),
      ),
    [places, trimmed],
  );

  const matchingPresets = useMemo(() => {
    if (!trimmed || isExactPreset) return places;
    return places.filter((p) => presetMatchesQuery(p, trimmed));
  }, [places, trimmed, isExactPreset]);

  // Close suggestions when tapping outside this field
  useEffect(() => {
    function handlePointerDown(e: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  // Debounced live predictions (>= 300ms) only when the user actually types a non-preset query
  useEffect(() => {
    if (!focused || !hasTyped || trimmed.length < 2) {
      return;
    }
    if (lastQueryRef.current === trimmed) return;

    let active = true;
    const timer = setTimeout(() => {
      lastQueryRef.current = trimmed;
      setLoading(true);
      setApiError(null);
      suggestPlacesAction({
        query: trimmed,
        sessionToken: sessionTokenRef.current,
      }).then((res) => {
        if (!active) return;
        setLoading(false);
        if (res.ok) {
          setProvider(res.provider);
          setPredictions(res.predictions);
          setActiveIndex(-1);
        } else {
          setPredictions([]);
          setApiError(res.error);
        }
      });
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [focused, hasTyped, trimmed]);

  type OptionItem =
    | { kind: "preset"; item: Place }
    | { kind: "prediction"; item: PlacePrediction };

  const visiblePresets = useMemo(
    () => (trimmed.length < 2 || isExactPreset ? places : matchingPresets.slice(0, 3)),
    [trimmed, isExactPreset, places, matchingPresets],
  );

  const visiblePredictions = useMemo(
    () => (trimmed.length >= 2 && hasTyped ? predictions.slice(0, 5) : []),
    [trimmed, hasTyped, predictions],
  );

  // Flat list for keyboard arrow navigation
  const allOptions: OptionItem[] = useMemo(
    () => [
      ...visiblePresets.map((item) => ({ kind: "preset" as const, item })),
      ...visiblePredictions.map((item) => ({ kind: "prediction" as const, item })),
    ],
    [visiblePresets, visiblePredictions],
  );

  function chooseOption(opt: OptionItem) {
    setHasTyped(false);
    if (opt.kind === "preset") {
      lastQueryRef.current = opt.item.name;
      setPredictions([]);
      onSelectPlace({
        storedValue: opt.item.id,
        displayText: opt.item.name,
      });
    } else {
      lastQueryRef.current = opt.item.value;
      sessionTokenRef.current = makeSessionToken();
      setPredictions([]);
      onSelectPlace({
        storedValue: opt.item.value,
        displayText: opt.item.value,
        placeId: opt.item.placeId,
      });
    }
    setFocused(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      // Never prematurely submit the parent Post a Ride form when picking a location
      e.preventDefault();
      if (focused && activeIndex >= 0 && allOptions[activeIndex]) {
        chooseOption(allOptions[activeIndex]);
      } else if (focused && allOptions.length > 0) {
        chooseOption(allOptions[0]);
      } else {
        setFocused(false);
      }
      return;
    }
    if (!focused || allOptions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((idx) => (idx + 1) % allOptions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((idx) => (idx <= 0 ? allOptions.length - 1 : idx - 1));
    } else if (e.key === "Escape") {
      setFocused(false);
    }
  }

  const showPanel =
    focused &&
    (loading ||
      visiblePresets.length > 0 ||
      visiblePredictions.length > 0 ||
      trimmed.length >= 2);

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={id} className="block text-xs font-semibold text-[var(--ink-muted)]">
        {label}
      </label>

      <div className="mt-1 flex items-center rounded-2xl border border-[var(--border)] bg-[var(--bg)] pr-1.5 transition focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)]">
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listboxId}
          aria-autocomplete="list"
          autoComplete="off"
          required
          minLength={2}
          maxLength={120}
          value={displayText}
          onFocus={() => setFocused(true)}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            const next = e.target.value;
            setHasTyped(true);
            setFocused(true);
            setApiError(null);
            if (next.trim().length < 2) {
              setPredictions([]);
              setLoading(false);
              lastQueryRef.current = "";
            }
            onChangeText(next);
          }}
          placeholder={placeholder}
          className="h-12 w-full bg-transparent px-3.5 text-base font-medium text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none sm:text-sm"
        />
        {displayText && (
          <button
            type="button"
            aria-label={`Clear ${label}`}
            onClick={() => {
              setHasTyped(true);
              setPredictions([]);
              setLoading(false);
              setApiError(null);
              lastQueryRef.current = "";
              onChangeText("");
              setFocused(true);
              inputRef.current?.focus();
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs text-[var(--ink-muted)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
          >
            ✕
          </button>
        )}
      </div>

      {/* Inline suggestions panel — flows naturally inside the bottom sheet so mobile keyboards never cover it */}
      <AnimatePresence>
        {showPanel && (
          <motion.div
            id={listboxId}
            role="listbox"
            aria-label={`${label} suggestions`}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
            className="card-shadow mt-2 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
          >
            {/* App quick-pick campus & travel hubs (kept clearly distinct from Maps API predictions) */}
            {visiblePresets.length > 0 && (
              <div>
                <p className="border-b border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                  Popular Visakhapatnam hubs
                </p>
                <ul className="divide-y divide-[var(--border)]">
                  {visiblePresets.map((preset, idx) => {
                    const isActive = idx === activeIndex;
                    return (
                      <li key={`preset-${preset.id}`} role="option" aria-selected={isActive}>
                        <button
                          type="button"
                          onClick={() => chooseOption({ kind: "preset", item: preset })}
                          className={`flex min-h-12 w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition ${
                            isActive ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--bg)] active:bg-[var(--accent-soft)]/60"
                          }`}
                        >
                          <PinIcon className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold leading-snug text-[var(--ink)]">
                              {preset.name}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                            Hub
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Live Visakhapatnam place predictions */}
            {loading && (
              <div className="border-t border-[var(--border)] p-3" aria-busy="true">
                <p className="mb-2 text-[11px] font-medium text-[var(--ink-muted)]">
                  Finding exact Visakhapatnam locations…
                </p>
                <div className="space-y-2">
                  <div className="h-10 animate-pulse rounded-xl bg-[var(--surface-muted)]" />
                  <div className="h-10 animate-pulse rounded-xl bg-[var(--surface-muted)]" />
                </div>
              </div>
            )}

            {!loading && visiblePredictions.length > 0 && (
              <div className={visiblePresets.length > 0 ? "border-t border-[var(--border)]" : ""}>
                <p className="border-b border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                  Visakhapatnam places
                </p>
                <ul className="max-h-60 divide-y divide-[var(--border)] overflow-y-auto">
                  {visiblePredictions.map((pred, idx) => {
                    const flatIdx = visiblePresets.length + idx;
                    const isActive = flatIdx === activeIndex;
                    const distLabel = formatApproxKm(pred.distanceMeters);
                    return (
                      <li key={`pred-${pred.id}`} role="option" aria-selected={isActive}>
                        <button
                          type="button"
                          onClick={() => chooseOption({ kind: "prediction", item: pred })}
                          className={`flex min-h-12 w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition ${
                            isActive ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--bg)] active:bg-[var(--accent-soft)]/60"
                          }`}
                        >
                          <PinIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 text-sm font-semibold leading-snug text-[var(--ink)]">
                              {pred.mainText}
                            </p>
                            {pred.secondaryText && (
                              <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-[var(--ink-muted)]">
                                {pred.secondaryText}
                              </p>
                            )}
                          </div>
                          {distLabel && (
                            <span className="mt-0.5 shrink-0 rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)]">
                              {distLabel}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {provider === "google_maps" && (
                  <p className="border-t border-[var(--border)] bg-[var(--bg)] px-3.5 py-1.5 text-right text-[10px] font-medium text-[var(--ink-muted)]">
                    Powered by Google
                  </p>
                )}
              </div>
            )}

            {/* Custom typed location fallback when no prediction matched or offline */}
            {!loading && trimmed.length >= 2 && visiblePredictions.length === 0 && hasTyped && (
              <div className="border-t border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5">
                {apiError && (
                  <p className="mb-1.5 text-[11px] text-[var(--ink-muted)]">{apiError}</p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setHasTyped(false);
                    setFocused(false);
                  }}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  Use &ldquo;{trimmed}&rdquo; as location ✓
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function PinIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}
