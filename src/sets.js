// Collections: series and sets she's collecting. Each is the complete list of
// its books in order; the app matches that list against her library to show
// which ones she has. A list is drafted by the shelf reader's model when she
// starts a Collection, and she checks it before it's saved.

import Anthropic from "@anthropic-ai/sdk";
import { score, words } from "./spinematch.js";
import { readerFor, READ_MODEL, OPENROUTER_MODEL, OPENROUTER_BASE } from "./setup.js";
import { TBR } from "./tbr.js";

export const MAX_TITLES = 150;
const LIVE = "s.deleted_at IS NULL";

// With an author, only that author's books count, so a looser match is safe
// (it catches "Til Tok of Oz" and "The Tin Woodsman of Oz"). Without one, the
// match has to be close.
export const WITH_AUTHOR = 0.6;
export const WITHOUT_AUTHOR = 0.75;

const surname = (name) => {
  const w = words(name).filter((x) => !["jr", "sr", "ii", "iii"].includes(x));
  return w[w.length - 1] || "";
};
const authorsOf = (b) => {
  if (Array.isArray(b.authors)) return b.authors;
  try { return JSON.parse(b.authors || "[]"); } catch { return []; }
};

// Is this book by the Collection's author? The surnames match, or the names
// share two words, so a record that drops a name ("Ruth Plumly" for Ruth
// Plumly Thompson) still counts but Henry James isn't Christina Henry.
export function byAuthor(bookAuthors, author) {
  const want = new Set(words(author).filter((w) => w.length > 1));
  const last = surname(author);
  return bookAuthors.some((a) => {
    if (last && surname(a) === last) return true;
    return words(a).filter((w) => w.length > 1 && want.has(w)).length >= 2;
  });
}

// The words that tell a title apart from the rest of its series: not small
// words, and not words most of the list shares ("Oz"). A copy has to have one
// of them, so "The Wizard of Oz" can't count as "Ozma of Oz".
const SMALL = new Set(["the", "a", "an", "of", "in", "and", "to", "on", "with", "for"]);
export function ownWords(titles) {
  const lists = titles.map((t) => [...new Set(words(t))].filter((w) => !SMALL.has(w)));
  const seen = new Map();
  for (const l of lists) for (const w of l) seen.set(w, (seen.get(w) ?? 0) + 1);
  const shared = (w) => titles.length >= 3 && seen.get(w) > titles.length / 2;
  return lists.map((l) => l.filter((w) => !shared(w)));
}

// Which of the list's titles she has. books: [{item_id, title, authors}].
// Each book counts once. Titles are paired as many as possible, trying each
// title's closest books first, so a boxed or retitled copy taken by one title
// is moved when another title has no other match ("Artemis Fowl" gives up
// "Artemis Fowl: The Arctic Incident" when "Artemis Fowl (new cover)" is free).
export function matchSet(titles, author, books) {
  const pool = author ? books.filter((b) => byAuthor(authorsOf(b), author)) : books;
  const floor = author ? WITH_AUTHOR : WITHOUT_AUTHOR;
  const own = ownWords(titles);
  const cands = titles.map((title, i) => pool
    .filter((b) => !own[i].length || words(b.title).some((w) => own[i].includes(w)))
    .map((b) => ({ b, s: score({ title, author: author || "" }, { ...b, authors: authorsOf(b) }) }))
    .filter((c) => c.s >= floor)
    .sort((x, y) => y.s - x.s));
  const owner = new Map(); // item_id -> title index
  const got = new Map();   // title index -> book
  const tryTitle = (i, seen) => {
    for (const { b } of cands[i]) {
      if (seen.has(b.item_id)) continue;
      seen.add(b.item_id);
      const j = owner.get(b.item_id);
      if (j === undefined || tryTitle(j, seen)) {
        owner.set(b.item_id, i);
        got.set(i, b);
        return true;
      }
    }
    return false;
  };
  // Titles with the strongest match go first, so they keep their best copy.
  const order = titles.map((_, i) => i).sort((x, y) => (cands[y][0]?.s ?? 0) - (cands[x][0]?.s ?? 0));
  for (const i of order) tryTitle(i, new Set());
  return titles.map((title, i) => ({ title, have: got.has(i), item_id: got.get(i)?.item_id ?? null }));
}

// Cleans what she saves. Returns { set } or { error }.
export function cleanSet(body) {
  const name = String(body?.name ?? "").replace(/\s+/g, " ").trim();
  if (!name) return { error: "Give the Collection a name." };
  if (name.length > 80) return { error: "Keep the name under 80 characters." };
  const author = String(body?.author ?? "").replace(/\s+/g, " ").trim();
  if (author.length > 120) return { error: "Keep the author under 120 characters." };
  if (!Array.isArray(body?.titles)) return { error: "The list of books is missing." };
  const titles = [];
  for (const t of body.titles) {
    const v = String(t ?? "").replace(/\s+/g, " ").trim();
    if (!v) continue;
    if (v.length > 200) return { error: "One of the titles is too long." };
    titles.push(v);
  }
  if (!titles.length) return { error: "Add at least one book to the list." };
  if (titles.length > MAX_TITLES) return { error: `A Collection can hold up to ${MAX_TITLES} books.` };
  return { set: { name, author: author || null, titles } };
}

async function ownedBooks(env) {
  const r = await env.DB.prepare(
    `SELECT s.id AS item_id, b.title, b.authors FROM shelf_items s JOIN books b ON b.id = s.book_id
     WHERE ${LIVE} AND s.list_code <> '${TBR}'`
  ).all();
  return r.results;
}

// Every Collection, with which books she has, in the order she made them.
export async function listSets(env) {
  const [sets, books] = await Promise.all([
    env.DB.prepare(`SELECT id, name, author, titles_json, checked FROM book_sets WHERE deleted_at IS NULL ORDER BY created_at, id`).all(),
    ownedBooks(env),
  ]);
  return sets.results.map((row) => {
    let titles = [];
    try { titles = JSON.parse(row.titles_json); } catch { titles = []; }
    const books_ = matchSet(titles, row.author, books);
    return { id: row.id, name: row.name, author: row.author, checked: row.checked !== 0, books: books_, have: books_.filter((b) => b.have).length, of: books_.length };
  });
}

export async function createSet(env, by, set) {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO book_sets (id, name, author, titles_json, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?)`
  ).bind(id, set.name, set.author, JSON.stringify(set.titles), by, by).run();
  return id;
}

export async function updateSet(env, by, id, set) {
  const r = await env.DB.prepare(
    `UPDATE book_sets SET name = ?, author = ?, titles_json = ?, checked = 1, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
     WHERE id = ? AND deleted_at IS NULL`
  ).bind(set.name, set.author, JSON.stringify(set.titles), by, id).run();
  return (r.meta?.changes ?? 0) > 0;
}

// She looked over a list the app built and says it's right.
export async function checkSet(env, by, id) {
  const r = await env.DB.prepare(
    `UPDATE book_sets SET checked = 1, updated_by = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND deleted_at IS NULL`
  ).bind(by, id).run();
  return (r.meta?.changes ?? 0) > 0;
}

export async function removeSet(env, by, id) {
  const r = await env.DB.prepare(
    `UPDATE book_sets SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by = ? WHERE id = ? AND deleted_at IS NULL`
  ).bind(by, id).run();
  return (r.meta?.changes ?? 0) > 0;
}

// Authors with three or more books in her library and no Collection yet:
// likely series she could start one for.
export function suggestFrom(books, sets, min = 3) {
  const taken = new Set(sets.map((s) => surname(s.author || "")).filter(Boolean));
  const by = new Map();
  for (const b of books) {
    const a = authorsOf(b)[0];
    if (!a || !String(a).trim()) continue;
    const key = surname(a);
    if (!key || taken.has(key)) continue;
    const e = by.get(key) ?? { author: String(a).trim(), titles: [] };
    e.titles.push(b.title);
    by.set(key, e);
  }
  return [...by.values()]
    .filter((e) => e.titles.length >= min)
    .sort((x, y) => y.titles.length - x.titles.length || x.author.localeCompare(y.author))
    .slice(0, 12)
    .map((e) => ({ author: e.author, count: e.titles.length, titles: e.titles.slice(0, 8) }));
}

// Books already on a Collection's shelf don't make a suggestion, so an author
// whose series is covered (Liz Braswell, in A Twisted Tale) isn't offered again.
export async function suggestions(env) {
  const [books, sets] = await Promise.all([ownedBooks(env), listSets(env)]);
  const used = new Set(sets.flatMap((s) => s.books.filter((b) => b.have).map((b) => b.item_id)));
  return suggestFrom(books.filter((b) => !used.has(b.item_id)), sets);
}

// ---------- drafting a list ----------
export const DRAFT_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string" },
    author: { type: "string" },
    titles: { type: "array", items: { type: "string" } },
  },
  required: ["name", "author", "titles"],
  additionalProperties: false,
};

export function draftPrompt({ name, author, owned }) {
  const lines = [
    "You help a book collector track a series she is collecting.",
    "Return the complete list of books in the series, in the order they were first published, using each book's usual title.",
    "List only books that belong to the series itself: no companion guides, box sets, omnibus editions or books by other writers unless they are numbered parts of the series.",
    "If the series is still being written, list only books already published.",
    "If you are not sure such a series exists, return an empty list rather than guessing.",
    "",
    `Series name she gave: ${name || "(none, name it from the books below)"}`,
    `Author she gave: ${author || "(none)"}`,
  ];
  if (owned?.length) {
    lines.push("", "Books by this author she already owns, which may belong to the series:");
    for (const t of owned.slice(0, 20)) lines.push(`- ${t}`);
  }
  lines.push("", "Give the series name, its main author, and the titles.");
  return lines.join("\n");
}

export function draftRequest(via, input) {
  const messages = [{ role: "user", content: draftPrompt(input) }];
  const format = { type: "json_schema", schema: DRAFT_SCHEMA };
  if (via === "openrouter") return { model: OPENROUTER_MODEL, max_tokens: 4000, output_config: { format }, messages };
  return {
    model: READ_MODEL, max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "low", format }, messages,
  };
}

export async function draftSet(env, body) {
  const reader = readerFor(env);
  if (!reader) return { error: "Drafting lists isn't turned on yet. You can type the books in yourself." };
  const name = String(body?.name ?? "").trim().slice(0, 80);
  const author = String(body?.author ?? "").trim().slice(0, 120);
  if (!name && !author) return { error: "Type a series name or an author first." };
  const owned = Array.isArray(body?.owned) ? body.owned.map((t) => String(t).slice(0, 200)).slice(0, 20) : [];
  const req = draftRequest(reader.via, { name, author, owned });
  let response;
  try {
    if (reader.via === "openrouter") {
      const client = new Anthropic({ apiKey: null, authToken: env.OPENROUTER_API_KEY, baseURL: OPENROUTER_BASE });
      response = await client.messages.create(req);
    } else {
      const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
      response = await client.beta.messages.create(req);
    }
  } catch (err) {
    if (err instanceof Anthropic.PaymentRequiredError) return { error: "The drafting account is out of credit. Daniel can top it up. You can type the books in yourself." };
    if (err instanceof Anthropic.RateLimitError) return { error: "Drafting is busy. Try again in a minute." };
    return { error: "The list couldn't be drafted just now. Try again, or type the books in yourself." };
  }
  if (response.stop_reason !== "end_turn") return { error: "The list couldn't be drafted. Try again, or type the books in yourself." };
  const texts = (response.content || []).filter((b) => b.type === "text");
  let parsed;
  try { parsed = JSON.parse(texts[texts.length - 1]?.text ?? ""); } catch { parsed = null; }
  if (!parsed || !Array.isArray(parsed.titles)) return { error: "The draft wasn't readable. Try again, or type the books in yourself." };
  const titles = parsed.titles.map((t) => String(t).replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, MAX_TITLES);
  if (!titles.length) return { error: "No series came back for that. Check the name or author, or type the books in yourself." };
  return { name: String(parsed.name || name).trim().slice(0, 80), author: String(parsed.author || author).trim().slice(0, 120), titles };
}
