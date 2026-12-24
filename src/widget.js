// GET /api/widget: the few numbers the iPad Home Screen widget shows, and
// the full-screen stats page (/glance) too, which also uses the Oz titles,
// the newest additions and a few covers from her shelves.
// Books in the library, the TBR count, how many of L. Frank Baum's 14 Oz
// books are in the library, and the newest book she added. How many she's
// reading and finished this year (on Chicago's calendar), with up to three
// titles she's reading, show once she marks books.
// TBR books aren't in the library counts. Removed books never count.

import { TBR } from "./tbr.js";

const LIVE = "s.deleted_at IS NULL";
export const READING_SHOWN = 3;
export const COVERS_SHOWN = 8;

// A number that changes once a day on Chicago's calendar, so the covers from
// her shelves change daily but hold still all day.
export function daySeed(now = new Date()) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(now); // YYYY-MM-DD
  const days = Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86400000);
  return (days % 997) + 3;
}

// Baum's 14 Oz books, each with a pattern that also catches the spellings
// in her Libib records (like "Til Tok of Oz" and "The Tin Woodsman of Oz").
// Titles count, not editions: her records don't say which copies are early.
export const BAUM_OZ = [
  ["The Wonderful Wizard of Oz", /\bwizard of oz\b/],
  ["The Marvelous Land of Oz", /\bland of oz\b/],
  ["Ozma of Oz", /\bozma of oz\b/],
  ["Dorothy and the Wizard in Oz", /\bdorothy and the wizard\b/],
  ["The Road to Oz", /\broad to oz\b/],
  ["The Emerald City of Oz", /\bemerald city\b/],
  ["The Patchwork Girl of Oz", /\bpatchwork girl\b/],
  ["Tik-Tok of Oz", /\bti[kl]\W*to[ck]k?\b/],
  ["The Scarecrow of Oz", /\bscarecrow of oz\b/],
  ["Rinkitink in Oz", /\brinkitink\b/],
  ["The Lost Princess of Oz", /\blost princess\b/],
  ["The Tin Woodman of Oz", /\btin woods?man\b/],
  ["The Magic of Oz", /\bmagic of oz\b/],
  ["Glinda of Oz", /\bglinda of oz\b/],
];

// Which of the 14 these books cover. Only books with Baum as an author count,
// so another writer's Oz book never does.
export function ozTitles(books) {
  const have = new Set();
  for (const b of books) {
    let authors = [];
    try { authors = JSON.parse(b.authors || "[]"); } catch { authors = []; }
    if (!authors.some((a) => /\bbaum\b/i.test(String(a)))) continue;
    const t = String(b.title || "").toLowerCase();
    for (const [name, re] of BAUM_OZ) if (re.test(t)) have.add(name);
  }
  return BAUM_OZ.map(([name]) => name).filter((name) => have.has(name));
}

// The year on her clock, as "YYYY".
export function yearIn(timeZone, now = new Date()) {
  return new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(now);
}

export async function widgetStats(env, now = new Date()) {
  const year = yearIn("America/Chicago", now);
  const q = (sql) => env.DB.prepare(sql);
  const owned = `${LIVE} AND s.list_code <> '${TBR}'`;
  const seed = daySeed(now);
  const [library, tbr, reading, finished, titles, baum, newest, shelf] = await env.DB.batch([
    q(`SELECT COUNT(*) AS n FROM shelf_items s WHERE ${owned}`),
    q(`SELECT COUNT(*) AS n FROM shelf_items s WHERE ${LIVE} AND s.list_code = '${TBR}'`),
    q(`SELECT COUNT(*) AS n FROM shelf_items s WHERE ${owned} AND s.status_code = 'in_progress'`),
    q(`SELECT COUNT(*) AS n FROM shelf_items s WHERE ${owned} AND s.completed_date >= '${year}-01-01' AND s.completed_date < '${Number(year) + 1}-01-01'`),
    q(`SELECT b.title FROM shelf_items s JOIN books b ON b.id = s.book_id
        WHERE ${owned} AND s.status_code = 'in_progress'
        ORDER BY s.updated_at DESC LIMIT ${READING_SHOWN}`),
    q(`SELECT b.title, b.authors FROM shelf_items s JOIN books b ON b.id = s.book_id
        WHERE ${owned} AND lower(b.authors) LIKE '%baum%'`),
    // Books from a Libib import all arrive at once, so none of them is "newest".
    q(`SELECT b.title, b.cover_url FROM shelf_items s JOIN books b ON b.id = s.book_id
        WHERE ${owned} AND b.source <> 'libib'
        ORDER BY s.created_at DESC LIMIT ${COVERS_SHOWN}`),
    q(`SELECT b.title, b.cover_url FROM shelf_items s JOIN books b ON b.id = s.book_id
        WHERE ${owned} AND b.cover_url LIKE 'https://%'
        ORDER BY (s.rowid * ${seed}) % 1009 LIMIT ${COVERS_SHOWN}`),
  ]);
  const n = (r) => Number(r.results[0]?.n ?? 0);
  const oz = ozTitles(baum.results);
  const latest = newest.results[0];
  const book = (r) => ({ title: r.title, cover_url: /^https:\/\//.test(r.cover_url || "") ? r.cover_url : null });
  return {
    books: n(library),
    tbr: n(tbr),
    oz: { have: oz.length, of: BAUM_OZ.length, titles: oz, all: BAUM_OZ.map(([name]) => name) },
    newest: latest ? book(latest) : null,
    recent: newest.results.map(book),
    shelf_covers: shelf.results.map(book),
    reading: n(reading),
    finished_this_year: n(finished),
    year,
    reading_titles: titles.results.map((r) => r.title),
    at: now.toISOString(),
  };
}
