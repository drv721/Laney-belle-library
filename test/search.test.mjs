import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { searchClause, searchWords, MAX_WORDS } from "../src/search.js";
import { matchesSearch, fold } from "../public/match.js";
import { countLine } from "../public/tbr.js";

const BOOKS = [
  { id: "1", title: "The Dispossessed", authors: ["Ursula K. Le Guin"], isbn13: "9780061054884", isbn10: "0061054887" },
  { id: "2", title: "A Wizard of Earthsea", authors: ["Ursula K. Le Guin"], isbn13: null, isbn10: null },
  { id: "3", title: "One Hundred Years of Solitude", authors: ["Gabriel García Márquez"], isbn13: "9780060883287", isbn10: null },
  { id: "4", title: "Good Omens", authors: ["Terry Pratchett", "Neil Gaiman"], isbn13: null, isbn10: null },
  { id: "5", title: "100% Wolf", authors: ["Jayne Lyons"], isbn13: null, isbn10: null },
];

function serverSearch(q) {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE books (id TEXT, title TEXT, authors TEXT, isbn13 TEXT, isbn10 TEXT)");
  const ins = db.prepare("INSERT INTO books VALUES (?, ?, ?, ?, ?)");
  for (const b of BOOKS) ins.run(b.id, b.title, JSON.stringify(b.authors), b.isbn13, b.isbn10);
  const { where, binds } = searchClause(q);
  const sql = `SELECT id FROM books b ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id`;
  return db.prepare(sql).all(...binds).map((r) => r.id);
}
const clientSearch = (q) => BOOKS.filter((b) => matchesSearch(b, q)).map((b) => b.id);

test("an author's last name finds every book of theirs", () => {
  assert.deepEqual(serverSearch("le guin"), ["1", "2"]);
  assert.deepEqual(clientSearch("le guin"), ["1", "2"]);
});

test("words match in any order, across title and author", () => {
  for (const q of ["ursula le guin", "guin ursula", "guin dispossessed", "Dispossessed Le Guin"]) {
    assert.ok(serverSearch(q).includes("1"), q);
    assert.ok(clientSearch(q).includes("1"), q);
  }
  assert.deepEqual(serverSearch("guin earthsea"), ["2"]);
  assert.deepEqual(clientSearch("guin earthsea"), ["2"]);
});

test("a second author on the book counts", () => {
  assert.deepEqual(serverSearch("gaiman"), ["4"]);
  assert.deepEqual(clientSearch("gaiman omens"), ["4"]);
});

test("case doesn't matter, and a word that isn't there finds nothing", () => {
  assert.deepEqual(serverSearch("PRATCHETT"), ["4"]);
  assert.deepEqual(serverSearch("le guin pratchett"), []);
  assert.deepEqual(clientSearch("le guin pratchett"), []);
});

test("an ISBN finds its book", () => {
  assert.deepEqual(serverSearch("9780061054884"), ["1"]);
  assert.deepEqual(serverSearch("0061054887"), ["1"]);
  assert.deepEqual(clientSearch("978-0-06-105488-4"), ["1"]);
});

test("a typed % or _ is matched as itself", () => {
  assert.deepEqual(serverSearch("100%"), ["5"]);
  assert.deepEqual(serverSearch("_"), []);
});

test("an empty search shows everything", () => {
  assert.deepEqual(serverSearch("   "), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(clientSearch(""), ["1", "2", "3", "4", "5"]);
});

test("on screens that hold their books, accents don't count", () => {
  assert.deepEqual(clientSearch("garcia marquez"), ["3"]);
  assert.equal(fold("García  Márquez!"), "garcia marquez");
});

test("a long search keeps its first words", () => {
  assert.equal(searchWords("a b c d e f g h i j").length, MAX_WORDS);
});

test("the TBR count line says how many match a search", () => {
  assert.equal(countLine(0, 0, ""), "");
  assert.equal(countLine(5, 5, ""), "5 books to buy");
  assert.equal(countLine(1, 1, "  "), "1 book to buy");
  assert.equal(countLine(2, 5, "le guin"), "2 of 5 books match");
  assert.equal(countLine(0, 5, "zzz"), "No TBR book matches. Try fewer words.");
});
