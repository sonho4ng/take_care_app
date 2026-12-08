// Which texts of a stay are translated, and how translations are put back.
// Used by the `translate` function (Deno) and the web pages (Vite), so it has no imports.
// A translation map is { "source text": "translated text" }.

// deno-lint-ignore-file no-explicit-any
type Any = any;

function walk(e: Any, fn: (e: Any, isRoot: boolean) => void, isRoot = true) {
  fn(e, isRoot);
  for (const c of e?.children ?? []) walk(c, fn, false);
}

/** Every host-written text of a stay that guests read (unique, non-empty). Addresses and place names are not translated. */
export function collectTexts(p: Any): string[] {
  const out = new Set<string>();
  const add = (s: unknown) => {
    if (typeof s === 'string' && s.trim() && /\p{L}/u.test(s.replace(/`[^`\n]+`/g, ''))) out.add(s);
  };
  add(p?.name);
  add(p?.welcome);
  add(p?.wayInVideo?.caption);
  // quick info: only the host's own words (Wi-Fi password, codes, numbers, times stay as they are)
  add(p?.info?.note);
  for (const r of p?.requests?.presets ?? []) if (r?.enabled !== false) add(r?.label);
  // nearby places: names and addresses stay as written (names of shops, streets)
  for (const n of p?.nearby ?? []) {
    add(n?.description);
    add(n?.distance);
    add(n?.hours);
    add(n?.offer);
    for (const g of n?.tags ?? []) add(g);
  }
  add(p?.arrival);
  add(p?.idDocs?.note);
  for (const x of p?.tips ?? []) {
    add(x?.title);
    add(x?.text);
  }
  for (const x of p?.perks ?? []) add(x?.text);
  for (const c of p?.checkoutItems ?? []) add(c);
  for (const c of p?.houseRules ?? []) add(c);
  if (p?.root)
    walk(p.root, (e, isRoot) => {
      if (!isRoot) add(e.name);
      add(e.description);
      for (const f of e.faqs ?? []) {
        add(f.question);
        add(f.answer);
      }
      for (const v of e.views ?? []) add(v.label);
    });
  return [...out];
}

/** A copy of the stay with every text replaced by its translation (when there is one). */
export function applyTranslations<P>(p: P, tr: Record<string, string> | null | undefined): P {
  if (!tr || !Object.keys(tr).length) return p;
  const x: Any = structuredClone(p);
  const t = (s: unknown) => (typeof s === 'string' && tr[s] ? tr[s] : s);
  x.name = t(x.name);
  x.welcome = t(x.welcome);
  if (x.wayInVideo) x.wayInVideo.caption = t(x.wayInVideo.caption);
  if (x.info) {
    x.info.note = t(x.info.note);
  }
  for (const r of x.requests?.presets ?? []) r.label = t(r.label);
  for (const n of x.nearby ?? []) {
    n.description = t(n.description);
    n.distance = t(n.distance);
    n.hours = t(n.hours);
    n.offer = t(n.offer);
    if (Array.isArray(n.tags)) n.tags = n.tags.map(t);
  }
  x.arrival = t(x.arrival);
  if (x.idDocs) x.idDocs.note = t(x.idDocs.note);
  for (const k of x.tips ?? []) {
    k.title = t(k.title);
    k.text = t(k.text);
  }
  for (const k of x.perks ?? []) k.text = t(k.text);
  if (Array.isArray(x.checkoutItems)) x.checkoutItems = x.checkoutItems.map(t);
  if (Array.isArray(x.houseRules)) x.houseRules = x.houseRules.map(t);
  if (x.root)
    walk(x.root, (e, isRoot) => {
      if (!isRoot) e.name = t(e.name);
      e.description = t(e.description);
      for (const f of e.faqs ?? []) {
        f.question = t(f.question);
        f.answer = t(f.answer);
      }
      for (const v of e.views ?? []) v.label = t(v.label);
    });
  return x as P;
}
