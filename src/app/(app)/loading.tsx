export default function FeedLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading rides">
      <div className="flex items-end justify-between gap-3">
        <div className="space-y-2">
          <div className="skeleton-glow h-8 w-44 rounded-full" />
          <div className="skeleton-glow h-4 w-64 rounded-full" />
        </div>
        <div className="skeleton-glow h-11 w-28 rounded-full" />
      </div>

      <div className="glass-panel rounded-[24px] p-4">
        <div className="skeleton-glow mb-3 h-11 rounded-full" />
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="skeleton-glow h-11 rounded-full" />
          <div className="skeleton-glow h-11 rounded-full" />
          <div className="skeleton-glow h-11 rounded-full" />
          <div className="skeleton-glow h-11 rounded-full" />
        </div>
      </div>

      <div className="columns-2 gap-3.5 md:columns-3 lg:columns-4">
        {[170, 210, 155, 195, 180, 165, 200, 160].map((h, i) => (
          <div
            key={i}
            style={{ height: h }}
            className="skeleton-glow mb-3.5 break-inside-avoid rounded-[24px] border border-[var(--border)]"
          />
        ))}
      </div>
    </div>
  );
}
