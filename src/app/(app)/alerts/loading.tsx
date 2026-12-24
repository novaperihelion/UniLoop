export default function AlertsLoading() {
  return (
    <div className="mx-auto max-w-2xl space-y-4" aria-busy="true" aria-label="Loading alerts">
      <div className="skeleton-glow h-8 w-32 rounded-full" />
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className="skeleton-glow h-24 rounded-[24px] border border-[var(--border)]"
        />
      ))}
    </div>
  );
}
