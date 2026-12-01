import test from "node:test";
import assert from "node:assert/strict";
import { needCovers, normTitle, sameBook, fillCovers, undoCovers } from "../public/coverfill.js";

const item = (id, book_id, extra = {}) => ({ id, book_id, title: `Book ${id}`, authors: ["Ann Author"], isbn13: "", cover_url: null, ...extra });

test("needCovers keeps one entry per book with no cover", () => {
  const list = needCovers([item("a", "b1"), item("b", "b1"), item("c", "b2", { cover_url: "x" }), item("d", "b3")]);
  assert.deepEqual(list.map((b) => b.item_id), ["a", "d"]);
});

test("normTitle drops subtitles, articles, accents and punctuation", () => {
  assert.equal(normTitle("The Hobbit: or There and Back Again"), "hobbit");
  assert.equal(normTitle("Hobbit"), "hobbit");
  assert.equal(normTitle("Pride & Prejudice (Penguin Classics)"), "pride and prejudice");
  assert.equal(normTitle("Les Misérables"), "les miserables");
});

test("sameBook needs the title and an author's surname to match", () => {
  const book = { title: "The Hobbit", authors: ["J.R.R. Tolkien"] };
  const cover = "https://covers.openlibrary.org/b/id/1-M.jpg";
  assert.equal(sameBook(book, { title: "Hobbit", authors: ["Tolkien, J. R. R."], cover_url: cover }), true);
  assert.equal(sameBook(book, { title: "Hobbit", authors: ["Someone Else"], cover_url: cover }), false);
  assert.equal(sameBook(book, { title: "The Silmarillion", authors: ["J. R. R. Tolkien"], cover_url: cover }), false);
  assert.equal(sameBook(book, { title: "Hobbit", authors: ["J. R. R. Tolkien"], cover_url: null }), false);
  assert.equal(sameBook({ title: "The Hobbit", authors: [] }, { title: "Hobbit", authors: ["Tolkien"], cover_url: cover }), false);
});

function fakeApi({ covers = {}, search = {}, failCovers = false } = {}) {
  const calls = [];
  const api = async (path, opts) => {
    calls.push([path, opts?.body]);
    if (path.startsWith("/api/covers")) {
      if (failCovers) throw new Error("Open Library is down");
      return covers;
    }
    if (path.startsWith("/api/search")) return { results: search[new URLSearchParams(path.split("?")[1]).get("title")] || [] };
    return {};
  };
  return { api, calls };
}

test("fillCovers tries ISBN first, then title and author, and reports what's left", async () => {
  const A = "9780000000001";
  const { api, calls } = fakeApi({
    covers: { [A]: "https://covers.openlibrary.org/b/id/11-M.jpg" },
    search: { "Book c": [{ title: "Book C", authors: ["Ann Author"], cover_url: "https://covers.openlibrary.org/b/id/22-M.jpg" }] },
  });
  const items = [item("a", "b1", { isbn13: A }), item("c", "b2"), item("d", "b3"), item("e", "b4", { authors: [] })];
  const sleeps = [];
  const r = await fillCovers({ api, items, sleep: async (ms) => sleeps.push(ms) });
  assert.deepEqual(r.found, [
    { item_id: "a", title: "Book a", how: "isbn" },
    { item_id: "c", title: "Book c", how: "title" },
  ]);
  assert.deepEqual(r.missing, ["Book d", "Book e"]);
  assert.equal(r.failed, 0);
  assert.deepEqual(calls.filter(([p]) => p.startsWith("/api/books/")), [
    ["/api/books/a", { cover_url: "https://covers.openlibrary.org/b/id/11-M.jpg" }],
    ["/api/books/c", { cover_url: "https://covers.openlibrary.org/b/id/22-M.jpg" }],
  ]);
  // One pause per Open Library call: one ISBN batch and two title searches (e has no author, so no call).
  assert.equal(sleeps.length, 3);
});

test("ISBNs go 25 to a call", async () => {
  const { api, calls } = fakeApi();
  const items = Array.from({ length: 30 }, (_, i) => item(`i${i}`, `b${i}`, { isbn13: String(9780000000000 + i) }));
  await fillCovers({ api, items, sleep: async () => {} });
  const batches = calls.filter(([p]) => p.startsWith("/api/covers")).map(([p]) => p.split("=")[1].split(",").length);
  assert.deepEqual(batches, [25, 5]);
});

test("a failed batch is counted, and a stop ends the run early", async () => {
  const { api } = fakeApi({ failCovers: true });
  const r = await fillCovers({ api, items: [item("a", "b1", { isbn13: "9780000000001" })], sleep: async () => {} });
  assert.equal(r.failed, 1);
  assert.deepEqual(r.missing, []); // never answered, so not called missing
  let n = 0;
  const { api: api2, calls } = fakeApi();
  const r2 = await fillCovers({ api: api2, items: [item("a", "b1"), item("b", "b2"), item("c", "b3")], sleep: async () => {}, stopped: () => n++ >= 1 });
  assert.equal(r2.stoppedEarly, true);
  assert.equal(calls.filter(([p]) => p.startsWith("/api/search")).length, 1);
});

test("undoCovers clears the covers it found", async () => {
  const { api, calls } = fakeApi();
  await undoCovers(api, [{ item_id: "a" }, { item_id: "c" }]);
  assert.deepEqual(calls, [["/api/books/a", { cover_url: null }], ["/api/books/c", { cover_url: null }]]);
});
