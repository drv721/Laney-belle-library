// Cover helpers shared by the app and the worker: which books still need a
// cover, how titles and author names compare, and which Google Books cover
// addresses the app accepts. Covers (public/choosecovers.js) uses them, and
// so does the worker (src/covers.js, src/choices.js).

const GOOGLE_COVER = /^https:\/\/books\.google\.com\/books(?:\/content)?\?[A-Za-z0-9_=&.%-]{1,400}$/;
const GOOGLE_ID = /^[A-Za-z0-9_-]{4,40}$/;

// A Google Books cover address as the API gives it, made https. Anything
// else from Google is refused. The worker uses this too (src/covers.js).
export function googleCover(v) {
  if (typeof v !== "string") return null;
  const u = v.replace(/^http:\/\//, "https://");
  if (!GOOGLE_COVER.test(u)) return null;
  const id = new URL(u).searchParams.get("id");
  return id && GOOGLE_ID.test(id) ? u : null;
}

// The book's page on Google Books, for the link the branding rules ask for.
export function googlePage(coverUrl) {
  const u = googleCover(coverUrl);
  return u ? `https://books.google.com/books?id=${new URL(u).searchParams.get("id")}` : null;
}

// One entry per book (two copies share one cover), for books with no cover.
export function needCovers(items) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    if (it.cover_url || seen.has(it.book_id)) continue;
    seen.add(it.book_id);
    out.push({ book_id: it.book_id, item_id: it.id, title: it.title || "", authors: it.authors || [], isbn13: it.isbn13 || "" });
  }
  return out;
}

// "The Hobbit: or There and Back Again" and "Hobbit" read the same.
export function normTitle(t) {
  return String(t || "")
    .split(/[:(]/)[0]
    .normalize("NFD").replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(the|a|an) /, "");
}

// Last word of a name, so "J.R.R. Tolkien" and "Tolkien, J. R. R." both give "tolkien".
export function surname(name) {
  const n = String(name || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const main = n.includes(",") ? n.split(",")[0] : n;
  const words = main.replace(/[^\p{L}\p{N} ]+/gu, " ").trim().split(/\s+/);
  return words[words.length - 1] || "";
}
