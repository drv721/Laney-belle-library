import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { matchSet, byAuthor, ownWords, cleanSet, suggestFrom, draftRequest, draftPrompt, DRAFT_SCHEMA, MAX_TITLES } from "../src/sets.js";

const OZ = ["The Wonderful Wizard of Oz", "The Marvelous Land of Oz", "Ozma of Oz", "Dorothy and the Wizard in Oz", "The Road to Oz", "The Emerald City of Oz", "The Patchwork Girl of Oz", "Tik-Tok of Oz", "The Scarecrow of Oz", "Rinkitink in Oz", "The Lost Princess of Oz", "The Tin Woodman of Oz", "The Magic of Oz", "Glinda of Oz"];
const a = (...n) => JSON.stringify(n);

test("matchSet finds her Oz books, spelling slips included, and nothing by other writers", () => {
  const books = [
    { item_id: "1", title: "The Wonderful Wizard of Oz", authors: a("Frank L. Baum") },
    { item_id: "2", title: "The Wizard of Oz, Leatherbound Classics", authors: a("L FRANK BAUM") },
    { item_id: "3", title: "Til Tok of Oz", authors: a("Frank L. Baum") },
    { item_id: "4", title: "The Tin Woodsman of Oz", authors: a("Frank L. Baum") },
    { item_id: "5", title: "The Tin Woodman of Oz", authors: a("Frank L. Baum") },
    { item_id: "6", title: "The Road to Oz", authors: a("Frank L. Baum") },
    { item_id: "7", title: "The Wonder City of Oz", authors: a("John R. Neill") },
    { item_id: "8", title: "Out of Oz", authors: a("Gregory Maguire") },
  ];
  const got = matchSet(OZ, "L. Frank Baum", books);
  assert.deepEqual(got.filter((b) => b.have).map((b) => b.title), ["The Wonderful Wizard of Oz", "The Road to Oz", "Tik-Tok of Oz", "The Tin Woodman of Oz"]);
  assert.equal(got.length, 14);
  const ids = got.filter((b) => b.have).map((b) => b.item_id);
  assert.equal(new Set(ids).size, ids.length, "each copy counted once");
});

test("matchSet keeps look-alike titles in the same series apart", () => {
  const books = [{ item_id: "1", title: "Glinda of Oz", authors: a("L. Frank Baum") }];
  const got = matchSet(OZ, "L. Frank Baum", books);
  assert.deepEqual(got.filter((b) => b.have).map((b) => b.title), ["Glinda of Oz"]);
});

test("matchSet without an author needs a close title", () => {
  const books = [{ item_id: "1", title: "The Lion, the Witch and the Wardrobe", authors: a("C.S. Lewis") }, { item_id: "2", title: "The Horse", authors: "[]" }];
  const got = matchSet(["The Lion, the Witch and the Wardrobe", "The Horse and His Boy"], "", books);
  assert.deepEqual(got.map((b) => b.have), [true, false]);
});

test("cleanSet tidies a list and refuses an empty or oversized one", () => {
  assert.deepEqual(cleanSet({ name: "  Narnia ", author: " C.S. Lewis ", titles: [" The Magician's  Nephew", "", "The Last Battle"] }).set,
    { name: "Narnia", author: "C.S. Lewis", titles: ["The Magician's Nephew", "The Last Battle"] });
  assert.ok(cleanSet({ name: "", titles: ["x"] }).error);
  assert.ok(cleanSet({ name: "x", titles: [] }).error);
  assert.ok(cleanSet({ name: "x", titles: Array(MAX_TITLES + 1).fill("t") }).error);
  assert.equal(cleanSet({ name: "x", author: "", titles: ["t"] }).set.author, null);
});

test("suggestFrom offers authors with three or more books and skips ones with a Collection", () => {
  const books = [
    ...["A", "B", "C"].map((t) => ({ title: t, authors: a("C.S. Lewis") })),
    ...["D", "E", "F", "G"].map((t) => ({ title: t, authors: a("Frank L. Baum") })),
    ...["H", "I"].map((t) => ({ title: t, authors: a("Leigh Bardugo") })),
    { title: "J", authors: "[]" },
  ];
  const s = suggestFrom(books, [{ author: "L. Frank Baum" }]);
  assert.deepEqual(s.map((x) => [x.author, x.count]), [["C.S. Lewis", 3]]);
});

test("draftRequest asks for the list as JSON, by OpenRouter without the Anthropic-only settings", () => {
  const or = draftRequest("openrouter", { name: "Narnia", author: "C.S. Lewis", owned: [] });
  assert.equal(or.model, "anthropic/claude-opus-5.6");
  assert.deepEqual(or.output_config.format.schema, DRAFT_SCHEMA);
  assert.equal(or.betas, undefined);
  const an = draftRequest("anthropic", { name: "Narnia", author: "", owned: [] });
  assert.equal(an.model, "claude-opus-5-6");
  assert.equal(an.output_config.effort, "low");
  assert.ok(draftPrompt({ name: "", author: "Eoin Colfer", owned: ["Artemis Fowl"] }).includes("- Artemis Fowl"));
});

test("byAuthor takes a dropped name but not a shared one", () => {
  assert.equal(byAuthor(["Ruth Plumly"], "Ruth Plumly Thompson"), true);
  assert.equal(byAuthor(["L. Frank. Baum"], "L. Frank Baum"), true);
  assert.equal(byAuthor(["Henry James"], "Christina Henry"), false);
});

test("a copy has to carry the title's own words, not just the series' ('The Wizard of Oz' isn't 'Ozma of Oz')", () => {
  assert.deepEqual(ownWords(["Ozma of Oz", "The Road to Oz", "Glinda of Oz"]), [["ozma"], ["road"], ["glinda"]]);
  const books = [
    { item_id: "1", title: "The Wonderful Wizard of Oz", authors: a("L. Frank Baum") },
    { item_id: "2", title: "The Wizard of Oz", authors: a("L. Frank Baum") },
  ];
  assert.deepEqual(matchSet(OZ, "L. Frank Baum", books).filter((b) => b.have).map((b) => b.title), ["The Wonderful Wizard of Oz"]);
});

test("a copy taken by one title moves when another title has nothing else", () => {
  const books = [
    { item_id: "1", title: "Artemis Fowl (new cover)", authors: a("Eoin Colfer") },
    { item_id: "2", title: "Artemis Fowl: The Arctic Incident (Book 2)", authors: a("Eoin Colfer") },
  ];
  const got = matchSet(["Artemis Fowl", "The Arctic Incident"], "Eoin Colfer", books);
  assert.deepEqual(got.map((b) => b.item_id), ["1", "2"]);
});

test("the pre-built Collections are her series, waiting for her to check, with no repeats", () => {
  const sql = fs.readFileSync(new URL("../migrations/0009_prebuilt_collections.sql", import.meta.url), "utf8");
  assert.match(sql, /ADD COLUMN checked INTEGER NOT NULL DEFAULT 1/);
  const rows = [...sql.matchAll(/VALUES \('([^']+)', '((?:[^']|'')+)', (NULL|'(?:[^']|'')+'), '((?:[^']|'')+)', 0,/g)];
  assert.equal(rows.length, 15);
  assert.equal(new Set(rows.map((r) => r[1])).size, 15);
  for (const r of rows) {
    const titles = JSON.parse(r[4].replace(/''/g, "'"));
    assert.ok(titles.length >= 2, r[2]);
    assert.equal(new Set(titles).size, titles.length, r[2]);
  }
  assert.ok(!/\u2014/.test(sql));
});
