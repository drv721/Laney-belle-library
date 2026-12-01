import test from "node:test";
import assert from "node:assert/strict";
import { completeBook, workKey } from "../src/covers.js";

const ISBN = "9780980200447";
const data = {
  [`ISBN:${ISBN}`]: {
    title: "Slow reading",
    authors: [{ name: "John Miedema" }],
    publishers: [{ name: "Litwin Books" }],
    publish_date: "2009",
    number_of_pages: 80,
    cover: { medium: "https://covers.openlibrary.org/b/id/5546156-M.jpg" },
  },
};
// From the jscmd=details example on openlibrary.org/dev/docs/api/books.
const details = (extra = {}) => ({
  [`ISBN:${ISBN}`]: { details: { works: [{ key: "/works/OL13694821W" }], ...extra } },
});

// A fake Open Library: answers by which endpoint was asked, and records the order.
function fakeOL(answers) {
  const asked = [];
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    const kind = u.pathname.startsWith("/works/") ? "work" : u.searchParams.get("jscmd");
    asked.push(kind === "work" ? u.pathname : kind);
    const a = answers[kind];
    if (a instanceof Error) return new Response("down", { status: 503 });
    return new Response(JSON.stringify(a ?? {}));
  };
  return asked;
}
const noSleep = { sleep: async () => {} };

test("workKey reads both forms the search docs show, and nothing else", () => {
  assert.equal(workKey("OL27448W"), "OL27448W");
  assert.equal(workKey("/works/OL166894W"), "OL166894W");
  assert.equal(workKey("/books/OL37239326M"), null);
  assert.equal(workKey("../OL1W"), null);
  assert.equal(workKey(undefined), null);
});

test("a typed title and ISBN gets every blank filled, and the edition's description", async () => {
  const asked = fakeOL({ data, details: details({ description: "A study of slow reading." }) });
  const book = { title: "Slow Reading (my copy)", isbn13: ISBN, authors: "[]" };
  const filled = await completeBook({}, book, noSleep);
  assert.deepEqual(asked, ["data", "details"]);
  assert.equal(book.title, "Slow Reading (my copy)"); // what she typed stays
  assert.equal(book.authors, '["John Miedema"]');
  assert.equal(book.publisher, "Litwin Books");
  assert.equal(book.pages, 80);
  assert.equal(book.cover_url, "https://covers.openlibrary.org/b/id/5546156-M.jpg");
  assert.equal(book.description, "A study of slow reading.");
  assert.deepEqual(filled.sort(), ["authors", "cover_url", "description", "pages", "publish_date", "publisher"]);
});

test("nothing she typed is replaced", async () => {
  fakeOL({ data, details: details({ description: "Theirs" }) });
  const book = { title: "T", isbn13: ISBN, authors: '["Her Pick"]', publisher: "Hers", pages: 99, description: "Mine" };
  await completeBook({}, book, noSleep);
  assert.equal(book.authors, '["Her Pick"]');
  assert.equal(book.publisher, "Hers");
  assert.equal(book.pages, 99);
  assert.equal(book.description, "Mine");
});

test("a scanned book that already has its details only asks for the description", async () => {
  const asked = fakeOL({ details: details(), work: { description: { type: "/type/text", value: "From the work." } } });
  const book = { title: "T", isbn13: ISBN, authors: '["A"]', publisher: "P", publish_date: "2009", pages: 80, cover_url: "x" };
  await completeBook({}, book, noSleep);
  assert.deepEqual(asked, ["details", "/works/OL13694821W.json"]);
  assert.equal(book.description, "From the work.");
});

test("a book picked by title, with no ISBN, gets its work's description and nothing else", async () => {
  const asked = fakeOL({ work: { description: "  Plain string.  " } });
  const book = { title: "Dune", authors: '["Frank Herbert"]' };
  const filled = await completeBook({}, book, { ...noSleep, work: "/works/OL893415W" });
  assert.deepEqual(asked, ["/works/OL893415W.json"]);
  assert.equal(book.description, "Plain string.");
  assert.deepEqual(filled, ["description"]);
});

test("no ISBN and no work asks nothing", async () => {
  const asked = fakeOL({});
  const book = { title: "Handwritten", authors: "[]" };
  assert.deepEqual(await completeBook({}, book, noSleep), []);
  assert.deepEqual(asked, []);
});

test("a work description in a shape the docs don't show counts as none", async () => {
  fakeOL({ details: details(), work: { description: { value: 42 } } });
  const book = { title: "T", isbn13: ISBN, authors: '["A"]', publisher: "P", publish_date: "1", pages: 1, cover_url: "x" };
  await completeBook({}, book, noSleep);
  assert.equal(book.description, undefined);
});

test("Open Library being down leaves the blanks and still returns", async () => {
  fakeOL({ data: new Error(), details: new Error() });
  const book = { title: "T", isbn13: ISBN, authors: "[]" };
  const filled = await completeBook({}, book, noSleep);
  assert.deepEqual(filled, []);
  assert.equal(book.authors, "[]");
});

test("calls within one add wait a second between them", async () => {
  fakeOL({ data, details: details(), work: { description: "W" } });
  const waits = [];
  await completeBook({}, { title: "T", isbn13: ISBN, authors: "[]" }, { sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(waits, [1000, 1000]); // data, then details, then the work
});
