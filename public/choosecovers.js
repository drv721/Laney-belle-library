// Covers: one book at a time, a few covers from Open Library and Google
// Books, and she taps the right one. Nothing is saved until she taps.
// "None of these" moves on and puts that book at the end next time.
// From Settings it goes through every book with no cover; from a book's page
// (openOne) it shows that book alone and closes once she picks.
// Choices come from GET /api/cover-choices (src/choices.js).

import { needCovers } from "./coverfill.js";

const SKIPS_KEY = "coverSkips";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function loadSkips() {
  try {
    const v = JSON.parse(localStorage.getItem(SKIPS_KEY) || "[]");
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function saveSkips(set) {
  try { localStorage.setItem(SKIPS_KEY, JSON.stringify([...set].slice(-2000))); } catch { /* storage blocked: kept for this visit */ }
}

// Books with no cover, the ones she passed on before going last.
export function queueFor(items, skips) {
  const need = needCovers(items).sort((a, b) => a.title.localeCompare(b.title));
  return [...need.filter((b) => !skips.has(b.book_id)), ...need.filter((b) => skips.has(b.book_id))];
}

export function choiceHtml(c, i) {
  const label = [c.source, c.year, c.edition ? "same ISBN" : ""].filter(Boolean).join(", ");
  const link = c.link
    ? `<a class="choice-link" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer">View on Google Books</a>`
    : "";
  return `<li class="choice">
      <button type="button" class="choice-pick" data-i="${i}" aria-label="Use this cover: ${esc(label)}">
        <img src="${esc(c.cover_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">
      </button>
      <span class="choice-label muted">${esc(label)}</span>
      ${link}
    </li>`;
}

export function wireChooseCovers({ api, onChange }) {
  const $ = (sel) => document.querySelector(sel);
  const dlg = $("#choose-dialog");
  const msg = (t) => ($("#choose-msg").textContent = t);
  let queue = [];
  let at = 0;
  let choices = [];
  let picks = []; // { book, at } for Undo, newest last
  let skips = new Set();
  let changed = false;
  let ticket = 0;
  let busy = false;
  let one = null; // from a book's page: called with the saved book after a pick

  const book = () => queue[at];

  function controls({ loading = false } = {}) {
    const done = at >= queue.length;
    // From a book's page, Close is the way out, so there's no None of these.
    $("#choose-skip").hidden = done || loading || Boolean(one);
    $("#choose-undo").hidden = !picks.length || loading || Boolean(one);
  }

  async function show() {
    const t = ++ticket;
    const grid = $("#choose-grid");
    grid.innerHTML = "";
    $("#choose-google").hidden = true;
    $("#choose-skip").textContent = "None of these";
    if (at >= queue.length) {
      $("#choose-count").textContent = "";
      $("#choose-book").innerHTML = "";
      msg(queue.length ? "That's the last one. Any you passed on come up last next time." : "Every book has a cover.");
      controls();
      return;
    }
    const b = book();
    $("#choose-count").textContent = one ? "" : `${at + 1} of ${queue.length}`;
    $("#choose-book").innerHTML = `<strong>${esc(b.title)}</strong>${b.authors.length ? `<span class="muted">${esc(b.authors.join(", "))}</span>` : ""}`;
    msg("Looking for covers...");
    controls({ loading: true });
    let data;
    try {
      data = await api(`/api/cover-choices?item=${encodeURIComponent(b.item_id)}`);
    } catch (err) {
      if (t !== ticket) return;
      msg(`Couldn't look this one up: ${err.message}`);
      $("#choose-skip").textContent = "Next";
      controls();
      return;
    }
    if (t !== ticket) return;
    choices = data.choices || [];
    const notes = [];
    if (!choices.length) notes.push("No covers found for this one, so it needs a photo.");
    else notes.push("Tap the cover that matches your copy.");
    if (data.failed?.length) notes.push(`${data.failed.join(" and ")} didn't answer, so there may be more next time.`);
    if (!data.google) notes.push("Google Books isn't set up yet, so these are from Open Library only.");
    msg(notes.join(" "));
    if (!choices.length) $("#choose-skip").textContent = "Next";
    grid.innerHTML = choices.map(choiceHtml).join("");
    grid.querySelectorAll("img").forEach((img) =>
      img.addEventListener("error", () => { img.closest(".choice").hidden = true; }));
    $("#choose-google").hidden = !choices.some((c) => c.source === "Google Books");
    controls();
  }

  function reset() {
    ticket++;
    queue = [];
    at = 0;
    picks = [];
    changed = false;
    skips = loadSkips();
    $("#choose-grid").innerHTML = "";
    $("#choose-count").textContent = "";
    $("#choose-book").innerHTML = "";
    $("#choose-google").hidden = true;
    $("#choose-skip").hidden = true;
    $("#choose-undo").hidden = true;
  }

  async function open() {
    one = null;
    reset();
    msg("Finding books with no cover...");
    dlg.showModal();
    try {
      const [library, tbr] = await Promise.all([api("/api/books"), api("/api/books?list=wish")]);
      queue = queueFor([...library, ...tbr], skips);
    } catch (err) {
      msg(err.message);
      return;
    }
    await show();
  }

  // One book, from its page. item is the book as the page has it.
  async function openOne(item, onPicked) {
    reset();
    one = onPicked;
    queue = [{ book_id: item.book_id, item_id: item.id, title: item.title || "", authors: item.authors || [], isbn13: item.isbn13 || "" }];
    dlg.showModal();
    await show();
  }

  async function pick(i) {
    const c = choices[i];
    const b = book();
    if (!c || !b || busy) return;
    busy = true;
    msg("Saving...");
    try {
      const saved = await api(`/api/books/${encodeURIComponent(b.item_id)}`, { method: "PATCH", body: { cover_url: c.cover_url } });
      changed = true;
      if (one) {
        const done = one;
        dlg.close();
        await done(saved);
        return;
      }
      picks.push({ book: b, at });
      if (skips.delete(b.book_id)) saveSkips(skips);
      at++;
      await show();
    } catch (err) {
      msg(`Couldn't save that cover: ${err.message}`);
    } finally {
      busy = false;
    }
  }

  $("#choose-grid").addEventListener("click", (e) => {
    const btn = e.target.closest(".choice-pick");
    if (btn) pick(Number(btn.dataset.i));
  });

  $("#choose-skip").addEventListener("click", () => {
    const b = book();
    if (!b || busy || one) return;
    skips.add(b.book_id);
    saveSkips(skips);
    at++;
    show();
  });

  $("#choose-undo").addEventListener("click", async () => {
    const last = picks[picks.length - 1];
    if (!last || busy) return;
    busy = true;
    msg("Taking that cover off...");
    try {
      await api(`/api/books/${encodeURIComponent(last.book.item_id)}`, { method: "PATCH", body: { cover_url: null } });
      picks.pop();
      // Show that book again now, then carry on where she was. Earlier picks
      // sit before it in the queue, so their places don't move.
      queue.splice(last.at, 1);
      at -= 1;
      queue.splice(at, 0, last.book);
      await show();
    } catch (err) {
      msg(`Couldn't undo: ${err.message}`);
    } finally {
      busy = false;
    }
  });

  $("#choose-close").addEventListener("click", () => dlg.close());
  dlg.addEventListener("close", () => {
    ticket++;
    // From a book's page, the page refreshes itself after a pick.
    if (changed && !one) onChange();
    changed = false;
    one = null;
  });

  return { open, openOne };
}
