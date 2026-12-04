// Cached DOM lookups for the SVG layout. The layout is static once loaded, so
// each sub-node only needs to be looked up once instead of on every blink tick.
// Misses (null) are cached too: optional parts that don't exist stay absent.
// Keyed by the root node through a WeakMap, so reloading the layout drops the
// old cache together with the old DOM.
const cache = new WeakMap();

const cached = (root, key, lookup) => {
  if (!root) return null;
  let m = cache.get(root);
  if (!m) {
    m = new Map();
    cache.set(root, m);
  }
  if (!m.has(key)) m.set(key, lookup());
  return m.get(key);
};

// Child with the given inkscape:label.
export const q = (root, label) =>
  cached(root, `L:${label}`, () => root.querySelector(`[inkscape\\:label="${label}"]`));

// First match for a raw CSS selector.
export const qs = (root, selector) =>
  cached(root, `S:${selector}`, () => root.querySelector(selector));

// All matches for a raw CSS selector (as an array).
export const qa = (root, selector) =>
  cached(root, `A:${selector}`, () => Array.from(root.querySelectorAll(selector)));
