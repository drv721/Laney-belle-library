import test from "node:test";
import assert from "node:assert/strict";
import { coverRow, ozShelf, spineName } from "../public/glance.js";

test("coverRow shows newest additions once she has some, else covers from her shelves", () => {
  const shelf = [{ title: "Rebecca", cover_url: "https://x/1.jpg" }];
  assert.deepEqual(coverRow({ recent: [], shelf_covers: shelf }), { heading: "From your shelves", books: shelf });
  const recent = [{ title: "Ozma of Oz", cover_url: null }];
  assert.deepEqual(coverRow({ recent, shelf_covers: shelf }), { heading: "Newest additions", books: recent });
});

test("ozShelf keeps all 14 in order and marks the ones she has", () => {
  const all = ["The Wonderful Wizard of Oz", "The Marvelous Land of Oz", "Ozma of Oz"];
  assert.deepEqual(ozShelf({ all, titles: ["Ozma of Oz"] }).map((b) => b.have), [false, false, true]);
  assert.deepEqual(ozShelf(undefined), []);
});

test("spineName shortens titles to fit a spine", () => {
  assert.equal(spineName("The Wonderful Wizard of Oz"), "Wonderful Wizard");
  assert.equal(spineName("Rinkitink in Oz"), "Rinkitink");
  assert.equal(spineName("Ozma of Oz"), "Ozma");
});
