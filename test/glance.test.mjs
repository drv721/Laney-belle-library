import test from "node:test";
import assert from "node:assert/strict";
import { coverRow, setShelfHtml, spineName } from "../public/glance.js";

test("coverRow shows newest additions once she has some, else covers from her shelves", () => {
  const shelf = [{ title: "Rebecca", cover_url: "https://x/1.jpg" }];
  assert.deepEqual(coverRow({ recent: [], shelf_covers: shelf }), { heading: "From your shelves", books: shelf });
  const recent = [{ title: "Ozma of Oz", cover_url: null }];
  assert.deepEqual(coverRow({ recent, shelf_covers: shelf }), { heading: "Newest additions", books: recent });
});

test("setShelfHtml draws a Collection with the books she has filled in, escaped", () => {
  const html = setShelfHtml({ name: "Oz <1>", have: 1, of: 2, books: [{ title: "Ozma of Oz", have: true }, { title: "The Magic of Oz", have: false }] });
  assert.ok(html.includes("Oz &lt;1&gt;") && html.includes("1 of 2"));
  assert.equal((html.match(/g-spine have/g) || []).length, 1);
  assert.ok(html.includes(">Magic of Oz<"));
});

test("spineName drops a leading article", () => {
  assert.equal(spineName("The Wonderful Wizard of Oz"), "Wonderful Wizard of Oz");
  assert.equal(spineName("A Wrinkle in Time"), "Wrinkle in Time");
  assert.equal(spineName("Ozma of Oz"), "Ozma of Oz");
});
