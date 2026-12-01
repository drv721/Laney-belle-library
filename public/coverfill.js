// Find missing covers: gives every book with no cover one from Open Library.
//
// By ISBN first, 25 at a time: that finds the cover of her exact edition.
// Then, for books still without one, by title and author: Open Library's
// title search gives the work's cover, which may show another edition, so it
// is only taken when the title and an author both match.
// One call a second, as Open Library asks (see src/covers.js). Running it
// again only looks at books still missing a cover, so a stop is no loss.

export const PAUSE_MS = 1000;
export const BATCH = 25;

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

export function sameBook(book, result) {
  if (!result?.cover_url || !book.authors.length) return false;
  if (!normTitle(book.title) || normTitle(book.title) !== normTitle(result.title)) return false;
  const want = new Set(book.authors.map(surname).filter(Boolean));
  return (result.authors || []).some((a) => want.has(surname(a)));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// api: the app's fetch helper. onProgress({ phase: "isbn" | "title", done, total, found }).
// Returns { found: [{ item_id, title, how }], missing: [titles Open Library has no
// cover for], failed: books it never got an answer about, stoppedEarly }.
export async function fillCovers({ api, items, onProgress = () => {}, sleep = wait, pause = PAUSE_MS, stopped = () => false }) {
  const need = needCovers(items);
  const found = [];
  const got = new Set();
  const errored = new Set(); // book_ids where a lookup got no answer
  const report = (phase, done, total) => onProgress({ phase, done, total, found: found.length });
  const save = async (b, url, how) => {
    await api(`/api/books/${b.item_id}`, { method: "PATCH", body: { cover_url: url } });
    found.push({ item_id: b.item_id, title: b.title, how });
    got.add(b.book_id);
  };

  const withIsbn = need.filter((b) => /^\d{13}$/.test(b.isbn13));
  for (let i = 0; i < withIsbn.length && !stopped(); i += BATCH) {
    const chunk = withIsbn.slice(i, i + BATCH);
    try {
      const covers = await api(`/api/covers?isbn=${chunk.map((b) => b.isbn13).join(",")}`);
      for (const b of chunk) if (covers[b.isbn13]) await save(b, covers[b.isbn13], "isbn");
    } catch {
      for (const b of chunk) errored.add(b.book_id);
    }
    report("isbn", Math.min(i + BATCH, withIsbn.length), withIsbn.length);
    await sleep(pause);
  }

  // Every book still without one, ISBN or not.
  const rest = need.filter((b) => !got.has(b.book_id));
  let done = 0;
  for (const b of rest) {
    if (stopped()) break;
    if (b.title.trim().length >= 2 && b.authors.length) {
      try {
        const q = new URLSearchParams({ title: b.title.slice(0, 200), author: String(b.authors[0]).slice(0, 200) });
        const res = await api(`/api/search?${q}`);
        const match = (res.results || []).find((r) => sameBook(b, r));
        if (match) await save(b, match.cover_url, "title");
      } catch {
        errored.add(b.book_id);
      }
      await sleep(pause);
    }
    done += 1;
    report("title", done, rest.length);
  }
  // A book whose lookup failed isn't "missing": Open Library never answered for it.
  const failed = need.filter((b) => !got.has(b.book_id) && errored.has(b.book_id)).length;
  const missing = need.filter((b) => !got.has(b.book_id) && !errored.has(b.book_id)).map((b) => b.title);
  return { found, missing, failed, stoppedEarly: stopped() };
}

// Put back "no cover" on the ones this run filled, if she doesn't like them.
export async function undoCovers(api, found) {
  for (const f of found) await api(`/api/books/${f.item_id}`, { method: "PATCH", body: { cover_url: null } });
}

// ---------- the Settings screen ----------

export function wireCoverFill({ api, onChange }) {
  const $ = (sel) => document.querySelector(sel);
  const dlg = $("#covers-dialog");
  const msg = (t) => ($("#covers-msg").textContent = t);
  let items = [];
  let running = false;
  let stop = false;
  let last = [];

  const show = (state) => {
    $("#covers-start").hidden = state !== "ready";
    $("#covers-stop").hidden = state !== "running";
    $("#covers-close").hidden = state === "running";
    $("#covers-undo").hidden = state !== "done" || !last.length;
    $("#covers-progress").hidden = state !== "running";
  };

  async function open() {
    last = [];
    $("#covers-missing").hidden = true;
    $("#covers-missing").innerHTML = "";
    show("loading");
    msg("Counting books with no cover...");
    dlg.showModal();
    try {
      const [library, tbr] = await Promise.all([api("/api/books"), api("/api/books?list=wish")]);
      items = [...library, ...tbr];
      const n = needCovers(items).length;
      if (!n) { msg("Every book has a cover."); show("empty"); return; }
      msg(`${n} ${n === 1 ? "book has" : "books have"} no cover. This takes about a second a book, so keep this screen open. Running it again picks up where it stopped.`);
      show("ready");
    } catch (err) {
      msg(err.message);
      show("empty");
    }
  }

  async function start() {
    running = true;
    stop = false;
    show("running");
    const bar = $("#covers-progress");
    const result = await fillCovers({
      api,
      items,
      stopped: () => stop,
      onProgress: ({ phase, done, total, found }) => {
        bar.max = total || 1;
        bar.value = done;
        msg(`${phase === "isbn" ? "By ISBN" : "By title and author"}: ${done} of ${total} checked. ${found} found so far.`);
      },
    });
    running = false;
    last = result.found;
    const byIsbn = result.found.filter((f) => f.how === "isbn").length;
    const byTitle = result.found.length - byIsbn;
    const parts = [
      result.stoppedEarly ? "Stopped." : "",
      `Found ${result.found.length} ${result.found.length === 1 ? "cover" : "covers"}` +
        (result.found.length ? ` (${byIsbn} by ISBN, ${byTitle} by title and author).` : "."),
      result.missing.length
        ? `${result.missing.length} still ${result.missing.length === 1 ? "has" : "have"} none. Choose covers in Settings shows more choices to pick from.`
        : "Every book has a cover now.",
      result.failed ? `Open Library didn't answer for ${result.failed} ${result.failed === 1 ? "book" : "books"}. Run it again later to try ${result.failed === 1 ? "it" : "them"}.` : "",
    ];
    msg(parts.filter(Boolean).join(" "));
    const list = $("#covers-missing");
    list.innerHTML = [...result.missing].sort((a, b) => a.localeCompare(b))
      .map((t) => `<li>${t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))}</li>`).join("");
    list.hidden = !result.missing.length || result.stoppedEarly;
    show("done");
    if (result.found.length) onChange();
  }

  $("#covers-start").addEventListener("click", start);
  $("#covers-stop").addEventListener("click", () => { stop = true; msg("Stopping after this one..."); });
  $("#covers-close").addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => { if (running) stop = true; });
  dlg.addEventListener("cancel", (e) => { if (running) e.preventDefault(); });
  $("#covers-undo").addEventListener("click", async () => {
    const n = last.length;
    msg("Putting those covers back...");
    $("#covers-undo").hidden = true;
    try {
      await undoCovers(api, last);
      last = [];
      msg(`Took the ${n} new ${n === 1 ? "cover" : "covers"} off again.`);
      onChange();
    } catch (err) {
      msg(`Couldn't undo all of them: ${err.message}`);
    }
  });
  return { open };
}
