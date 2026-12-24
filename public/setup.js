// First-time setup. The first time she opens the app, a welcome offers the
// tour and then setting up her library, one step at a time:
//   Libib     keep the books already imported, bring a newer file, or skip
//   Bookcases name each one, its room and rows, with a photo of it
//   Shelves   a photo of each row, named, read for its books, matched to
//             the library; books it can't match wait as placeholders, like
//             "BILLY 2 · Row 3 · Book 4", to add by hand
//   Not seen  library books on none of the photos
//   TBR       start the to-be-read list
//   Install   put the app on her phone, iPad and computer
// She can stop at any step (Save and finish later) and is asked to pick up
// from there the next time she opens the app, on any device: where she is
// is kept on the server, for her email only. Not now asks again next time.

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const SETUP_STEPS = ["libib", "cases", "rows", "unplaced", "sets", "tbr", "install"];
export const STEP_TITLES = {
  libib: "Your books from Libib",
  cases: "Your bookcases",
  rows: "Your shelves",
  unplaced: "Books not on a shelf yet",
  sets: "Your collections",
  tbr: "Your TBR list",
  install: "Put the app on your devices",
};

// What the welcome should do when the app opens, from what's saved.
// "welcome": first time, or she said Not now last time. "resume": she
// stopped partway. null: nothing (finished, or this device is the hub).
export function openingFor(state, { hub = false } = {}) {
  if (hub || !state) return null;
  if (state.status === "done") return null;
  if (state.status === "started" && SETUP_STEPS.includes(state.step)) return "resume";
  return "welcome";
}

export function nextStep(step) {
  const i = SETUP_STEPS.indexOf(step);
  return i < 0 ? SETUP_STEPS[0] : SETUP_STEPS[i + 1] ?? null;
}
export function prevStep(step) {
  const i = SETUP_STEPS.indexOf(step);
  return i <= 0 ? null : SETUP_STEPS[i - 1];
}

// Which install steps to show first, from the browser's own description.
// iPadOS Safari calls itself a Mac, so a touch screen gives it away.
export function deviceKind(ua = "", touchPoints = 0) {
  if (/iPhone|iPod/.test(ua)) return "iphone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return "ipad";
  if (/Android/.test(ua)) return "android";
  if (/Macintosh/.test(ua)) return /Chrome|Edg\//.test(ua) ? "chrome" : "mac";
  if (/Edg\//.test(ua)) return "edge";
  return "chrome";
}

// A spot's label, like "BILLY 2 · Row 3 · Book 4", or her own row name.
export function slotLabel(place, rowNo, pos, rowName) {
  const row = rowName || `${place?.shelf_word || "Row"} ${rowNo}`;
  return `${place?.name ?? "Bookcase"} · ${row} · Book ${pos}`;
}

// The size to shrink a photo to, keeping its shape.
export function fitInside(w, h, max) {
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

// Counts for a shelf she's checking.
export function rowCounts(slots) {
  const matched = slots.filter((s) => s.item_id).length;
  return { matched, waiting: slots.length - matched, total: slots.length };
}

// A photo from the camera, made small enough to send: a JPEG no wider or
// taller than max. Returns base64 without the data: prefix.
async function photoToJpeg(file, max) {
  let source;
  let w;
  let h;
  try {
    source = await createImageBitmap(file); // turns the photo the right way up
    w = source.width;
    h = source.height;
  } catch {
    source = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("That photo couldn't be opened."));
      img.src = URL.createObjectURL(file);
    });
    w = source.naturalWidth;
    h = source.naturalHeight;
  }
  const size = fitInside(w, h, max);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.getContext("2d").drawImage(source, 0, 0, size.width, size.height);
  for (const q of [0.85, 0.75, 0.65]) {
    const data = canvas.toDataURL("image/jpeg", q).split(",")[1];
    if (data.length * 0.75 < 2.8 * 1024 * 1024) return data;
  }
  throw new Error("That photo is too big. Try again a little further back.");
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const authorsOf = (b) => (Array.isArray(b.authors) ? b.authors.join(", ") : "");

export function wireSetup({ api, toast, getSettings, reloadSettings, openImport, openAdd, sets = null, tour }) {
  const view = $("#setup-view");
  const body = $("#setup-body");
  const welcome = $("#welcome-dialog");
  const s = {
    state: null,
    reader: false,
    step: "libib",
    rows: [],          // saved rows from the server
    busy: false,
  };
  const place = (id) => getSettings().locations.find((l) => l.id === id);
  const rowOf = (loc, n) => s.rows.find((r) => r.location_id === loc && r.row_no === n);

  async function save(change) {
    try {
      s.state = await api("/api/setup", { method: "PUT", body: change });
    } catch (err) {
      toast(err.message);
    }
  }

  // ---------- the welcome ----------

  function showWelcome(kind) {
    const resume = kind === "resume";
    const after = kind === "after-tour";
    $("#welcome-title").textContent = resume ? "Pick up where you left off?" : after ? "Ready to set up your library?" : "Welcome to your library";
    $("#welcome-text").textContent = resume
      ? `You stopped at ${STEP_TITLES[s.state.step] ?? "setup"}. Everything you did is saved.`
      : after
        ? "Next we'll bring in your books, photograph your bookcases and shelves, and start your TBR list. Stop any time and you'll pick up from the same spot."
        : "This is your own app for every book you own and every one you want to read. Take a short tour first, then set up your shelves. You can stop any time and pick up later.";
    $("#welcome-tour").hidden = resume || after;
    $("#welcome-setup").textContent = resume ? "Continue setup" : after ? "Start setup" : "Skip the tour, start setup";
    $("#welcome-setup").classList.toggle("primary", resume || after);
    $("#welcome-tour").classList.toggle("primary", !(resume || after));
    if (!welcome.open) welcome.showModal();
  }
  $("#welcome-tour").addEventListener("click", () => { welcome.close(); tour.start(); });
  $("#welcome-setup").addEventListener("click", () => {
    welcome.close();
    openSetup(s.state?.status === "started" && SETUP_STEPS.includes(s.state.step) ? s.state.step : "libib");
  });
  $("#welcome-later").addEventListener("click", async () => {
    welcome.close();
    // Not now: asked again the next time the app opens. A started setup stays started.
    if (s.state?.status !== "started") await save({ status: "skipped" });
    toast("Setup will be here the next time you open the app, or any time in Settings.");
  });
  welcome.addEventListener("cancel", (e) => { e.preventDefault(); $("#welcome-later").click(); });

  // ---------- the setup screen ----------

  function showOnly() {
    for (const id of ["#main-top", "#library-view", "#tbr-view", "#cases-view", "#stats-view", "#hub-view", "#shelf-view"]) {
      const el = $(id);
      if (el) el.hidden = true;
    }
    view.hidden = false;
  }

  async function openSetup(step = "libib") {
    if (!SETUP_STEPS.includes(step)) step = "libib";
    s.step = step;
    showOnly();
    if (s.state?.status !== "started" || s.state.step !== step) await save({ status: "started", step });
    await draw();
  }

  function leave() {
    view.hidden = true;
    $("#main-top").hidden = false;
    $("#library-view").hidden = false;
    reloadSettings();
  }

  $("#setup-later").addEventListener("click", async () => {
    await save({ status: "started", step: s.step });
    leave();
    toast("Saved. You'll pick up here next time you open the app.");
  });
  $("#setup-back").addEventListener("click", () => { const p = prevStep(s.step); if (p) openSetup(p); });
  $("#setup-next").addEventListener("click", async () => {
    const n = nextStep(s.step);
    if (n) return openSetup(n);
    await save({ status: "done", step: null });
    leave();
    toast("Your library is set up. Enjoy it.");
  });

  async function draw() {
    const i = SETUP_STEPS.indexOf(s.step);
    $("#setup-count").textContent = `Step ${i + 1} of ${SETUP_STEPS.length}`;
    $("#setup-title").textContent = STEP_TITLES[s.step];
    $("#setup-back").hidden = i === 0;
    $("#setup-next").textContent = i === SETUP_STEPS.length - 1 ? "Finish" : "Next";
    $("#setup-progress").style.width = `${Math.round(((i + 1) / SETUP_STEPS.length) * 100)}%`;
    body.innerHTML = `<p class="muted">Loading...</p>`;
    try {
      await STEP_DRAW[s.step]();
    } catch (err) {
      body.innerHTML = `<p class="flag">${esc(err.message)}</p>`;
    }
    window.scrollTo?.(0, 0);
  }

  // ---------- step: Libib ----------

  async function drawLibib() {
    const [imports, stats] = await Promise.all([api("/api/imports").catch(() => []), api("/api/stats").catch(() => null)]);
    const list = Array.isArray(imports) ? imports : [];
    const last = list.find((x) => x.on_shelf > 0); // newest import with books still in the library
    const books = stats?.books ?? 0;
    const when = last?.imported_at ? new Date(last.imported_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
    const chosen = s.state?.libib;
    body.innerHTML = `
      <p>${books ? `Your library already has <strong>${books.toLocaleString("en-US")} books</strong>${when ? `, brought in from Libib on ${esc(when)}` : ""}.` : "Your library is empty so far."}</p>
      <div class="setup-choices" role="radiogroup" aria-label="Libib">
        <button type="button" class="setup-choice" data-libib="kept" aria-pressed="${chosen === "kept"}">
          <strong>Use the books already here</strong><span class="muted">Best if you haven't changed anything in Libib since.</span></button>
        <button type="button" class="setup-choice" data-libib="imported" aria-pressed="${chosen === "imported"}">
          <strong>Bring in a newer Libib file</strong><span class="muted">If you've added books in Libib since. Export each collection from Libib as a spreadsheet, then pick the files. Books already here are flagged, not added twice.</span></button>
        <button type="button" class="setup-choice" data-libib="skipped" aria-pressed="${chosen === "skipped"}">
          <strong>Skip this</strong><span class="muted">You'll add books in bulk in the next steps anyway, from photos of your shelves.</span></button>
      </div>`;
  }
  body.addEventListener("click", async (e) => {
    const c = e.target.closest("[data-libib]");
    if (!c) return;
    const choice = c.dataset.libib;
    await save({ libib: choice, step: "libib", status: "started" });
    if (choice === "imported") {
      // The import screen, then back here when she leaves it.
      view.hidden = true;
      waitingForImport = true;
      openImport();
      return;
    }
    await openSetup("cases");
  });
  let waitingForImport = false;
  new MutationObserver(() => {
    if (waitingForImport && $("#import-view").hidden) {
      waitingForImport = false;
      openSetup("cases");
    }
  }).observe($("#import-view"), { attributes: true, attributeFilter: ["hidden"] });

  // ---------- step: bookcases ----------

  function caseCard(p) {
    return `<li class="setup-card" data-case="${esc(p.id)}">
      <div class="setup-photo">${p.photo_url ? `<img src="${esc(p.photo_url)}" alt="Photo of ${esc(p.name)}">` : `<span class="muted">No photo yet</span>`}</div>
      <div class="setup-fields">
        <label>Name <input name="name" value="${esc(p.name)}" maxlength="60" autocomplete="off"></label>
        <label>Room <input name="room" value="${esc(p.room ?? "")}" maxlength="60" placeholder="Living room" autocomplete="off"></label>
        <div class="setup-inline">
          <label>How many <select name="shelf_word">${["Row", "Shelf", "Cubby"].map((w) => `<option ${p.shelf_word === w ? "selected" : ""} value="${w}">${w === "Cubby" ? "Cubbies" : `${w}s`}</option>`).join("")}</select></label>
          <label class="setup-num"><span class="sr-only">Count</span><input name="shelf_count" type="number" min="1" max="30" inputmode="numeric" value="${esc(p.shelf_count ?? "")}"></label>
        </div>
        <label class="setup-check"><input type="checkbox" name="doors" ${p.doors === "glass" ? "checked" : ""}> Glass doors</label>
        <label class="button setup-camera">${p.photo_url ? "Retake photo" : "Take a photo"}<input type="file" accept="image/*" capture="environment" data-photo="case" hidden></label>
        ${p.photo_url ? `<button type="button" class="primary" data-rows-of="${esc(p.id)}">Photograph its ${esc(p.shelf_word === "Cubby" ? "cubbies" : `${(p.shelf_word || "Row").toLowerCase()}s`)}</button>` : ""}
        ${p.count ? "" : `<button type="button" class="ghost setup-remove" data-remove-case="${esc(p.id)}">Remove this bookcase</button>`}
      </div>
    </li>`;
  }

  async function drawCases() {
    const places = getSettings().locations;
    body.innerHTML = `
      <p>Check each bookcase's name, the room it's in and how many rows it has, and take a photo of the whole bookcase.</p>
      <p class="muted">Reading the books comes next, one row at a time: after the photo, tap Photograph its rows, or Next.</p>
      <p class="muted setup-note">The first time you tap Take a photo, your device asks to use the camera. Stand back so the whole bookcase fits, with the doors open.</p>
      <ul class="setup-cards">${places.map(caseCard).join("")}</ul>
      <form id="setup-add-case" class="setup-add"><input name="name" placeholder="Another bookcase, like Bedroom shelf" maxlength="60" autocomplete="off"><button type="submit">Add</button></form>`;
  }

  body.addEventListener("change", async (e) => {
    const card = e.target.closest("[data-case]");
    if (!card) return;
    const id = card.dataset.case;
    const t = e.target;
    try {
      if (t.dataset.photo === "case") {
        const file = t.files?.[0];
        if (!file) return;
        toast("Saving the photo...");
        const jpeg = await photoToJpeg(file, 1600);
        await api("/api/setup/photo", { method: "POST", body: { kind: "case", location_id: id, jpeg } });
        await reloadSettings();
        await drawCases();
        return;
      }
      const change = {};
      if (t.name === "name") change.name = t.value;
      else if (t.name === "room") change.room = t.value;
      else if (t.name === "shelf_word") change.shelf_word = t.value;
      else if (t.name === "shelf_count") change.shelf_count = t.value === "" ? null : Number(t.value);
      else if (t.name === "doors") change.doors = t.checked ? "glass" : null;
      else return;
      if (!("name" in change)) change.name = card.querySelector('[name="name"]').value;
      await api(`/api/locations/${encodeURIComponent(id)}`, { method: "PATCH", body: change });
      await reloadSettings();
    } catch (err) {
      toast(err.message);
      if (t.name) await drawCases(); // put back what's saved
    }
  });

  body.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-rows-of]");
    if (!t || s.step !== "cases") return;
    await save({ place: t.dataset.rowsOf, step: "rows", status: "started" });
    await openSetup("rows");
  });

  body.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-remove-case]");
    if (!t || s.step !== "cases") return;
    try {
      await api(`/api/locations/${encodeURIComponent(t.dataset.removeCase)}`, { method: "DELETE" });
      await reloadSettings();
      await drawCases();
      toast("Bookcase removed.");
    } catch (err) {
      toast(err.message);
    }
  });

  body.addEventListener("submit", async (e) => {
    if (e.target.id !== "setup-add-case") return;
    e.preventDefault();
    const name = e.target.elements.name.value.trim();
    if (!name) return;
    try {
      const made = await api("/api/locations", { method: "POST", body: { name } });
      await api(`/api/locations/${encodeURIComponent(made.id)}`, { method: "PATCH", body: { name, shelf_count: 4, shelf_word: "Shelf" } });
      await reloadSettings();
      await drawCases();
    } catch (err) {
      toast(err.message);
    }
  });

  // ---------- step: shelves ----------

  async function loadRows() {
    s.rows = await api("/api/setup/rows");
  }
  const bookById = new Map();
  async function booksFor(ids) {
    const missing = ids.filter((id) => id && !bookById.has(id));
    for (const id of missing) {
      try {
        const b = await api(`/api/books/${id}`);
        bookById.set(id, b);
      } catch { /* removed since */ }
    }
  }

  function slotHtml(p, rowNo, rowName, slot) {
    const label = slotLabel(p, rowNo, slot.pos, rowName);
    const b = slot.item_id ? bookById.get(slot.item_id) : null;
    if (b) {
      return `<li class="slot matched" data-pos="${slot.pos}">
        <span class="slot-label">${esc(label)}</span>
        <span class="slot-book">${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="">` : `<span class="slot-cover"></span>`}
          <span><span class="title">${esc(b.title)}</span><span class="muted">${esc(authorsOf(b))}</span></span></span>
        <button type="button" class="ghost" data-unmatch="${slot.pos}">Not this book</button>
      </li>`;
    }
    const read = slot.title ? `Reads as: ${slot.title}${slot.author ? `, ${slot.author}` : ""}` : "Couldn't read this spine";
    return `<li class="slot placeholder" data-pos="${slot.pos}">
      <span class="slot-label">${esc(label)}</span>
      <span class="muted">${esc(read)}</span>
      <div class="slot-edit">
        <input data-slot-title="${slot.pos}" value="${esc(slot.title)}" placeholder="Title" autocomplete="off">
        <input data-slot-author="${slot.pos}" value="${esc(slot.author)}" placeholder="Author" autocomplete="off">
      </div>
      <div class="slot-actions">
        <button type="button" data-find="${slot.pos}">Find it</button>
        <button type="button" data-addas="${slot.pos}">Add as typed</button>
        <button type="button" class="ghost" data-mine="${slot.pos}">It's already in my library</button>
      </div>
      <div class="slot-results" data-results="${slot.pos}"></div>
    </li>`;
  }

  function rowHtml(p, n) {
    const r = rowOf(p.id, n);
    const word = p.shelf_word || "Row";
    const slots = r?.slots || null;
    const counts = slots ? rowCounts(slots) : null;
    return `<li class="setup-row" data-row="${n}">
      <div class="setup-row-head">
        <label>${esc(word)} ${n} <input data-rowname="${n}" value="${esc(r?.name ?? "")}" placeholder="Name it, like Top shelf" maxlength="60" autocomplete="off"></label>
      </div>
      <div class="setup-photo row">${r?.photo_url ? `<img src="${esc(r.photo_url)}" alt="Photo of ${esc(word)} ${n}">` : `<span class="muted">No photo yet</span>`}</div>
      <div class="setup-row-actions">
        <label class="button">${r?.photo_url ? "Retake photo" : `Photograph ${esc(word.toLowerCase())} ${n}`}<input type="file" accept="image/*" capture="environment" data-rowphoto="${n}" hidden></label>
        ${r?.photo_url && s.reader ? `<button type="button" class="primary" data-read="${n}">${slots ? "Read it again" : "Read this shelf"}</button>` : ""}
        ${r?.photo_url && !s.reader ? `<button type="button" data-scanrow="${n}">Scan these books instead</button>` : ""}
      </div>
      ${slots ? `<p class="muted">${plural(counts.total, "book", "books")} on the photo: ${counts.matched} matched to your library${counts.waiting ? `, ${counts.waiting} waiting to be added` : ""}.</p>
        <ol class="slots">${slots.map((sl) => slotHtml(p, n, r?.name, sl)).join("")}</ol>
        <div class="setup-row-actions">
          <button type="button" class="primary" data-saverow="${n}">Save this ${esc(word.toLowerCase())}</button>
          ${counts.waiting ? `<button type="button" data-addall="${n}">Add the ${counts.waiting} waiting as typed</button>` : ""}
        </div>` : ""}
    </li>`;
  }

  async function drawRows() {
    const places = getSettings().locations;
    if (!places.length) {
      body.innerHTML = `<p>Add a bookcase in the step before this one first.</p>`;
      return;
    }
    const setup = await api("/api/setup");
    s.reader = setup.reader;
    await loadRows();
    const at = place(s.state?.place) ? s.state.place : places[0].id;
    const p = place(at);
    const ids = s.rows.filter((r) => r.location_id === at).flatMap((r) => (r.slots || []).map((x) => x.item_id));
    await booksFor(ids);
    const count = p.shelf_count || 0;
    body.innerHTML = `
      <label class="setup-picker">Bookcase <select id="setup-place">${places.map((x) => `<option value="${esc(x.id)}" ${x.id === at ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
      <p>Photograph each ${esc((p.shelf_word || "row").toLowerCase())} straight on, doors open, close enough to read the spines. Give it a name if you like.</p>
      ${s.reader
        ? `<p class="muted setup-note">Then tap Read this shelf. The app lists the books it sees, left to right, and finds each one in your library. A book it can't find waits in its spot, like "${esc(slotLabel(p, 1, 4))}", for you to add.</p>`
        : `<p class="muted setup-note">Reading the photos isn't turned on yet, so after each photo you can scan that shelf's books instead, left to right.</p>`}
      ${count ? `<ol class="setup-rows">${Array.from({ length: count }, (_, i) => rowHtml(p, i + 1)).join("")}</ol>` : `<p class="flag">Set how many rows ${esc(p.name)} has in the step before this one.</p>`}`;
  }

  const currentPlace = () => place($("#setup-place")?.value);
  const rowSlots = (n) => rowOf(currentPlace().id, n)?.slots ?? [];
  const posOf = (el, attr) => Number(el.dataset[attr]);
  const rowNoOf = (el) => Number(el.closest("[data-row]")?.dataset.row);

  async function saveRowSlots(n, slots, { spots = false } = {}) {
    const p = currentPlace();
    const saved = await api(`/api/setup/rows/${encodeURIComponent(p.id)}/${n}`, { method: "PUT", body: { slots } });
    const i = s.rows.findIndex((r) => r.location_id === p.id && r.row_no === n);
    if (i >= 0) s.rows[i] = saved; else s.rows.push(saved);
    if (spots) {
      const items = slots.filter((x) => x.item_id).map((x) => ({ id: x.item_id, location_id: p.id, shelf_row: n, shelf_pos: x.pos }));
      for (let k = 0; k < items.length; k += 200) await api("/api/books/spots", { method: "POST", body: { items: items.slice(k, k + 200) } });
    }
  }

  // A book added from a placeholder: saved with this bookcase as its place.
  async function addFromSlot(n, slot, picked) {
    const p = currentPlace();
    const payload = picked
      ? { title: picked.title, subtitle: picked.subtitle, authors: picked.authors, cover_url: picked.cover_url, work_key: picked.work_key, isbn13: picked.isbn13, source: "openlibrary" }
      : { title: slot.title, authors: slot.author ? slot.author.split(/\s*(?:,| and | & )\s*/).filter(Boolean) : [] };
    if (!payload.title?.trim()) throw new Error("Type the title first.");
    const made = await api("/api/books", { method: "POST", body: { ...payload, location_id: p.id } });
    bookById.set(made.id, made);
    slot.item_id = made.id;
    return made;
  }

  body.addEventListener("change", async (e) => {
    const t = e.target;
    try {
      if (t.id === "setup-place") {
        await save({ place: t.value, step: "rows", status: "started" });
        return drawRows();
      }
      if (t.dataset.rowphoto) {
        const file = t.files?.[0];
        if (!file) return;
        toast("Saving the photo...");
        const jpeg = await photoToJpeg(file, 2576);
        await api("/api/setup/photo", { method: "POST", body: { kind: "row", location_id: currentPlace().id, row_no: Number(t.dataset.rowphoto), jpeg } });
        await drawRows();
        return;
      }
      if (t.dataset.rowname) {
        const n = Number(t.dataset.rowname);
        const p = currentPlace();
        const saved = await api(`/api/setup/rows/${encodeURIComponent(p.id)}/${n}`, { method: "PUT", body: { name: t.value } });
        const i = s.rows.findIndex((r) => r.location_id === p.id && r.row_no === n);
        if (i >= 0) s.rows[i] = saved; else s.rows.push(saved);
        return;
      }
      if (t.dataset.slotTitle || t.dataset.slotAuthor) {
        const n = rowNoOf(t);
        const slot = rowSlots(n).find((x) => x.pos === Number(t.dataset.slotTitle || t.dataset.slotAuthor));
        if (slot) {
          if (t.dataset.slotTitle) slot.title = t.value.trim();
          else slot.author = t.value.trim();
        }
      }
    } catch (err) {
      toast(err.message);
    }
  });

  body.addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t || s.busy || view.hidden || s.step !== "rows") return;
    const n = rowNoOf(t);
    const slots = n ? rowSlots(n) : [];
    const slot = (attr) => slots.find((x) => x.pos === posOf(t, attr));
    s.busy = true;
    try {
      if (t.dataset.read) {
        t.disabled = true;
        t.textContent = "Reading the spines...";
        const p = currentPlace();
        const r = await api(`/api/setup/rows/${encodeURIComponent(p.id)}/${n}/read`, { method: "POST" });
        await loadRows();
        await booksFor(r.slots.map((x) => x.item_id));
        return drawRows();
      }
      if (t.dataset.scanrow) {
        toast(`Shelf scan opens next. Pick ${currentPlace().name} and ${currentPlace().shelf_word || "Row"} ${n}, then scan left to right.`);
        await save({ step: "rows", status: "started" });
        view.hidden = true;
        waitingForShelf = true;
        const { openShelf } = await import("./shelf.js");
        await openShelf();
        return;
      }
      if (t.dataset.unmatch) {
        const sl = slot("unmatch");
        sl.item_id = null;
        await saveRowSlots(n, slots);
        return drawRows();
      }
      if (t.dataset.find) {
        const sl = slot("find");
        const box = body.querySelector(`[data-row="${n}"] [data-results="${sl.pos}"]`);
        if (!sl.title && !sl.author) { toast("Type the title or the author first."); return; }
        box.innerHTML = `<p class="muted">Looking...</p>`;
        const q = new URLSearchParams();
        if (sl.title) q.set("title", sl.title);
        if (sl.author) q.set("author", sl.author);
        const found = await api(`/api/search?${q}`);
        const list = (found.results || []).slice(0, 5);
        box.innerHTML = list.length
          ? list.map((b, k) => `<button type="button" class="slot-pick" data-pick="${sl.pos}" data-k="${k}">
              ${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="">` : `<span class="slot-cover"></span>`}
              <span><span class="title">${esc(b.title)}</span><span class="muted">${esc(authorsOf(b))}</span></span></button>`).join("")
          : `<p class="muted">Nothing found. Add as typed keeps what you wrote.</p>`;
        box._found = list;
        return;
      }
      if (t.dataset.pick) {
        const sl = slots.find((x) => x.pos === Number(t.dataset.pick));
        const box = t.closest("[data-results]");
        await addFromSlot(n, sl, box._found[Number(t.dataset.k)]);
        await saveRowSlots(n, slots);
        return drawRows();
      }
      if (t.dataset.addas) {
        const sl = slot("addas");
        await addFromSlot(n, sl, null);
        await saveRowSlots(n, slots);
        return drawRows();
      }
      if (t.dataset.mine) {
        const sl = slot("mine");
        // Searches her library with what's typed in the placeholder's boxes.
        const words = [sl.title, sl.author].filter(Boolean).join(" ");
        if (!words) { toast("Type a few words of the title or author first."); return; }
        const found = await api(`/api/books?q=${encodeURIComponent(words)}`);
        const list = (Array.isArray(found) ? found : []).slice(0, 8);
        const box = body.querySelector(`[data-row="${n}"] [data-results="${sl.pos}"]`);
        box.innerHTML = list.length
          ? list.map((b) => `<button type="button" class="slot-pick" data-own="${sl.pos}" data-id="${esc(b.id)}">
              ${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="">` : `<span class="slot-cover"></span>`}
              <span><span class="title">${esc(b.title)}</span><span class="muted">${esc(authorsOf(b))}</span></span></button>`).join("")
          : `<p class="muted">No book in your library matches that.</p>`;
        for (const b of list) bookById.set(b.id, b);
        return;
      }
      if (t.dataset.own) {
        const sl = slots.find((x) => x.pos === Number(t.dataset.own));
        if (slots.some((x) => x.item_id === t.dataset.id)) { toast("That book is already in another spot on this shelf."); return; }
        sl.item_id = t.dataset.id;
        await saveRowSlots(n, slots);
        return drawRows();
      }
      if (t.dataset.addall) {
        const waiting = slots.filter((x) => !x.item_id && x.title);
        t.disabled = true;
        let added = 0;
        for (const sl of waiting) {
          t.textContent = `Adding ${added + 1} of ${waiting.length}...`;
          await addFromSlot(n, sl, null);
          added++;
        }
        await saveRowSlots(n, slots);
        const left = slots.filter((x) => !x.item_id).length;
        toast(`Added ${plural(added, "book", "books")}.${left ? ` ${plural(left, "spine", "spines")} couldn't be read; type the title to add ${left === 1 ? "it" : "them"}.` : ""} Covers can be picked later in Settings, Covers.`);
        return drawRows();
      }
      if (t.dataset.saverow) {
        await saveRowSlots(n, slots, { spots: true });
        const c = rowCounts(slots);
        toast(`Saved. ${plural(c.matched, "book has", "books have")} its spot${c.waiting ? `; ${c.waiting} still waiting` : ""}.`);
        await reloadSettings();
        return drawRows();
      }
    } catch (err) {
      toast(err.message);
      if (t.dataset.read) drawRows();
    } finally {
      s.busy = false;
    }
  });
  let waitingForShelf = false;
  new MutationObserver(() => {
    if (waitingForShelf && $("#shelf-view").hidden) {
      waitingForShelf = false;
      openSetup("rows");
    }
  }).observe($("#shelf-view"), { attributes: true, attributeFilter: ["hidden"] });

  // ---------- step: books not on a shelf ----------

  async function drawUnplaced() {
    const list = await api("/api/setup/unplaced");
    const places = getSettings().locations;
    if (!list.length) {
      body.innerHTML = `<p>Every book in your library has a spot on a shelf. Nice.</p>`;
      return;
    }
    body.innerHTML = `
      <p>${plural(list.length, "book in your library isn't", "books in your library aren't")} on any shelf photo yet. Some may be lent out, in a box, or on a shelf you haven't photographed.</p>
      <p class="muted setup-note">Give one a place here, or leave it for later. Remove moves a book you no longer have to Recently removed, where you can bring it back.</p>
      <ul class="unplaced">${list.slice(0, 200).map((b) => `<li data-unplaced="${esc(b.id)}">
        ${b.cover_url ? `<img src="${esc(b.cover_url)}" alt="">` : `<span class="slot-cover"></span>`}
        <span class="unplaced-text"><span class="title">${esc(b.title)}</span><span class="muted">${esc(authorsOf(b))}</span></span>
        <select aria-label="Bookcase"><option value="">Bookcase...</option>${places.map((p) => `<option value="${esc(p.id)}" ${p.id === b.location_id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
        <input type="number" min="1" max="30" inputmode="numeric" placeholder="Row" aria-label="Row">
        <button type="button" data-place="${esc(b.id)}">Place</button>
        <button type="button" class="ghost" data-gone="${esc(b.id)}">Remove</button>
      </li>`).join("")}</ul>
      ${list.length > 200 ? `<p class="muted">Showing the first 200. The rest show after you place these.</p>` : ""}`;
  }
  body.addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t || s.step !== "unplaced") return;
    const li = t.closest("[data-unplaced]");
    try {
      if (t.dataset.place) {
        const loc = li.querySelector("select").value;
        const row = Number(li.querySelector("input").value) || null;
        if (!loc) { toast("Pick a bookcase first."); return; }
        await api("/api/books/spots", { method: "POST", body: { items: [{ id: t.dataset.place, location_id: loc, shelf_row: row, shelf_pos: null }] } });
        li.remove();
      } else if (t.dataset.gone) {
        await api(`/api/books/${t.dataset.gone}`, { method: "DELETE" });
        li.remove();
        toast("Moved to Recently removed.");
      }
    } catch (err) {
      toast(err.message);
    }
  });

  // ---------- step: collections ----------
  // The series already in her library were set up as Collections for her. She
  // looks each one over here, and any series she brought in during setup is
  // offered as a new one. Everything here is the same as the Collections tab.

  async function drawSets() {
    if (!sets) { body.innerHTML = `<p>Collections open from the Collections tab.</p>`; return; }
    const { sets: list, suggested } = await sets.load();
    const waiting = list.filter((x) => x.checked === false).length;
    body.innerHTML = `
      <p>A Collection is a shelf for a series you're collecting: every book in it, in order, with the ones you have filled in. The series already in your library are set up for you.</p>
      <p class="muted setup-note">${waiting ? `${plural(waiting, "list is", "lists are")} waiting for you to check. ` : ""}Looks right keeps a list as it is. Edit lets you add, take out or fix books, or remove the Collection. Your books stay in your library either way.</p>
      ${list.length ? `<ul class="setup-sets">${list.map((x) => `<li data-set-row="${esc(x.id)}">
        <span class="setup-set-text"><span class="title">${esc(x.name)}</span><span class="muted">${x.author ? `${esc(x.author)}, ` : ""}you have ${x.have} of ${x.of}</span></span>
        ${x.checked === false ? `<button type="button" data-set-ok="${esc(x.id)}">Looks right</button>` : `<span class="setup-good">Checked</span>`}
        <button type="button" class="ghost" data-set-edit="${esc(x.id)}">Edit</button>
      </li>`).join("")}</ul>` : `<p>No Collections yet.</p>`}
      ${suggested.length ? `<h3>More series in your library</h3>
        <p class="muted">You have three or more books by these authors that aren't in a Collection. Tap one to start it.</p>
        <div class="sets-chips">${suggested.map((x, i) => `<button type="button" class="chip" data-set-new="${i}">${esc(x.author)} <span class="muted">${x.count} books</span></button>`).join("")}</div>` : ""}
      <div class="setup-row-actions"><button type="button" class="ghost" data-set-new="">New Collection</button></div>`;
  }
  body.addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t || s.step !== "sets" || !sets) return;
    if (t.dataset.setOk) await sets.check(t.dataset.setOk);
    else if (t.dataset.setEdit) sets.edit(t.dataset.setEdit);
    else if (t.dataset.setNew !== undefined) sets.create(t.dataset.setNew === "" ? null : Number(t.dataset.setNew));
  });
  // After she saves, checks or removes one, the step shows it.
  sets?.subscribe(() => { if (!view.hidden && s.step === "sets") drawSets().catch((err) => toast(err.message)); });

  // ---------- step: TBR ----------

  async function drawTbr() {
    body.innerHTML = `
      <p>TBR is your list of books to read next. Make it the one place you keep them: the ones saved in Goodreads, an Amazon list, a note on your phone or a screenshot from a friend.</p>
      <ul class="setup-tips">
        <li>Add each one by title, author or barcode. It's saved with links to buy it.</li>
        <li>Give each a priority, and a note like who recommended it.</li>
        <li>When you buy one, tap Bought it and it moves into your library.</li>
      </ul>
      <div class="setup-row-actions"><button type="button" class="primary" id="setup-tbr-add">Add a book to TBR</button></div>
      <p class="muted" id="setup-tbr-count"></p>`;
    try {
      const tbr = await api("/api/books?list=wish");
      const total = Array.isArray(tbr) ? tbr.length : NaN;
      if (Number.isFinite(total)) $("#setup-tbr-count").textContent = `${plural(total, "book", "books")} on your TBR so far.`;
    } catch { /* the count is a nicety */ }
  }
  body.addEventListener("click", (e) => {
    if (e.target.id === "setup-tbr-add") openAdd("", { list: "wish" });
  });

  // ---------- step: install ----------

  const STEPS_BY_DEVICE = {
    iphone: { name: "iPhone", steps: [
      "Open the app in Safari.",
      "Tap the Share button (the square with an arrow). If you don't see it, tap the three dots first.",
      "Scroll down and tap Add to Home Screen.",
      "Leave Open as Web App on, and tap Add.",
      "From now on, open Library from your Home Screen. You'll sign in once there.",
    ] },
    ipad: { name: "iPad", steps: [
      "Open the app in Safari.",
      "Tap the Share button (the square with an arrow) at the top.",
      "Tap Add to Home Screen.",
      "Leave Open as Web App on, and tap Add.",
      "Open Library from the Home Screen. You'll sign in once there.",
    ] },
    mac: { name: "Mac", steps: [
      "Open the app in Safari.",
      "In the menu bar, choose File, then Add to Dock.",
      "Click Add. Library is now in your Dock and your Applications folder.",
      "It keeps its own sign-in, so you'll sign in once the first time you open it.",
    ] },
    chrome: { name: "Chrome on a computer", steps: [
      "Open the app in Chrome.",
      "Click the three dots at the top right, then Cast, save, and share, then Install page as app.",
      "Click Install. Library opens in its own window from now on.",
    ] },
    edge: { name: "Microsoft Edge", steps: [
      "Open the app in Edge.",
      "Click the three dots, then More tools, then Apps, then Install this site as an app.",
      "Click Install.",
    ] },
    android: { name: "Android phone", steps: [
      "Open the app in Chrome.",
      "Tap the three dots, then Add to Home screen, then Install.",
    ] },
  };

  async function drawInstall() {
    const kind = deviceKind(navigator.userAgent, navigator.maxTouchPoints || 0);
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
    const others = Object.keys(STEPS_BY_DEVICE).filter((k) => k !== kind && k !== "android" && k !== "edge");
    const list = (k) => `<ol class="setup-steps">${STEPS_BY_DEVICE[k].steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`;
    body.innerHTML = `
      ${standalone ? `<p class="setup-good">You're using the app from your Home Screen already on this ${esc(STEPS_BY_DEVICE[kind].name)}.</p>` : `<h3>On this ${esc(STEPS_BY_DEVICE[kind].name)}</h3>${list(kind)}`}
      <p>Do the same on your other devices. Your library is the same everywhere.</p>
      ${others.map((k) => `<details class="setup-other"><summary>${esc(STEPS_BY_DEVICE[k].name)}</summary>${list(k)}</details>`).join("")}
      <h3>When there's something new</h3>
      <p>When a new version of the app is ready, a bar at the top says so. Tap Restart and it opens with the new version. Nothing in your library changes.</p>`;
  }

  const STEP_DRAW = { libib: drawLibib, cases: drawCases, rows: drawRows, unplaced: drawUnplaced, sets: drawSets, tbr: drawTbr, install: drawInstall };

  // ---------- from outside ----------

  return {
    // When the app opens: the welcome, or the offer to pick up again.
    async atOpen({ hub = false } = {}) {
      try {
        const r = await api("/api/setup");
        s.state = r.state;
        s.reader = r.reader;
      } catch {
        return; // no setup tables yet (migration not run), or offline: the app still opens
      }
      const what = openingFor(s.state, { hub });
      if (what) showWelcome(what);
    },
    // After the tour: offer setup, or just close if setup is done.
    async afterTour() {
      await save({ tour_done: true });
      if (s.state?.status !== "done") showWelcome(s.state?.status === "started" ? "resume" : "after-tour");
    },
    // Settings > Set up my library.
    async openFromSettings() {
      if (!s.state) {
        try { s.state = (await api("/api/setup")).state; } catch (err) { toast(err.message); return; }
      }
      await openSetup(s.state.status === "started" && SETUP_STEPS.includes(s.state.step) ? s.state.step : "libib");
    },
    get on() { return !view.hidden; },
  };
}
