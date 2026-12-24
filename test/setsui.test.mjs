import test from "node:test";
import assert from "node:assert/strict";
import { setHtml, suggestHtml, linesOf, spineLabel, checkHtml } from "../public/sets.js";

test("linesOf turns the textarea into a clean list", () => {
  assert.deepEqual(linesOf(" Ozma of Oz \n\n The Road to Oz\r\n"), ["Ozma of Oz", "The Road to Oz"]);
});

test("setHtml marks what she has, lets a missing book be wanted, and escapes", () => {
  const html = setHtml({ id: "s1", name: "Narnia & more", author: "C.S. Lewis", have: 1, of: 2,
    books: [{ title: "The Last Battle", have: true, item_id: "i1" }, { title: "The Silver Chair", have: false, item_id: null }] });
  assert.ok(html.includes("Narnia &amp; more") && html.includes("1 of 2"));
  assert.ok(html.includes('data-open="i1"') && html.includes('data-want="1"'));
  assert.ok(html.includes(">Last Battle<"));
  assert.equal(spineLabel("An Echo"), "Echo");
});

test("suggestHtml offers each author as a chip, or nothing", () => {
  assert.equal(suggestHtml([]), "");
  assert.ok(suggestHtml([{ author: "C.S. Lewis", count: 7 }]).includes("7 books"));
});

test("a pre-built Collection asks her to check it; a checked one doesn't", () => {
  const base = { id: "set-grisha", name: "The Grisha Trilogy", author: "Leigh Bardugo", have: 1, of: 1, books: [{ title: "Shadow and Bone", have: true, item_id: "i1" }] };
  assert.match(setHtml({ ...base, checked: false }), /data-check="set-grisha"[^>]*>Looks right/);
  assert.doesNotMatch(setHtml({ ...base, checked: true }), /set-check/);
  assert.doesNotMatch(checkHtml(base), /\u2014/);
});
