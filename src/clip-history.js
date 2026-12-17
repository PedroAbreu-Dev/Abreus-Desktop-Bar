// Clipboard history: newest first, pinned items stay on top and survive Clear.
// Only pins are persisted (via save); unpinned copies stay in memory.
function clipHistory({ max = 20, pins = [], save = () => {} } = {}) {
  let serial = 0;
  let items = pins.map(t => ({ id: "clip-" + ++serial, t, pin: true }));
  const sorted = () => [...items.filter(i => i.pin), ...items.filter(i => !i.pin)];
  const persist = () => save(items.filter(i => i.pin).map(i => i.t));
  return {
    add(t) {
      const had = items.find(i => i.t === t);
      items = [{ id: had?.id || "clip-" + ++serial, t, pin: !!had?.pin }, ...items.filter(i => i.t !== t)];
      const loose = items.filter(i => !i.pin);
      if (loose.length > max) items = items.filter(i => i.pin || loose.indexOf(i) < max);
    },
    // A stale or removed id never falls through to another row.
    text: id => items.find(i => i.id === id)?.t,
    togglePin(id) {
      const it = items.find(i => i.id === id);
      if (!it) return;
      it.pin = !it.pin;
      persist();
    },
    clear() { items = items.filter(i => i.pin); },
    wipe() { items = []; persist(); },
    // view(q) keeps the items whose full text contains q (case-insensitive); each text is cut to a 160-char preview
    view: (q = "") => {
      const norm = s => s.replace(/\s+/g, " ").toLowerCase();
      const needle = norm(String(q).trim());
      return sorted().filter(i => !needle || norm(i.t).includes(needle)).map(i => ({ id: i.id, text: i.t.replace(/\s+/g, " ").slice(0, 160), pin: i.pin }));
    },
    size: () => items.length,
  };
}

module.exports = { clipHistory };
