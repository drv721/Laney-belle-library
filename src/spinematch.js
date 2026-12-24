// Matching what a shelf photo shows against the books in the library.
//
// A spine read off a photo gives a title and maybe an author, as printed. A
// book in the library has a title and a list of authors. Both are cut down to
// plain words (no accents, punctuation, upper case or a leading "The") and
// compared word by word. Each library book is used once per shelf, so two
// spines never claim the same copy.

const LEAD = new Set(["the", "a", "an"]);

export function words(s) {
  const plain = String(s ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  const w = plain ? plain.split(" ") : [];
  if (w.length > 1 && LEAD.has(w[0])) w.shift();
  return w;
}

// The main title only: "Dune: The Graphic Novel" and "Dune" share "dune".
const mainTitle = (t) => String(t ?? "").split(/[:(]/)[0];

const surname = (name) => {
  const w = words(name).filter((x) => !["jr", "sr", "ii", "iii", "phd", "md"].includes(x));
  return w[w.length - 1] || "";
};

function overlap(a, b) {
  if (!a.length || !b.length) return 0;
  const B = new Set(b);
  const shared = a.filter((x) => B.has(x)).length;
  return shared / Math.max(a.length, b.length);
}

// How alike one spine and one book are, 0 to 1.
export function score(spine, book) {
  const st = words(mainTitle(spine.title));
  if (!st.length) return 0;
  const full = words(book.title);
  const main = words(mainTitle(book.title));
  let s;
  if (st.join(" ") === main.join(" ") || st.join(" ") === full.join(" ")) s = 0.9;
  else {
    const o = Math.max(overlap(st, main), overlap(st, full));
    // Every spine word in the title (a shortened spine) still counts well.
    const inside = st.every((x) => full.includes(x)) ? 0.75 : 0;
    s = Math.max(o * 0.85, inside);
  }
  const want = surname(spine.author);
  if (want) {
    const authors = Array.isArray(book.authors) ? book.authors : [];
    if (authors.some((a) => surname(a) === want)) s += 0.1;
    else if (authors.length) s -= 0.15;
  }
  return Math.max(0, Math.min(1, s));
}

export const SURE = 0.75;   // matched without asking
export const MAYBE = 0.45;  // offered as a choice

// spines: [{ title, author }] left to right. books: library books with
// { id, title, authors, location_id }. placeId: this bookcase, whose books are
// preferred on a tie. Answers one slot per spine:
// { pos, title, author, item_id | null, sure, choices: [ids] }.
export function matchShelf(spines, books, placeId = null) {
  const used = new Set();
  return spines.map((sp, i) => {
    const slot = { pos: i + 1, title: String(sp.title || "").trim(), author: String(sp.author || "").trim(), item_id: null, sure: false, choices: [] };
    if (!slot.title) return slot; // a spine that couldn't be read stays a placeholder
    const ranked = books
      .filter((b) => !used.has(b.id))
      .map((b) => ({ b, s: score(sp, b) + (placeId && b.location_id === placeId ? 0.02 : 0) }))
      .filter((r) => r.s >= MAYBE)
      .sort((x, y) => y.s - x.s);
    slot.choices = ranked.slice(0, 3).map((r) => r.b.id);
    if (ranked[0] && ranked[0].s >= SURE) {
      slot.item_id = ranked[0].b.id;
      slot.sure = true;
      used.add(slot.item_id);
    }
    return slot;
  });
}

// Her label for a spot, like "BILLY 2 · Row 3 · Book 4".
export function spotLabel(placeName, word, rowNo, pos, rowName) {
  const row = rowName ? `${rowName}` : `${word || "Row"} ${rowNo}`;
  return `${placeName} · ${row} · Book ${pos}`;
}
