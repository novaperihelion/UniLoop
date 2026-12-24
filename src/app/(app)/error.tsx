"use client";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-md py-12 text-center">
      <div className="surface-card p-7">
        <h2 className="text-lg font-bold">Something went wrong</h2>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          {error.message || "We couldn't load this screen. Please try again."}
        </p>
        <button
          type="button"
          onClick={reset}
          className="btn-fluid btn-primary mt-5 h-11 px-6 text-sm font-semibold"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
