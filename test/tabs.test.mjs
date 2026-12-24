import { test } from "node:test";
import assert from "node:assert/strict";
import { tabState } from "../public/tabs.js";

test("library screen lights Library", () => {
  assert.deepEqual(tabState({ library: true }), { show: true, active: "library" });
});

test("TBR, Bookcases and Stats light their own tab", () => {
  assert.equal(tabState({ tbr: true }).active, "tbr");
  assert.equal(tabState({ sets: true }).active, "sets");
  assert.equal(tabState({ cases: true }).active, "cases");
  assert.equal(tabState({ stats: true }).active, "stats");
});

test("bar hides on the hub and in select mode", () => {
  assert.deepEqual(tabState({ library: true, hub: true }), { show: false, active: "" });
  assert.deepEqual(tabState({ library: true, selecting: true }), { show: false, active: "" });
});

test("bar hides on screens with their own Back (bulk, shelf, import)", () => {
  // those screens hide the library and show none of the tab screens
  assert.deepEqual(tabState({}), { show: false, active: "" });
});
