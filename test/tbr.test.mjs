import test from "node:test";
import assert from "node:assert/strict";
import { storeLinks, searchText, ownLink, sortTbr, priorityLabel, today, itemHtml, STORES } from "../public/tbr.js";
import { checkTbrFields } from "../src/tbr.js";
import { tbrHtml } from "../public/book.js";
import { copiesLine } from "../public/add.js";

test("store searches use the ISBN-13 when there is one", () => {
  const links = storeLinks({ isbn13: "9780141439518", title: "Dracula", authors: ["Bram Stoker"] });
  assert.equal(links.length, STORES.length);
  for (const l of links) {
    assert.ok(l.url.startsWith("https://"), l.url);
    assert.ok(l.url.includes("9780141439518"), l.url);
  }
});

test("without an ISBN they search title and first author", () => {
  assert.equal(searchText({ title: "The Prince", authors: ["Niccolo Machiavelli", "Someone"] }), "The Prince Niccolo Machiavelli");
  const [amazon] = storeLinks({ title: "A & B?", authors: [] });
  assert.ok(amazon.url.includes("A%20%26%20B%3F"), amazon.url);
});

test("her own link comes last, named by its site, and only if https", () => {
  const links = storeLinks({ isbn13: "9780141439518", buy_url: "https://www.example-books.com/item/1" });
  assert.deepEqual(links.at(-1), { name: "example-books.com", url: "https://www.example-books.com/item/1", own: true });
  assert.equal(ownLink("http://example.com"), null);
  assert.equal(ownLink("javascript:alert(1)"), null);
  assert.equal(ownLink("not a link"), null);
});

test("high priority first, none last, newest first within each", () => {
  const items = [
    { id: "a", title: "A", priority: null, added_date: "2026-11-01" },
    { id: "b", title: "B", priority: 3, added_date: "2026-11-01" },
    { id: "c", title: "C", priority: 1, added_date: "2026-10-01" },
    { id: "d", title: "D", priority: 1, added_date: "2026-11-20" },
  ];
  assert.deepEqual(sortTbr(items).map((b) => b.id), ["d", "c", "b", "a"]);
  assert.equal(priorityLabel(2), "Medium");
  assert.equal(priorityLabel(null), "");
});

test("today is on her own clock", () => {
  assert.equal(today(new Date(2026, 11, 3, 23, 30)), "2026-12-03");
});

test("the server keeps store links to https and priority to 1, 2 or 3", () => {
  const ok = { buy_url: " https://shop.example.com/b?id=2 ", priority: 2 };
  assert.equal(checkTbrFields(ok), null);
  assert.equal(ok.buy_url, "https://shop.example.com/b?id=2");
  const blank = { buy_url: "  ", priority: null };
  assert.equal(checkTbrFields(blank), null);
  assert.equal(blank.buy_url, null);
  assert.match(checkTbrFields({ buy_url: "http://shop.example.com" }), /https/);
  assert.match(checkTbrFields({ buy_url: "javascript:alert(1)" }), /https/);
  assert.match(checkTbrFields({ buy_url: "https://x.com/" + "a".repeat(2000) }), /https/);
  assert.match(checkTbrFields({ priority: 4 }), /Priority/);
  assert.match(checkTbrFields({ priority: "1" }), /Priority/);
});

test("a TBR row escapes what she typed and links out safely", () => {
  const html = itemHtml({ id: "x1", title: "<b>Hi</b>", authors: ["A"], notes: "From Jo's list", priority: 1, isbn13: "9780141439518" });
  assert.ok(!html.includes("<b>Hi</b>"));
  assert.ok(html.includes("From Jo&#39;s list"));
  assert.ok(html.includes('rel="noopener noreferrer"'));
  assert.ok(html.includes('<option value="1" selected>High</option>'));
  assert.ok(html.includes('data-bought="x1"'));
});

test("the book page shows TBR fields only for TBR books or ones that still have them", () => {
  assert.equal(tbrHtml({ list_code: "owned" }), "");
  assert.ok(tbrHtml({ list_code: "wish" }).includes('name="buy_url"'));
  assert.ok(tbrHtml({ list_code: "owned", priority: 2 }).includes('<option value="2" selected>'));
});

test("adding a book she has on TBR points her to Bought it", () => {
  assert.equal(copiesLine([]), "");
  const line = copiesLine([{ title: "Dracula", list_code: "wish", list: "TBR", status: "Not begun" }]);
  assert.match(line, /On the TBR list: Dracula/);
  assert.match(line, /Bought it/);
  assert.match(copiesLine([{ title: "Dracula", list_code: "owned", list: "Owned", status: "Not begun" }]), /^Already in the library: Dracula \(Owned, Not begun\)\. Save adds another copy\.$/);
});
