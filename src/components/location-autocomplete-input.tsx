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

/**
 * Direct-typing location input with live exact-location predictions as you type.
 * Shows popular Visakhapatnam campus & travel hubs on focus, and streams live
 * predicted locations from Google Places API (New) as the student types.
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
  const sessionTokenRef = useRef<string>(makeSessionToken());
  const lastQueryRef = useRef<string>("");

  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [provider, setProvider] = useState<"google_maps" | "osm" | null>(null);
  const [predictions, setPredictions] = useState<PlacePrediction[]>([]);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const skipNextFetchRef = useRef<boolean>(false);

  const trimmed = displayText.trim();

  const matchingPresets = useMemo(() => {
    if (!trimmed) return places;
    const q = trimmed.toLowerCase();
    return places.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.short_name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q),
    );
  }, [places, trimmed]);

  useEffect(() => {
    function handlePointerDown(e: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  useEffect(() => {
    if (!focused || trimmed.length < 2) {
      return;
    }
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    if (lastQueryRef.current === trimmed) return;

    let active = true;
    const timer = setTimeout(() => {
      lastQueryRef.current = trimmed;
      setLoading(true);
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
        }
      });
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [focused, trimmed]);

  type OptionItem =
    | { kind: "prediction"; item: PlacePrediction }
    | { kind: "preset"; item: Place };

  const options: OptionItem[] = useMemo(() => {
    if (trimmed.length < 2) {
      return places.map((p) => ({ kind: "preset" as const, item: p }));
    }
    const list: OptionItem[] = [];
    for (const p of predictions) {
      list.push({ kind: "prediction", item: p });
    }
    for (const preset of matchingPresets) {
      const already = list.some(
        (o) =>
          o.kind === "prediction" &&
          o.item.mainText.toLowerCase() === preset.name.toLowerCase(),
      );
      if (!already) list.push({ kind: "preset", item: preset });
    }
    return list.slice(0, 6);
  }, [trimmed, places, predictions, matchingPresets]);

  function chooseOption(opt: OptionItem) {
    skipNextFetchRef.current = true;
    if (opt.kind === "preset") {
      lastQueryRef.current = opt.item.name;
      onSelectPlace({
        storedValue: opt.item.id,
        displayText: opt.item.name,
      });
    } else {
      lastQueryRef.current = opt.item.value;
      sessionTokenRef.current = makeSessionToken();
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
    if (!focused || options.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((idx) => (idx + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((idx) => (idx <= 0 ? options.length - 1 : idx - 1));
    } else if (e.key === "Enter" && activeIndex >= 0 && options[activeIndex]) {
      e.preventDefault();
      chooseOption(options[activeIndex]);
    } else if (e.key === "Escape") {
      setFocused(false);
    }
  }

  const showDropdown = focused && (loading || options.length > 0);

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={id} className="block text-xs font-semibold text-[var(--ink-muted)]">
        {label}
      </label>

      <div className="mt-1 flex items-center rounded-2xl border border-[var(--border)] bg-[var(--bg)] pr-2 transition focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)]">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={showDropdown}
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
            setFocused(true);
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
              setPredictions([]);
              setLoading(false);
              lastQueryRef.current = "";
              onChangeText("");
              setFocused(true);
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs text-[var(--ink-muted)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
          >
            ✕
          </button>
        )}
      </div>

      <AnimatePresence>
        {showDropdown && (
          <motion.div
            id={listboxId}
            role="listbox"
            aria-label={`${label} suggestions`}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="card-shadow-lg absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
          >
            {trimmed.length < 2 && (
              <p className="border-b border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Popular Visakhapatnam hubs — or keep typing any place
              </p>
            )}

            {loading && predictions.length === 0 && (
              <div className="space-y-2 p-3" aria-busy="true">
                <div className="h-9 animate-pulse rounded-xl bg-[var(--surface-muted)]" />
                <div className="h-9 animate-pulse rounded-xl bg-[var(--surface-muted)]" />
              </div>
            )}

            {options.length > 0 && (
              <ul className="max-h-56 divide-y divide-[var(--border)] overflow-y-auto">
                {options.map((opt, idx) => {
                  const isActive = idx === activeIndex;
                  const title = opt.kind === "preset" ? opt.item.name : opt.item.mainText;
                  const subtitle =
                    opt.kind === "preset"
                      ? "Visakhapatnam campus / travel hub"
                      : opt.item.secondaryText || opt.item.fullText;
                  const key = opt.kind === "preset" ? `preset-${opt.item.id}` : `pred-${opt.item.id}`;

                  return (
                    <li key={key} role="option" aria-selected={isActive}>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          chooseOption(opt);
                        }}
                        className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition ${
                          isActive
                            ? "bg-[var(--accent-soft)]"
                            : "hover:bg-[var(--bg)]"
                        }`}
                      >
                        <PinIcon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-[var(--ink)]">{title}</p>
                          {subtitle && (
                            <p className="truncate text-[11px] text-[var(--ink-muted)]">{subtitle}</p>
                          )}
                        </div>
                        {opt.kind === "preset" && (
                          <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                            Hub
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {provider === "google_maps" && predictions.length > 0 && (
              <p className="border-t border-[var(--border)] bg-[var(--bg)] px-3.5 py-1.5 text-right text-[10px] text-[var(--ink-muted)]">
                Powered by Google Maps
              </p>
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
