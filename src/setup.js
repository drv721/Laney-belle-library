// First-time setup: the walkthrough's place for each person, photos of each
// bookcase and row, row names, and reading a row's photo for its books.
//
// Photos are kept in the backups bucket under pictures/, beside the spine and
// cover pictures and away from nightly/, so the nightly clean-up never touches
// them. Reading a row photo asks Claude to list the spines left to right; the
// Worker then matches them to her books (src/spinematch.js). That needs an
// OPENROUTER_API_KEY or ANTHROPIC_API_KEY secret. Without one, the app falls
// back to Shelf scan.

import Anthropic from "@anthropic-ai/sdk";
import { matchShelf } from "./spinematch.js";
import { MAX_SHELVES } from "./sections.js";
import { TBR } from "./tbr.js";

export const STEPS = ["welcome", "tour", "libib", "cases", "rows", "unplaced", "sets", "tbr", "install", "done"];
const STATUSES = ["new", "skipped", "started", "done"];
export const PHOTO_BYTES_MAX = 3 * 1024 * 1024;
export const SLOTS_MAX = 150;
const LOC_ID = /^[A-Za-z0-9-]{1,40}$/;
const ITEM_ID = /^[0-9a-f-]{36}$/;
const now = () => new Date().toISOString();
const bad = (error, status = 400) => ({ status, data: { error } });

// ---------- where she is in the walkthrough ----------

export function cleanSetupState(body, before = {}) {
  const out = { ...defaultState(), ...before };
  if ("status" in body) {
    if (!STATUSES.includes(body.status)) return { error: "That setup state wasn't recognised." };
    out.status = body.status;
  }
  if ("step" in body) {
    if (body.step !== null && !STEPS.includes(body.step)) return { error: "That setup step wasn't recognised." };
    out.step = body.step;
  }
  if ("place" in body) {
    if (body.place !== null && !(typeof body.place === "string" && LOC_ID.test(body.place))) return { error: "That bookcase wasn't recognised." };
    out.place = body.place;
  }
  if ("libib" in body) {
    if (!["kept", "imported", "skipped", null].includes(body.libib)) return { error: "That Libib choice wasn't recognised." };
    out.libib = body.libib;
  }
  if ("tour_done" in body) out.tour_done = body.tour_done === true;
  return { state: out };
}

export function defaultState() {
  return { status: "new", step: null, place: null, libib: null, tour_done: false };
}

export async function getSetupState(env, email) {
  const row = await env.DB.prepare("SELECT value_json FROM app_state WHERE email = ? AND key = 'setup'").bind(email).first();
  let saved = {};
  try { saved = row ? JSON.parse(row.value_json) : {}; } catch { saved = {}; }
  return { ...defaultState(), ...saved };
}

export async function saveSetupState(env, email, body) {
  const before = await getSetupState(env, email);
  const r = cleanSetupState(body || {}, before);
  if (r.error) return bad(r.error);
  await env.DB.prepare(
    `INSERT INTO app_state (email, key, value_json, updated_at) VALUES (?, 'setup', ?, ?)
     ON CONFLICT (email, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).bind(email, JSON.stringify(r.state), now()).run();
  return { status: 200, data: r.state };
}

// ---------- photos ----------

// base64 -> bytes, or null if it isn't a JPEG of a sane size.
export function readPhoto(b64) {
  if (typeof b64 !== "string" || b64.length > Math.ceil((PHOTO_BYTES_MAX * 4) / 3) + 64) return null;
  let bin;
  try {
    bin = atob(b64.replace(/^data:image\/jpeg;base64,/, ""));
  } catch {
    return null;
  }
  if (bin.length < 100 || bin.length > PHOTO_BYTES_MAX) return null;
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const ok = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
  return ok ? bytes : null;
}

export const photoKey = (kind, id) => `pictures/${kind}/${id}.jpg`;
export const rowPhotoId = (loc, row) => `${loc}--${row}`;
const photoUrl = (kind, id) => `/api/pictures/${kind}/${id}.jpg?v=${Date.now()}`;

async function place(env, id) {
  if (typeof id !== "string" || !LOC_ID.test(id)) return null;
  return env.DB.prepare("SELECT * FROM locations WHERE id = ? AND deleted_at IS NULL").bind(id).first();
}
const rowOk = (p, row) => Number.isInteger(row) && row >= 1 && row <= (p.shelf_count || MAX_SHELVES);

// body: { kind: "case" | "row", location_id, row_no (for a row), jpeg }
export async function savePhoto(env, by, body, logChange) {
  const p = await place(env, body?.location_id);
  if (!p) return bad("That bookcase doesn't exist.", 404);
  const bytes = readPhoto(body.jpeg);
  if (!bytes) return bad("The photo needs to be a JPEG under 3 MB.");
  if (body.kind === "case") {
    const url = photoUrl("case", p.id);
    await env.BACKUPS.put(photoKey("case", p.id), bytes, { httpMetadata: { contentType: "image/jpeg" } });
    await env.DB.prepare("UPDATE locations SET photo_url = ? WHERE id = ?").bind(url, p.id).run();
    await logChange(env, by, "location", p.id, "photo", { photo_url: p.photo_url ?? null }, { photo_url: url }).run();
    return { status: 200, data: { photo_url: url } };
  }
  if (body.kind === "row") {
    if (!rowOk(p, body.row_no)) return bad(`${p.name} doesn't have that ${(p.shelf_word || "row").toLowerCase()}.`);
    const id = rowPhotoId(p.id, body.row_no);
    const url = photoUrl("row", id);
    await env.BACKUPS.put(photoKey("row", id), bytes, { httpMetadata: { contentType: "image/jpeg" } });
    // A new photo means the old reading is out of date.
    await env.DB.prepare(
      `INSERT INTO shelf_rows (location_id, row_no, photo_url, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (location_id, row_no) DO UPDATE SET photo_url = excluded.photo_url, slots_json = NULL, read_at = NULL,
         updated_at = excluded.updated_at, updated_by = excluded.updated_by`
    ).bind(p.id, body.row_no, url, now(), by).run();
    await logChange(env, by, "shelf_row", id, "photo", null, { photo_url: url }).run();
    return { status: 200, data: { photo_url: url } };
  }
  return bad("A photo is of a bookcase or a row.");
}

export async function getPhoto(env, kind, id) {
  if (!["case", "row"].includes(kind) || !/^[A-Za-z0-9-]{1,90}$/.test(id)) return new Response("Not found", { status: 404 });
  const obj = await env.BACKUPS.get(photoKey(kind, id));
  if (!obj) return new Response("Not found", { status: 404 });
  return new Response(obj.body, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable" },
  });
}

// ---------- rows ----------

const parseSlots = (r) => {
  try { return r.slots_json ? JSON.parse(r.slots_json) : null; } catch { return null; }
};

export async function listRows(env) {
  const { results } = await env.DB.prepare("SELECT * FROM shelf_rows ORDER BY location_id, row_no").all();
  return results.map((r) => ({ location_id: r.location_id, row_no: r.row_no, name: r.name, photo_url: r.photo_url, read_at: r.read_at, slots: parseSlots(r) }));
}

export function cleanRowName(name) {
  if (name === null || name === undefined) return null;
  const s = String(name).replace(/\s+/g, " ").trim().slice(0, 60);
  return s || null;
}

export function checkSlots(slots) {
  if (!Array.isArray(slots)) return "The shelf's books weren't recognised.";
  if (slots.length > SLOTS_MAX) return `Up to ${SLOTS_MAX} books on one shelf.`;
  const ids = [];
  for (const s of slots) {
    if (!s || typeof s !== "object") return "A book on the shelf wasn't recognised.";
    if (s.item_id !== null && !(typeof s.item_id === "string" && ITEM_ID.test(s.item_id))) return "A book on the shelf wasn't recognised.";
    if (s.item_id) ids.push(s.item_id);
  }
  if (new Set(ids).size !== ids.length) return "A book is on the shelf twice.";
  return null;
}
const cleanSlot = (s, i) => ({
  pos: i + 1,
  title: String(s.title ?? "").slice(0, 300),
  author: String(s.author ?? "").slice(0, 200),
  item_id: s.item_id ?? null,
});

// body: { name?, slots? }. Only what's sent changes.
export async function saveRow(env, by, loc, rowNo, body, logChange) {
  const p = await place(env, loc);
  if (!p) return bad("That bookcase doesn't exist.", 404);
  if (!rowOk(p, rowNo)) return bad(`${p.name} doesn't have that ${(p.shelf_word || "row").toLowerCase()}.`);
  const before = await env.DB.prepare("SELECT * FROM shelf_rows WHERE location_id = ? AND row_no = ?").bind(loc, rowNo).first();
  const name = "name" in (body || {}) ? cleanRowName(body.name) : before?.name ?? null;
  let slotsJson = before?.slots_json ?? null;
  if ("slots" in (body || {})) {
    if (body.slots === null) slotsJson = null;
    else {
      const err = checkSlots(body.slots);
      if (err) return bad(err);
      slotsJson = JSON.stringify(body.slots.map(cleanSlot));
    }
  }
  await env.DB.prepare(
    `INSERT INTO shelf_rows (location_id, row_no, name, slots_json, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (location_id, row_no) DO UPDATE SET name = excluded.name, slots_json = excluded.slots_json,
       updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).bind(loc, rowNo, name, slotsJson, now(), by).run();
  await logChange(env, by, "shelf_row", rowPhotoId(loc, rowNo), "update",
    before ? { name: before.name, slots_json: before.slots_json } : null, { name, slots_json: slotsJson }).run();
  const r = await env.DB.prepare("SELECT * FROM shelf_rows WHERE location_id = ? AND row_no = ?").bind(loc, rowNo).first();
  return { status: 200, data: { location_id: loc, row_no: rowNo, name: r.name, photo_url: r.photo_url, read_at: r.read_at, slots: parseSlots(r) } };
}

// ---------- reading a row photo ----------

export const READ_MODEL = "claude-opus-5-6";
const SPINES_SCHEMA = {
  type: "object",
  properties: {
    books: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "The title as printed on the spine, or an empty string when it can't be read." },
          author: { type: "string", description: "The author as printed, or an empty string when there is none or it can't be read." },
        },
        required: ["title", "author"],
        additionalProperties: false,
      },
    },
  },
  required: ["books"],
  additionalProperties: false,
};
const READ_PROMPT = `This is a photo of one shelf of a home bookcase. List every book on it in order from left to right, one entry per book, including books whose spine you can't read (give those an empty title). Use the title and author as printed on the spine; don't guess a title you can't see. Leave out anything that isn't a book, like a box or an ornament. If books lie flat in a stack, list the stack from top to bottom where it stands in the row.`;

function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

// Which account reads the photos: an Anthropic key if one is saved, else an
// OpenRouter key. OpenRouter serves the same Claude model at the same price
// through its own copy of Anthropic's Messages API
// (https://openrouter.ai/docs/api/api-reference/anthropic-messages/create-messages).
export function readerFor(env) {
  if (env.ANTHROPIC_API_KEY) return { via: "anthropic" };
  if (env.OPENROUTER_API_KEY) return { via: "openrouter" };
  return null;
}
export const OPENROUTER_MODEL = "anthropic/claude-opus-5.6";
export const OPENROUTER_BASE = "https://openrouter.ai/api"; // the SDK adds /v1/messages

// The request for one photo. Anthropic's own API also gets its refusal
// fallback; OpenRouter gets the plain request, since its endpoint doesn't
// list Anthropic's beta features.
export function readRequest(via, b64) {
  const messages = [{
    role: "user",
    content: [
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64 } },
      { type: "text", text: READ_PROMPT },
    ],
  }];
  const format = { type: "json_schema", schema: SPINES_SCHEMA };
  if (via === "openrouter") return { model: OPENROUTER_MODEL, max_tokens: 16000, output_config: { format }, messages };
  return {
    model: READ_MODEL, max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "medium", format }, messages,
  };
}

// Asks Claude for the spines on one photo. Answers [{ title, author }] or { error }.
export async function readSpines(env, jpegBytes) {
  const reader = readerFor(env);
  if (!reader) return { error: "Reading shelf photos isn't turned on yet." };
  const body = readRequest(reader.via, bytesToBase64(jpegBytes));
  let response;
  try {
    if (reader.via === "openrouter") {
      const client = new Anthropic({ apiKey: null, authToken: env.OPENROUTER_API_KEY, baseURL: OPENROUTER_BASE });
      response = await client.messages.create(body);
    } else {
      const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
      response = await client.beta.messages.create(body);
    }
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { error: "The shelf reader's key isn't working. Daniel can check it." };
    if (err instanceof Anthropic.PaymentRequiredError) return { error: "The shelf reader's account is out of credit. Daniel can top it up." };
    if (err instanceof Anthropic.RateLimitError) return { error: "The shelf reader is busy. Try again in a minute." };
    if (err instanceof Anthropic.APIError) return { error: `The shelf reader had a problem (${err.status ?? "no answer"}). Try again.` };
    return { error: "The shelf reader couldn't be reached. Try again." };
  }
  if (response.stop_reason !== "end_turn") {
    return { error: response.stop_reason === "refusal" ? "The shelf reader couldn't read this photo." : "The shelf reader didn't finish. Try again." };
  }
  const texts = (response.content || []).filter((b) => b.type === "text");
  try {
    const parsed = JSON.parse(texts[texts.length - 1]?.text ?? "");
    return Array.isArray(parsed.books) ? parsed.books : { error: "The shelf reader's answer wasn't readable." };
  } catch {
    return { error: "The shelf reader's answer wasn't readable. Try again." };
  }
}

// Every book in her library (not TBR), for matching.
export async function libraryForMatch(env) {
  const { results } = await env.DB.prepare(
    `SELECT s.id, b.title, b.authors, b.cover_url, s.location_id, s.shelf_row, s.shelf_pos
       FROM shelf_items s JOIN books b ON b.id = s.book_id
      WHERE s.deleted_at IS NULL AND s.list_code <> '${TBR}'`
  ).all();
  return results.map((r) => {
    let authors = [];
    try { authors = JSON.parse(r.authors || "[]"); } catch { authors = []; }
    return { ...r, authors: Array.isArray(authors) ? authors : [] };
  });
}

export async function readRow(env, by, loc, rowNo) {
  if (!readerFor(env)) return bad("Reading shelf photos isn't turned on yet.", 501);
  const p = await place(env, loc);
  if (!p) return bad("That bookcase doesn't exist.", 404);
  if (!rowOk(p, rowNo)) return bad(`${p.name} doesn't have that ${(p.shelf_word || "row").toLowerCase()}.`);
  const obj = await env.BACKUPS.get(photoKey("row", rowPhotoId(loc, rowNo)));
  if (!obj) return bad("Take this shelf's photo first.");
  const bytes = new Uint8Array(await obj.arrayBuffer());
  const spines = await readSpines(env, bytes);
  if (spines.error) return bad(spines.error, 502);
  const books = await libraryForMatch(env);
  const slots = matchShelf(spines, books, loc);
  const stamp = now();
  await env.DB.prepare(
    `INSERT INTO shelf_rows (location_id, row_no, slots_json, read_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (location_id, row_no) DO UPDATE SET slots_json = excluded.slots_json, read_at = excluded.read_at,
       updated_at = excluded.updated_at, updated_by = excluded.updated_by`
  ).bind(loc, rowNo, JSON.stringify(slots), stamp, stamp, by).run();
  return { status: 200, data: { slots, read_at: stamp } };
}

// Books in the library with no row yet: on none of the shelf photos.
export async function unplacedBooks(env) {
  const all = await libraryForMatch(env);
  return all.filter((b) => !b.shelf_row).map(({ id, title, authors, cover_url, location_id }) => ({ id, title, authors, cover_url, location_id }));
}

export const readerOn = (env) => Boolean(readerFor(env));
