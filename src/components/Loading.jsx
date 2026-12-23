export default function Loading({ rows = 3, label = 'Loading' }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-24 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60 motion-reduce:animate-none" />
      ))}
    </div>
  );
}
