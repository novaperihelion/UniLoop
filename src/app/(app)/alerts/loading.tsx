export default function AlertsLoading() {
  return (
    <div className="mx-auto max-w-2xl space-y-4" aria-busy="true" aria-label="Loading alerts">
      <div className="h-8 w-32 animate-pulse rounded-xl bg-[var(--surface-muted)]" />
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="h-24 animate-pulse rounded-[22px] border border-[var(--border)] bg-[var(--surface)]"
        />
      ))}
    </div>
  );
}
