import test from "node:test";
import assert from "node:assert/strict";
import { needCovers, normTitle, surname } from "../public/coverfill.js";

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

test("surname reads the same however the name is written", () => {
  assert.equal(surname("J.R.R. Tolkien"), "tolkien");
  assert.equal(surname("Tolkien, J. R. R."), "tolkien");
  assert.equal(surname(""), "");
});
