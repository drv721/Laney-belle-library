// At a Glance (/glance): her library's numbers at full iPad size, for a
// Home Screen icon of its own. The same counts as the Home Screen widget, plus
// a shelf for each of her Collections and a row of covers. It asks for fresh
// numbers every 10 minutes.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (x) => Number(x || 0).toLocaleString("en-US");
const REFRESH_MS = 10 * 60 * 1000;

// The covers row: her newest additions once she adds books in the app,
// otherwise a few covers from her shelves that change each day.
export function coverRow(data) {
  const recent = (data.recent || []).filter((b) => b.title);
  if (recent.length) return { heading: "Newest additions", books: recent };
  return { heading: "From your shelves", books: (data.shelf_covers || []).filter((b) => b.title) };
}

// "The" comes off a spine so the short name fits.
export const spineName = (title) => String(title).replace(/^(The|A|An) /, "");

// One Collection as a shelf: its name, how many she has, and its spines.
export function setShelfHtml(set) {
  const spines = (set.books || []).map((b) =>
    `<li class="g-spine${b.have ? " have" : ""}" title="${esc(b.title)}"><span>${esc(spineName(b.title))}</span></li>`).join("");
  return `<div class="g-set">
    <p class="g-set-head"><span class="g-set-name">${esc(set.name)}</span><span class="g-set-count">${n(set.have)} of ${n(set.of)}</span></p>
    <ol class="g-oz">${spines}</ol>
  </div>`;
}

function render(data) {
  $("g-books").textContent = n(data.books);
  $("g-tbr").textContent = n(data.tbr);
  $("g-oz").textContent = `${n(data.oz?.have)} of ${n(data.oz?.of ?? 14)}`;

  const sets = data.sets || [];
  $("g-sets").innerHTML = sets.length ? sets.map(setShelfHtml).join("")
    : `<p class="g-empty">Start a Collection in the library app, under Collections.</p>`;

  const reading = data.reading_titles || [];
  $("g-reading-block").hidden = !reading.length;
  $("g-reading").textContent = reading.join(" · ");

  const row = coverRow(data);
  $("g-covers-h").textContent = row.heading;
  $("g-covers").innerHTML = row.books.map((b) => `<li class="g-cover">${b.cover_url
    ? `<img src="${esc(b.cover_url)}" alt="${esc(b.title)}" loading="lazy" referrerpolicy="no-referrer">`
    : `<span class="g-cover-title">${esc(b.title)}</span>`}</li>`).join("");

  const extra = data.finished_this_year > 0 ? `Finished in ${data.year}: ${n(data.finished_this_year)}. ` : "";
  $("g-note").textContent = extra;
}

function showDate() {
  $("g-date").textContent = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}

async function load() {
  showDate();
  try {
    const r = await fetch("/api/widget?sets=1", { headers: { accept: "application/json" }, cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    render(await r.json());
  } catch {
    $("g-note").textContent = "The library couldn't be reached. These numbers will update when it can.";
  }
}

if (typeof document !== "undefined" && document.getElementById("glance")) {
  load();
  setInterval(load, REFRESH_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
}
