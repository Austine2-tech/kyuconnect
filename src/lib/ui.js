// Shared look for cards, inputs and buttons so modules feel like one app.
export const CARD = 'rounded-2xl border border-slate-800 bg-[#0c1024]';
export const INPUT = 'w-full rounded-xl border border-slate-700 bg-[#070a18] px-3 py-2.5 text-base text-white placeholder-slate-500 focus:border-fuchsia-500 focus:outline-none sm:text-sm';
export const BUTTON = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50';
export const PRIMARY = `${BUTTON} bg-fuchsia-600 text-white hover:bg-fuchsia-500`;
export const SUCCESS = `${BUTTON} bg-emerald-600 text-white hover:bg-emerald-500`;
export const SECONDARY = `${BUTTON} border border-slate-700 text-slate-200 hover:border-slate-500`;
export const DANGER = `${BUTTON} border border-rose-500/40 text-rose-200 hover:bg-rose-950/40`;

export function money(value) {
  return `KES ${Number(value || 0).toLocaleString('en-KE', { maximumFractionDigits: 2 })}`;
}

// The same rounding the database uses when it decides what is owed.
export function fee(price, rate) {
  return Math.max(1, Math.round(Number(price || 0) * rate));
}
