// Collections: series she's collecting, each as a shelf of its books in order.
// The ones she has are filled in; one she doesn't have opens a small ask to put
// it on her TBR. A new Collection's list can be drafted for her, and she checks
// and edits it before saving.

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// "The" comes off a spine so the short name fits.
export const spineLabel = (title) => String(title).replace(/^(The|A|An) /, "");

// The textarea's lines, as a list.
export const linesOf = (text) => String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

export function setHtml(set) {
  const spines = set.books.map((b, i) => `<li class="set-spine${b.have ? " have" : ""}">
      <button type="button" ${b.have ? `data-open="${esc(b.item_id)}"` : `data-want="${i}"`} title="${esc(b.title)}"
        aria-label="${esc(b.title)}${b.have ? ", you have it" : ", you don't have it yet"}"><span>${esc(spineLabel(b.title))}</span></button>
    </li>`).join("");
  return `<section class="set" data-set="${esc(set.id)}">
    <div class="set-head">
      <h3>${esc(set.name)}</h3>
      <span class="set-count">${set.have} of ${set.of}</span>
      <button type="button" class="ghost set-edit" data-edit="${esc(set.id)}">Edit</button>
    </div>
    ${set.author ? `<p class="muted set-author">${esc(set.author)}</p>` : ""}
    ${set.checked === false ? checkHtml(set) : ""}
    <ol class="set-shelf">${spines}</ol>
  </section>`;
}

// A Collection the app made from her books waits for her to look it over.
export function checkHtml(set) {
  return `<p class="set-check">Made from the books you have. Check the list, then tap Looks right.
    <button type="button" class="set-check-ok" data-check="${esc(set.id)}">Looks right</button></p>`;
}

export function suggestHtml(list) {
  if (!list.length) return "";
  return `<h3 class="sets-suggest-h">Series in your library</h3>
    <p class="muted">You have three or more books by these authors. Tap one to start a Collection.</p>
    <div class="sets-chips">${list.map((s, i) => `<button type="button" class="chip" data-suggest="${i}">${esc(s.author)} <span class="muted">${s.count} books</span></button>`).join("")}</div>`;
}

export function wireSets({ api, toast, openBook, onChange = () => {} }) {
  const listeners = new Set([onChange]);
  const changed = () => listeners.forEach((fn) => fn());
  let sets = [];
  let suggested = [];
  let editing = null; // the Collection being edited, or null for a new one
  let owned = [];     // titles she has by the suggested author, as hints for the draft
  let wanted = null;  // { set, book } for the TBR ask

  async function render() {
    $("#sets-list").innerHTML = `<p class="muted">Loading your Collections...</p>`;
    try {
      [sets, suggested] = await Promise.all([api("/api/sets"), api("/api/sets/suggestions")]);
      $("#sets-list").innerHTML = sets.length ? sets.map(setHtml).join("") : `<p class="empty">No Collections yet. Tap New Collection to start one.</p>`;
      $("#sets-suggest").innerHTML = suggestHtml(suggested);
    } catch (err) {
      $("#sets-list").innerHTML = `<p class="flag">${esc(err.message)}</p>`;
    }
  }

  function openEditor(set = null, hint = null) {
    editing = set;
    owned = hint?.titles ?? [];
    $("#set-heading").textContent = set ? "Edit Collection" : "New Collection";
    $("#set-name").value = set?.name ?? "";
    $("#set-author").value = set?.author ?? hint?.author ?? "";
    $("#set-titles").value = set ? set.books.map((b) => b.title).join("\n") : "";
    $("#set-draft-note").textContent = "";
    $("#set-error").hidden = true;
    $("#set-remove").hidden = !set;
    $("#set-dialog").showModal();
    if (hint) draft();
  }

  async function draft() {
    const name = $("#set-name").value.trim();
    const author = $("#set-author").value.trim();
    if (!name && !author) {
      $("#set-draft-note").textContent = "Type a series name or an author first.";
      return;
    }
    $("#set-draft").disabled = true;
    $("#set-draft-note").textContent = "Drafting the list...";
    try {
      const d = await api("/api/sets/draft", { method: "POST", body: { name, author, owned } });
      if (!$("#set-name").value.trim()) $("#set-name").value = d.name;
      if (!$("#set-author").value.trim()) $("#set-author").value = d.author;
      $("#set-titles").value = d.titles.join("\n");
      $("#set-draft-note").textContent = `${d.titles.length} books drafted. Check them, then Save.`;
    } catch (err) {
      $("#set-draft-note").textContent = err.message;
    } finally {
      $("#set-draft").disabled = false;
    }
  }

  async function save(e) {
    e.preventDefault();
    const body = { name: $("#set-name").value, author: $("#set-author").value, titles: linesOf($("#set-titles").value) };
    $("#set-error").hidden = true;
    try {
      if (editing) await api(`/api/sets/${editing.id}`, { method: "PUT", body });
      else await api("/api/sets", { method: "POST", body });
      $("#set-dialog").close();
      toast(editing ? "Collection saved." : "Collection added.");
      if (!$("#sets-view").hidden) await render();
      changed();
    } catch (err) {
      $("#set-error").textContent = err.message;
      $("#set-error").hidden = false;
    }
  }

  async function check(id) {
    try {
      await api(`/api/sets/${id}/check`, { method: "POST" });
      if (!$("#sets-view").hidden) await render();
      changed();
    } catch (err) {
      toast(err.message);
    }
  }

  async function remove() {
    if (!editing) return;
    const gone = editing;
    try {
      await api(`/api/sets/${gone.id}`, { method: "DELETE" });
      $("#set-dialog").close();
      toast(`${gone.name} removed. Your books stay in your library.`);
      if (!$("#sets-view").hidden) await render();
      changed();
    } catch (err) {
      $("#set-error").textContent = err.message;
      $("#set-error").hidden = false;
    }
  }

  async function addToTbr() {
    if (!wanted) return;
    const { set, book } = wanted;
    $("#set-tbr-add").disabled = true;
    try {
      await api("/api/books", {
        method: "POST",
        body: { title: book.title, authors: JSON.stringify(set.author ? [set.author] : []), list_code: "wish" },
      });
      $("#set-tbr-dialog").close();
      toast(`${book.title} is on your TBR.`);
      changed();
    } catch (err) {
      toast(err.message);
    } finally {
      $("#set-tbr-add").disabled = false;
    }
  }

  $("#sets-close").addEventListener("click", () => close());
  $("#sets-new").addEventListener("click", () => openEditor());
  $("#set-draft").addEventListener("click", draft);
  $("#set-form").addEventListener("submit", save);
  $("#set-cancel").addEventListener("click", () => $("#set-dialog").close());
  $("#set-remove").addEventListener("click", remove);
  $("#set-tbr-cancel").addEventListener("click", () => $("#set-tbr-dialog").close());
  $("#set-tbr-add").addEventListener("click", addToTbr);
  $("#sets-suggest").addEventListener("click", (e) => {
    const b = e.target.closest("[data-suggest]");
    if (b) openEditor(null, suggested[Number(b.dataset.suggest)]);
  });
  $("#sets-list").addEventListener("click", (e) => {
    const ok = e.target.closest("[data-check]");
    if (ok) return check(ok.dataset.check);
    const edit = e.target.closest("[data-edit]");
    if (edit) return openEditor(sets.find((s) => s.id === edit.dataset.edit));
    const open = e.target.closest("[data-open]");
    if (open) return openBook(open.dataset.open);
    const want = e.target.closest("[data-want]");
    if (want) {
      const set = sets.find((s) => s.id === want.closest("[data-set]").dataset.set);
      wanted = { set, book: set.books[Number(want.dataset.want)] };
      $("#set-tbr-title").textContent = `Add ${wanted.book.title} to your TBR?`;
      $("#set-tbr-dialog").showModal();
    }
  });

  function close() {
    $("#sets-view").hidden = true;
    $("#library-view").hidden = false;
  }

  return {
    // For the setup step: the Collections and suggestions, and the same editor.
    async load() {
      [sets, suggested] = await Promise.all([api("/api/sets"), api("/api/sets/suggestions")]);
      return { sets, suggested };
    },
    edit(id) { const set = sets.find((x) => x.id === id); if (set) openEditor(set); },
    create(i = null) { openEditor(null, i === null ? null : suggested[i]); },
    check,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async open() {
      $("#library-view").hidden = true;
      $("#sets-view").hidden = false;
      window.scrollTo?.(0, 0);
      await render();
    },
  };
}
