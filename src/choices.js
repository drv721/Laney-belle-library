// Choose covers: a few cover choices for one book, from Open Library and
// Google Books, for her to pick from. Nothing is saved here; her pick saves
// through PATCH /api/books/{id}.
//
// Google Books, from developers.google.com/books (terms, branding, using):
// - Public searches need an API key: set GOOGLE_BOOKS_KEY as a secret.
//   Without it, choices come from Open Library alone.
// - q=isbn:... finds an edition by ISBN; intitle: and inauthor: narrow a search.
// - Each volume has volumeInfo.imageLinks.thumbnail and an id.
// - Branding: "powered by Google" beside results, and a link from each book
//   to its Google Books page. The app shows both (public/choosecovers.js,
//   public/book.js), and never charges anyone.
//
// Because she approves every pick, the title search here is looser than Find
// missing covers: any result with a cover is offered, best first.

import { lookupCovers, searchBooks, googleCover, googlePage } from "./covers.js";
import { normTitle, surname } from "../public/coverfill.js";

export const MAX_CHOICES = 6;

// "The Hobbit: or There and Back Again (Deluxe)" -> "The Hobbit", for searching.
export function shortTitle(t) {
  return String(t || "").split(/[:(]/)[0].trim().slice(0, 200);
}

export async function searchGoogle(env, q) {
  const params = new URLSearchParams({ q, maxResults: "5", printType: "books", key: env.GOOGLE_BOOKS_KEY });
  const res = await fetch(`https://www.googleapis.com/books/v1/volumes?${params}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Google Books answered ${res.status}`);
  const data = await res.json();
  const str = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : null);
  return (Array.isArray(data?.items) ? data.items : [])
    .map((it) => {
      const v = it?.volumeInfo || {};
      const cover = googleCover(v.imageLinks?.thumbnail);
      return cover && {
        cover_url: cover,
        source: "Google Books",
        title: str(v.title),
        authors: Array.isArray(v.authors) ? v.authors.map(str).filter(Boolean).slice(0, 5) : [],
        year: str(v.publishedDate)?.slice(0, 4) ?? null,
        link: googlePage(cover),
      };
    })
    .filter(Boolean);
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// book: { title, authors: [], isbn13 }. Returns { choices, google, failed }.
export async function coverChoices(env, book, { sleep = pause } = {}) {
  const isbn = /^\d{13}$/.test(book.isbn13 || "") ? book.isbn13 : null;
  const title = shortTitle(book.title);
  const last = surname(book.authors?.[0] || "");
  const byIsbn = [];
  const byTitle = [];
  const failed = [];

  // Open Library: her edition by ISBN, then the title (and author's last name,
  // which reads the same however the initials are written).
  const olFailed = (err) => {
    console.error("choices openlibrary", err);
    if (!failed.includes("Open Library")) failed.push("Open Library");
  };
  if (isbn) {
    try {
      const c = (await lookupCovers(env, [isbn]))[isbn];
      if (c) byIsbn.push({ cover_url: c, source: "Open Library", title: book.title, authors: book.authors, year: null, link: null, edition: true });
    } catch (err) {
      olFailed(err);
    }
    await sleep(1000); // Open Library asks for one call a second
  }
  if (title.length >= 2) {
    try {
      const found = await searchBooks(env, title, last);
      for (const r of found) if (r.cover_url) byTitle.push({ cover_url: r.cover_url, source: "Open Library", title: r.title, authors: r.authors, year: r.first_year ? String(r.first_year) : null, link: null });
    } catch (err) {
      olFailed(err);
    }
  }

  const google = Boolean(env.GOOGLE_BOOKS_KEY);
  if (google) {
    const gFailed = (err) => {
      console.error("choices google", err);
      if (!failed.includes("Google Books")) failed.push("Google Books");
    };
    if (isbn) {
      try {
        byIsbn.push(...(await searchGoogle(env, `isbn:${isbn}`)).map((c) => ({ ...c, edition: true })));
      } catch (err) {
        gFailed(err);
      }
    }
    if (title.length >= 2) {
      try {
        byTitle.push(...(await searchGoogle(env, `intitle:${title}${last ? ` inauthor:${last}` : ""}`)));
      } catch (err) {
        gFailed(err);
      }
    }
  }

  // Her edition first, then the closest titles, from both sources in turn.
  const want = normTitle(book.title);
  const close = (c) => normTitle(c.title) === want;
  const ranked = [...byIsbn, ...byTitle.filter(close), ...byTitle.filter((c) => !close(c))];
  const seen = new Set();
  const choices = [];
  for (const c of ranked) {
    if (seen.has(c.cover_url)) continue;
    seen.add(c.cover_url);
    choices.push(c);
    if (choices.length === MAX_CHOICES) break;
  }
  return { choices, google, failed };
}
