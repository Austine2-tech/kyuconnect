import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

const TRIGGER_DISTANCE = 70;
const MAX_PULL = 110;

function insideScrollableArea(element) {
  let node = element;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.nodeType === 1) {
      const style = window.getComputedStyle(node);
      const scrollable = /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight;
      if (scrollable) return true;
      if (node.tagName === 'TEXTAREA' || node.tagName === 'INPUT') return true;
    }
    node = node.parentElement;
  }
  return false;
}

// Pull down from the very top of the page and release to refresh (works in the browser and the app).
export default function PullToRefresh({ onRefresh, disabled = false }) {
  const [distance, setDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startY = useRef(null);
  const pulled = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    if (disabled) return undefined;

    function onStart(event) {
      if (busy.current || window.scrollY > 0 || event.touches.length !== 1) {
        startY.current = null;
        return;
      }
      if (insideScrollableArea(event.target)) {
        startY.current = null;
        return;
      }
      startY.current = event.touches[0].clientY;
      pulled.current = 0;
    }

    function onMove(event) {
      if (startY.current === null) return;
      if (window.scrollY > 0) {
        startY.current = null;
        setDistance(0);
        return;
      }
      const delta = event.touches[0].clientY - startY.current;
      if (delta <= 0) {
        pulled.current = 0;
        setDistance(0);
        return;
      }
      pulled.current = Math.min(MAX_PULL, delta * 0.5);
      setDistance(pulled.current);
    }

    async function onEnd() {
      if (startY.current === null) return;
      startY.current = null;
      const shouldRefresh = pulled.current >= TRIGGER_DISTANCE * 0.75;
      pulled.current = 0;
      if (!shouldRefresh) {
        setDistance(0);
        return;
      }
      busy.current = true;
      setRefreshing(true);
      setDistance(TRIGGER_DISTANCE * 0.6);
      try {
        await onRefresh?.();
        await new Promise((resolve) => window.setTimeout(resolve, 700));
      } finally {
        busy.current = false;
        setRefreshing(false);
        setDistance(0);
      }
    }

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onEnd);
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    };
  }, [onRefresh, disabled]);

  if (distance <= 0 && !refreshing) return null;
  const ready = distance >= TRIGGER_DISTANCE * 0.75;
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-0 z-[90] flex justify-center"
      style={{ transform: `translateY(${Math.max(0, distance - 28)}px)`, transition: distance === 0 ? 'transform 0.2s' : 'none' }}
    >
      <span className="mt-2 flex items-center gap-2 rounded-full border border-slate-700 bg-[#0b0f22]/95 px-3 py-1.5 text-[11px] text-slate-200 shadow-lg">
        <RefreshCw
          className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
          style={refreshing ? undefined : { transform: `rotate(${distance * 4}deg)` }}
        />
        {refreshing ? 'Refreshing...' : ready ? 'Release to refresh' : 'Pull down to refresh'}
      </span>
    </div>
  );
}
