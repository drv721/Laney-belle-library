// TBR (to be read): the books she wants to buy and read.
//
// They're copies on the wish list (code "wish"), so they keep everything a
// book has (cover, notes, tags) but stay out of the library, the bookcases
// and the stats. Each one gets search links at a few booksellers, plus one
// store link of her own. Bought it moves the copy into her library, where
// Shelf scan gives it a spot.

import { matchesSearch } from "./match.js";

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const TBR = "wish";

// ---------- pure helpers (tested in test/tbr.test.mjs) ----------

// Bookseller searches. Each gets the ISBN-13 when the book has one, or the
// title and first author. If a store changes how its search works, the fix
// is one line here.
export const STORES = [
  { name: "Amazon", url: (q) => `https://www.amazon.com/s?k=${q}&i=stripbooks` },
  { name: "Barnes & Noble", url: (q) => `https://www.barnesandnoble.com/s/${q}` },
  { name: "Bookshop.org", url: (q) => `https://bookshop.org/search?keywords=${q}` },
  { name: "AbeBooks", url: (q) => `https://www.abebooks.com/servlet/SearchResults?kn=${q}` },
];

export function searchText(book) {
  if (/^\d{13}$/.test(book.isbn13 || "")) return book.isbn13;
  return [book.title, (book.authors || [])[0]].filter(Boolean).join(" ").trim();
}

// The links shown under a TBR book: the stores, then her own link (named by its site).
export function storeLinks(book) {
  const q = encodeURIComponent(searchText(book));
  const links = q ? STORES.map((s) => ({ name: s.name, url: s.url(q) })) : [];
  const own = ownLink(book.buy_url);
  if (own) links.push(own);
  return links;
}

export function ownLink(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return null;
    return { name: u.hostname.replace(/^www\./, ""), url: u.href, own: true };
  } catch {
    return null;
  }
}

export const PRIORITIES = [[1, "High"], [2, "Medium"], [3, "Low"]];
export const priorityLabel = (p) => (PRIORITIES.find(([n]) => n === p) || [])[1] || "";

// High first, then medium, low and none; newest added first within each.
export function sortTbr(items) {
  const rank = (b) => ([1, 2, 3].includes(b.priority) ? b.priority : 4);
  const added = (b) => String(b.added_date || b.created_at || "");
  return [...items].sort((a, b) => rank(a) - rank(b) || added(b).localeCompare(added(a)) || String(a.title).localeCompare(String(b.title)));
}

// Today on her own clock, for the purchase date Bought it fills in.
export function today(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function itemHtml(b) {
  const links = storeLinks(b);
  const pri = PRIORITIES.map(([n, label]) => `<option value="${n}" ${b.priority === n ? "selected" : ""}>${label}</option>`).join("");
  return `<li class="tbr-item" data-id="${esc(b.id)}">
    ${b.cover_url ? `<img class="cover" src="${esc(b.cover_url)}" alt="" loading="lazy">` : `<div class="cover" aria-hidden="true">No cover</div>`}
    <div class="tbr-body">
      <button type="button" class="tbr-open" data-open="${esc(b.id)}"><span class="title">${esc(b.title)}</span></button>
      <div class="author">${esc((b.authors || []).join(", "))}</div>
      ${b.notes ? `<div class="muted tbr-notes">${esc(b.notes)}</div>` : ""}
      ${links.length ? `<div class="tbr-stores">${links.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer"${l.own ? ' class="own"' : ""}>${esc(l.name)}</a>`).join("")}</div>` : ""}
      <div class="tbr-actions">
        <label>Priority <select data-priority="${esc(b.id)}"><option value="">None</option>${pri}</select></label>
        <button type="button" class="primary" data-bought="${esc(b.id)}">Bought it</button>
      </div>
    </div>
  </li>`;
}

// The line over the list: how many to buy, or how many match a search.
export function countLine(shown, total, q) {
  if (!total) return "";
  if (!String(q ?? "").trim()) return `${total} ${total === 1 ? "book" : "books"} to buy`;
  if (!shown) return `No TBR book matches. Try fewer words.`;
  return `${shown} of ${total} ${total === 1 ? "book matches" : "books match"}`;
}

// ---------- the screen ----------

export function wireTbr({ api, toast, openBook, openAdd, getSettings, onChange }) {
  const view = { books: [], back: null, on: false, q: "" };

  async function refresh() {
    try {
      view.books = sortTbr(await api(`/api/books?list=${TBR}`));
    } catch (err) {
      $("#tbr-count").textContent = err.message;
      return;
    }
    render();
  }

  function render() {
    const n = view.books.length;
    const shown = view.books.filter((b) => matchesSearch(b, view.q));
    $("#tbr-search").hidden = n === 0;
    $("#tbr-count").textContent = countLine(shown.length, n, view.q);
    $("#tbr-empty").hidden = n > 0;
    $("#tbr-list").innerHTML = shown.map(itemHtml).join("");
  }

  async function open() {
    if ($("#tbr-view").hidden) {
      view.back = { top: $("#main-top").hidden, library: $("#library-view").hidden, hub: $("#hub-view").hidden };
    }
    for (const id of ["#main-top", "#library-view", "#hub-view", "#cases-view"]) $(id).hidden = true;
    $("#tbr-view").hidden = false;
    view.on = true;
    $("#tbr-count").textContent = "Loading...";
    await refresh();
  }

  function close() {
    $("#tbr-view").hidden = true;
    view.on = false;
    const b = view.back || { top: false, library: false, hub: true };
    $("#main-top").hidden = b.top;
    $("#library-view").hidden = b.library;
    $("#hub-view").hidden = b.hub;
    onChange();
  }

  // Leaving by the tab bar: the next screen is already chosen, so no Back
  // and no reload here.
  function leave() {
    $("#tbr-view").hidden = true;
    view.on = false;
  }

  const find = (id) => view.books.find((b) => b.id === id);
  const ownedList = () => (getSettings().lists.find((l) => l.is_default && l.code !== TBR) || { code: "owned" }).code;

  $("#tbr-close").addEventListener("click", close);
  $("#tbr-search").addEventListener("input", (e) => { view.q = e.target.value; render(); });
  $("#tbr-add").addEventListener("click", () => openAdd("", { list: TBR }));

  $("#tbr-list").addEventListener("click", async (e) => {
    const openId = e.target.closest("[data-open]")?.dataset.open;
    if (openId && find(openId)) { openBook(find(openId), getSettings()); return; }
    const id = e.target.closest("[data-bought]")?.dataset.bought;
    const b = id && find(id);
    if (!b) return;
    e.target.disabled = true;
    const before = { list_code: b.list_code, purchase_date: b.purchase_date ?? null };
    const after = { list_code: ownedList() };
    if (!b.purchase_date) after.purchase_date = today();
    try {
      await api(`/api/books/${b.id}`, { method: "PATCH", body: after });
      await refresh();
      toast(`Moved ${b.title} into the library. Give it a spot with Shelf scan.`, async () => {
        await api(`/api/books/${b.id}`, { method: "PATCH", body: before });
        await refresh();
      });
    } catch (err) {
      e.target.disabled = false;
      toast(`Couldn't move ${b.title}: ${err.message}`);
    }
  });

  $("#tbr-list").addEventListener("change", async (e) => {
    const id = e.target.dataset.priority;
    const b = id && find(id);
    if (!b) return;
    const priority = e.target.value ? Number(e.target.value) : null;
    try {
      await api(`/api/books/${b.id}`, { method: "PATCH", body: { priority } });
      await refresh();
    } catch (err) {
      toast(`Couldn't save the priority: ${err.message}`);
    }
  });

  return { open, refresh, leave, get on() { return view.on; } };
}
