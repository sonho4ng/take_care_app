// Guest statistics for the host: what guests see and tap. Only totals reach the server (see 20261212000000_stats.sql).
// Each item counts at most once per phone per day. Events are sent in small batches and kept on the phone when offline.
//
// Markup (no code needed in the pages):
//   data-sv="kind|id|view"   counted when at least half of it has been on screen for 1 second
//   data-sc="kind|id|event"  counted when tapped
//   <details data-so="kind|id|open">  counted when opened
import { searchNorm } from '../../../shared/i18n';

export type StatEvent = { k: string; i: string; e: string };
export type Tracker = ReturnType<typeof startTracker>;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function store(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // storage full: statistics are not important enough to matter
  }
}

export function startTracker(code: string, root: HTMLElement, send: (events: StatEvent[]) => Promise<void>) {
  const SEEN = `take-care-seen:${code}`;
  const QUEUE = `take-care-statq:${code}`;
  let seen = load<{ day: string; keys: string[] }>(SEEN, { day: '', keys: [] });
  let timer = 0;
  let sending = false;

  function track(k: string, i: string, e: string) {
    const day = today();
    if (seen.day !== day) seen = { day, keys: [] };
    const key = `${k}|${i}|${e}`;
    if (seen.keys.includes(key)) return;
    seen.keys.push(key);
    store(SEEN, seen);
    const q = load<StatEvent[]>(QUEUE, []);
    if (q.length >= 500) return; // offline for a very long time: stop collecting
    q.push({ k, i, e });
    store(QUEUE, q);
    clearTimeout(timer);
    timer = window.setTimeout(() => void flush(), q.length >= 40 ? 0 : 20_000);
  }

  async function flush() {
    clearTimeout(timer);
    if (sending || navigator.onLine === false) return;
    const q = load<StatEvent[]>(QUEUE, []);
    if (!q.length) return;
    const batch = q.slice(0, 50);
    sending = true;
    try {
      await send(batch);
      store(QUEUE, load<StatEvent[]>(QUEUE, []).slice(batch.length));
      if (q.length > batch.length) timer = window.setTimeout(() => void flush(), 1000);
    } catch {
      // try again later (next event, back online, or next visit)
    } finally {
      sending = false;
    }
  }

  const parse = (s: string | undefined) => {
    const [k, i, e] = (s ?? '').split('|');
    return k && e ? { k, i: i ?? '', e } : null;
  };

  // taps
  const onClick = (ev: Event) => {
    const el = (ev.target as HTMLElement).closest?.<HTMLElement>('[data-sc]');
    const x = el && parse(el.dataset.sc);
    if (x) track(x.k, x.i, x.e);
  };
  // <details> opened
  const onToggle = (ev: Event) => {
    const el = ev.target as HTMLDetailsElement;
    const x = el.open && el.dataset?.so ? parse(el.dataset.so) : null;
    if (x) track(x.k, x.i, x.e);
  };
  root.addEventListener('click', onClick, true);
  root.addEventListener('toggle', onToggle, true);

  // views: on screen (at least half) for 1 second
  const timers = new Map<Element, number>();
  const io =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            for (const en of entries) {
              const el = en.target as HTMLElement;
              if (en.isIntersecting) {
                if (timers.has(el)) continue;
                timers.set(
                  el,
                  window.setTimeout(() => {
                    timers.delete(el);
                    io?.unobserve(el);
                    const x = parse(el.dataset.sv);
                    if (x && el.isConnected) track(x.k, x.i, x.e);
                  }, 1000),
                );
              } else {
                clearTimeout(timers.get(el));
                timers.delete(el);
              }
            }
          },
          { threshold: 0.5 },
        )
      : null;
  const watched = new WeakSet<Element>();
  const scan = () =>
    root.querySelectorAll('[data-sv]').forEach((el) => {
      if (watched.has(el)) return;
      watched.add(el);
      io?.observe(el);
    });
  let scanQueued = false;
  const mo = new MutationObserver(() => {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      scanQueued = false;
      scan();
    });
  });
  mo.observe(root, { childList: true, subtree: true });
  scan();

  // searches without a result: the words the guest stopped at
  let missTimer = 0;
  function searchMiss(term: string) {
    clearTimeout(missTimer);
    const s = searchNorm(term).replace(/\s+/g, ' ').trim().slice(0, 40);
    if (s.length < 2) return;
    missTimer = window.setTimeout(() => track('search', s, 'miss'), 2000);
  }
  const cancelMiss = () => clearTimeout(missTimer);

  const onHide = () => document.visibilityState === 'hidden' && void flush();
  const onOnline = () => void flush();
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('online', onOnline);
  window.setTimeout(() => void flush(), 3000); // what was left from last time

  return {
    track,
    searchMiss,
    /** the guest typed on and found something after all */
    cancelMiss,
    flush,
    stop() {
      root.removeEventListener('click', onClick, true);
      root.removeEventListener('toggle', onToggle, true);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('online', onOnline);
      mo.disconnect();
      io?.disconnect();
      timers.forEach((t) => clearTimeout(t));
    },
  };
}
