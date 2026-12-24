"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { getRideMessagesAction, sendRideMessageAction } from "@/app/rides/actions";
import { getSupabase } from "@/lib/supabase/client";
import { formatTime } from "@/lib/time";
import type { RideMember, RideMessage } from "@/lib/types";

interface RideChatProps {
  rideId: string;
  currentUserId: string;
  members: RideMember[];
  initialMessages: RideMessage[];
  disabled?: boolean;
  onMessageCountChange?: (count: number) => void;
}

const QUICK_PROMPTS = [
  "How much luggage is everyone carrying?",
  "Should we book a sedan or an SUV?",
  "Where at the gate should we meet?",
];

export function RideChat({
  rideId,
  currentUserId,
  members,
  initialMessages,
  disabled = false,
  onMessageCountChange,
}: RideChatProps) {
  const [messages, setMessages] = useState<RideMessage[]>(initialMessages);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, startTransition] = useTransition();
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const memberNamesById = Object.fromEntries(members.map((m) => [m.user_id, m.full_name]));

  // Auto-scroll to newest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  // Listen for new messages in real time via Supabase Realtime
  useEffect(() => {
    const supabase = getSupabase();
    const channel = supabase
      .channel(`ride-chat-${rideId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "ride_messages",
          filter: `ride_id=eq.${rideId}`,
        },
        (payload) => {
          const raw = payload.new as {
            id: number;
            ride_id: string;
            user_id: string;
            body: string;
            created_at: string;
          };
          const senderName = memberNamesById[raw.user_id];
          if (senderName) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === raw.id)) return prev;
              const next = [...prev, { ...raw, sender_name: senderName }];
              onMessageCountChange?.(next.length);
              return next;
            });
          } else {
            getRideMessagesAction(rideId).then((res) => {
              if (res.ok && res.data) {
                setMessages(res.data);
                onMessageCountChange?.(res.data.length);
              }
            });
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rideId]);

  function sendText(text: string) {
    const clean = text.trim();
    if (!clean || disabled) return;
    setError(null);
    startTransition(async () => {
      const res = await sendRideMessageAction(rideId, clean);
      if (!res.ok || !res.data) {
        setError(res.error ?? "Could not send message.");
        return;
      }
      const inserted = res.data;
      setDraft("");
      setMessages((prev) => {
        if (prev.some((m) => m.id === inserted.id)) return prev;
        const next = [...prev, inserted];
        onMessageCountChange?.(next.length);
        return next;
      });
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    sendText(draft);
  }

  return (
    <div className="flex flex-col space-y-3">
      <div className="rounded-2xl bg-[var(--surface-muted)] px-3.5 py-2.5 text-[11px] text-[var(--ink-muted)]">
        Private to the <strong className="text-[var(--ink)]">{members.length}</strong> student{members.length === 1 ? "" : "s"} in this ride — coordinate luggage space, cab size, and pickup point here.
      </div>

      {/* Near-solid readable message list */}
      <div className="max-h-[42dvh] min-h-[180px] space-y-2.5 overflow-y-auto rounded-[24px] border border-[var(--border)] bg-[var(--surface-solid)] p-3.5">
        {messages.length === 0 ? (
          <div className="flex h-36 flex-col items-center justify-center text-center">
            <p className="text-sm font-semibold text-[var(--ink)]">No messages yet</p>
            <p className="mt-1 max-w-xs text-xs text-[var(--ink-muted)]">
              Ask your co-riders how many suitcases they&apos;re bringing so you book the right cab size!
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const mine = msg.user_id === currentUserId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
              >
                <span className="mb-0.5 px-1 text-[10px] font-semibold text-[var(--ink-muted)]">
                  {mine ? "You" : msg.sender_name} · {formatTime(msg.created_at)}
                </span>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words ${
                    mine
                      ? "rounded-br-md bg-[var(--accent)] text-[var(--accent-ink)]"
                      : "rounded-bl-md border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink)]"
                  }`}
                >
                  {msg.body}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick luggage / pickup starter pills */}
      {!disabled && (
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={sending}
              onClick={() => setDraft(q)}
              className="btn-fluid border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1 text-[11px] font-medium text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-2xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--danger)]">
          {error}
        </div>
      )}

      {/* Composer with AI-style gradient glow ring on focus & while sending */}
      {disabled ? (
        <p className="text-center text-xs text-[var(--ink-muted)]">Chat is closed for this ride.</p>
      ) : (
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <div className="input-glow flex-1" data-processing={sending ? "true" : "false"}>
            <input
              type="text"
              maxLength={500}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Ask about luggage, gate, or cab size…"
              aria-label="Message co-riders"
              className="h-11 px-4 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="btn-fluid btn-primary h-11 shrink-0 px-5 text-sm font-semibold disabled:opacity-50"
          >
            {sending ? "…" : "Send"}
          </button>
        </form>
      )}
    </div>
  );
}
