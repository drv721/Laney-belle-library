// Cover art from Open Library.
//
// Their rules, from openlibrary.org/developers/api and /dev/docs/api/covers:
// - Ask for many books in one request, never hundreds of single-book requests.
// - Unidentified requests get 1 a second; a User-Agent with a contact gets 3.
// - Cover images looked up by ISBN are limited to 100 per 5 minutes per IP,
//   but images by cover ID are not, so we store the by-ID address.
// - Images must load from covers.openlibrary.org, and a link back is appreciated
//   (it's in the app's footer).
//
// The app paces its calls (one batch a second), so this file only does one batch.

import { googleCover } from "../public/coverfill.js";

export { googleCover, googlePage } from "../public/coverfill.js";

export const MAX_ISBNS_PER_CALL = 25;
const COVER_URL = /^https:\/\/covers\.openlibrary\.org\/b\/id\/(\d+)-[SML]\.jpg$/;

export function isCoverUrl(v) {
  if (typeof v !== "string") return false;
  if (/^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-M\.jpg$/.test(v)) return true;
  // A Google Books cover she picked in Choose covers (src/choices.js).
  if (googleCover(v) === v) return true;
  // A cover photo she added, kept by the app (src/pictures.js).
  return /^\/api\/pictures\/cover\/[A-Za-z0-9-]{1,40}\.jpg\?v=\d{1,16}$/.test(v);
}

function userAgent(env) {
  // Set OL_CONTACT (an email) as a var if you want Open Library's higher limit.
  return env.OL_CONTACT ? `MelanieLibrary/1.0 (${env.OL_CONTACT})` : "MelanieLibrary/1.0";
}

// isbns: up to 25 ISBN-13s. Returns { isbn13: medium cover URL } for the ones found.
export async function lookupCovers(env, isbns) {
  const clean = [...new Set(isbns.filter((i) => /^\d{13}$/.test(i)))].slice(0, MAX_ISBNS_PER_CALL);
  if (!clean.length) return {};
  const url =
    "https://openlibrary.org/api/books?format=json&jscmd=data&bibkeys=" +
    clean.map((i) => `ISBN:${i}`).join(",");
  const res = await fetch(url, { headers: { "User-Agent": userAgent(env), Accept: "application/json" } });
  if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
  const data = await res.json();
  const out = {};
  for (const isbn of clean) {
    const cover = data[`ISBN:${isbn}`]?.cover;
    const any = cover?.medium || cover?.large || cover?.small;
    const m = typeof any === "string" && any.match(COVER_URL);
    if (m) out[isbn] = `https://covers.openlibrary.org/b/id/${m[1]}-M.jpg`;
  }
  return out;
}

// One book's details by ISBN-13, for scan-to-add. Returns null when Open
// Library doesn't have it. Field names are from openlibrary.org/dev/docs/api/books
// (jscmd=data): title, subtitle, authors[].name, publishers[].name,
// publish_date, number_of_pages, cover.{small,medium,large}.
export async function lookupBook(env, isbn13) {
  if (!/^\d{13}$/.test(isbn13)) return null;
  const url = `https://openlibrary.org/api/books?format=json&jscmd=data&bibkeys=ISBN:${isbn13}`;
  const res = await fetch(url, { headers: { "User-Agent": userAgent(env), Accept: "application/json" } });
  if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
  const d = (await res.json())[`ISBN:${isbn13}`];
  if (!d || typeof d.title !== "string") return null;
  const str = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const names = (list) =>
    Array.isArray(list) ? list.map((a) => str(a?.name, 200)).filter(Boolean).slice(0, 20) : [];
  const any = d.cover?.medium || d.cover?.large || d.cover?.small;
  const m = typeof any === "string" && any.match(COVER_URL);
  return {
    title: str(d.title, 500),
    subtitle: str(d.subtitle, 500),
    authors: names(d.authors),
    publisher: names(d.publishers)[0] ?? null,
    publish_date: str(d.publish_date, 40),
    pages: Number.isInteger(d.number_of_pages) && d.number_of_pages > 0 ? d.number_of_pages : null,
    cover_url: m ? `https://covers.openlibrary.org/b/id/${m[1]}-M.jpg` : null,
  };
}

// Title search, for books with no barcode. openlibrary.org/dev/docs/api/search:
// search.json with title= and author=, and fields= to keep the answer small.
// It returns works, not editions, so we take only what's true of every edition
// (title, authors, first year) and the work's cover, which may show another
// edition. key, title, author_name, first_publish_year, cover_i and
// edition_count are in the docs' sample; subtitle is in their schema, which the
// docs say may change, so it's optional.
export const SEARCH_LIMIT = 8;
// An author alone brings back more, since she's choosing among their books.
export const AUTHOR_LIMIT = 20;

// Title, author or both. Open Library's docs show an author on its own
// (search.json?author=tolkien), so either one is enough.
export async function searchBooks(env, title, author) {
  const limit = title ? SEARCH_LIMIT : AUTHOR_LIMIT;
  const q = new URLSearchParams({ fields: "key,title,subtitle,author_name,first_publish_year,cover_i,edition_count", limit: String(limit) });
  if (title) q.set("title", title);
  if (author) q.set("author", author);
  const res = await fetch(`https://openlibrary.org/search.json?${q}`, {
    headers: { "User-Agent": userAgent(env), Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
  const data = await res.json();
  const str = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const docs = Array.isArray(data?.docs) ? data.docs : [];
  return docs
    .map((d) => ({
      title: str(d.title, 500),
      subtitle: str(d.subtitle, 500),
      authors: Array.isArray(d.author_name) ? d.author_name.map((a) => str(a, 200)).filter(Boolean).slice(0, 20) : [],
      first_year: Number.isInteger(d.first_publish_year) ? d.first_publish_year : null,
      editions: Number.isInteger(d.edition_count) ? d.edition_count : null,
      cover_url: Number.isInteger(d.cover_i) && d.cover_i > 0 ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
      work_key: workKey(d.key),
    }))
    .filter((b) => b.title)
    .slice(0, limit);
}

// ---------- filling in a new book ----------
//
// Every add goes through completeBook, so a book saves with whatever Open
// Library knows that she didn't type. It only fills blanks, never changes
// what she typed, and a lookup that fails just leaves the blank.
//
// - Edition details (authors, subtitle, publisher, date, pages, cover) come
//   from jscmd=data by ISBN, as lookupBook reads them.
// - A description isn't in jscmd=data. The docs' jscmd=details example has the
//   edition's "description" and its "works" key, so that's asked next. If the
//   edition has none, the work's record (/works/OL...W.json, from the Books API
//   page) is tried, since most descriptions are kept on the work.
// - The docs give no JSON example of a work's description, so both a plain
//   string and an object with a "value" string are read, and anything else
//   counts as none.
// - A book picked from title search has no ISBN, so only the work's
//   description can be filled: its publisher and pages depend on the edition.
//
// Calls within one add are a second apart (src/covers.js header).

const WORK_KEY = /^(?:\/works\/)?(OL\d{1,12}W)$/;
// Search answers "OL27448W" in one docs example and "/works/OL166894W" in another.
export function workKey(v) {
  const m = typeof v === "string" && v.match(WORK_KEY);
  return m ? m[1] : null;
}

export const DESCRIPTION_MAX = 20000;
function textOf(v) {
  const t = typeof v === "string" ? v : v && typeof v === "object" && typeof v.value === "string" ? v.value : null;
  return t && t.trim() ? t.trim().slice(0, DESCRIPTION_MAX) : null;
}

const blank = (v) => v === undefined || v === null || v === "" || v === "[]";
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// The fields jscmd=data can fill, as they're stored on a book.
const EDITION_FIELDS = ["authors", "subtitle", "publisher", "publish_date", "pages", "cover_url"];
// Only these send it back to Open Library: a subtitle is often just absent.
const WORTH_A_CALL = ["authors", "publisher", "publish_date", "pages", "cover_url"];

async function getJson(env, url) {
  const res = await fetch(url, { headers: { "User-Agent": userAgent(env), Accept: "application/json" } });
  if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
  return res.json();
}

// book: the row about to be saved, authors as a JSON string. Fills blanks in
// place and returns the names of the fields it filled.
export async function completeBook(env, book, { work = null, sleep = pause, gap = 1000 } = {}) {
  const filled = [];
  const isbn = typeof book.isbn13 === "string" && /^\d{13}$/.test(book.isbn13) ? book.isbn13 : null;
  let calls = 0;
  const ask = async (url) => {
    if (calls++) await sleep(gap);
    return getJson(env, url);
  };
  const put = (k, v) => {
    if (blank(book[k]) && !blank(v)) {
      book[k] = v;
      filled.push(k);
    }
  };

  if (isbn && WORTH_A_CALL.some((k) => blank(book[k]))) {
    try {
      calls++;
      const d = await lookupBook(env, isbn);
      if (d) {
        for (const k of EDITION_FIELDS) {
          if (k === "authors") put(k, d.authors.length ? JSON.stringify(d.authors) : null);
          else put(k, d[k]);
        }
      }
    } catch (err) {
      console.error("details lookup", err);
    }
  }

  let workId = workKey(work);
  if (blank(book.description) && (isbn || workId)) {
    try {
      let text = null;
      if (isbn) {
        const d = (await ask(`https://openlibrary.org/api/books?format=json&jscmd=details&bibkeys=ISBN:${isbn}`))[`ISBN:${isbn}`]?.details;
        text = textOf(d?.description);
        workId ||= workKey(Array.isArray(d?.works) ? d.works[0]?.key : null);
      }
      if (!text && workId) text = textOf((await ask(`https://openlibrary.org/works/${workId}.json`))?.description);
      put("description", text);
    } catch (err) {
      console.error("description lookup", err);
    }
  }
  return filled;
}
