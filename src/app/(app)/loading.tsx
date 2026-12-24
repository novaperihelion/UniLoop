export default function FeedLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading rides">
      <div className="flex items-end justify-between gap-3">
        <div className="space-y-2">
          <div className="h-8 w-44 animate-pulse rounded-xl bg-[var(--surface-muted)]" />
          <div className="h-4 w-64 animate-pulse rounded-lg bg-[var(--surface-muted)]" />
        </div>
        <div className="h-11 w-28 animate-pulse rounded-full bg-[var(--surface-muted)]" />
      </div>

      <div className="h-28 animate-pulse rounded-[24px] border border-[var(--border)] bg-[var(--surface)]" />

      <div className="columns-2 gap-3 sm:gap-4 md:columns-3 lg:columns-4">
        {[170, 210, 155, 195, 180, 165, 200, 160].map((h, i) => (
          <div
            key={i}
            style={{ height: h }}
            className="mb-3 break-inside-avoid animate-pulse rounded-[22px] border border-[var(--border)] bg-[var(--surface)] sm:mb-4 sm:rounded-[24px]"
          />
        ))}
      </div>
    </div>
  );
}
