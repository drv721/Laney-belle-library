import test from "node:test";
import assert from "node:assert/strict";
import { coverChoices, shortTitle, MAX_CHOICES } from "../src/choices.js";
import { isCoverUrl, googleCover, googlePage } from "../src/covers.js";
import { queueFor, choiceHtml } from "../public/choosecovers.js";

// The shape of volumeInfo.imageLinks.thumbnail in Google Books volume results.
const gThumb = (id) => `http://books.google.com/books/content?id=${id}&printsec=frontcover&img=1&zoom=1&edge=curl&source=gbs_api`;
const gCover = (id) => gThumb(id).replace("http://", "https://");
const olCover = (n) => `https://covers.openlibrary.org/b/id/${n}-M.jpg`;
const ISBN = "9780060652944";

const vol = (id, title, year = "2001") => ({ id, volumeInfo: { title, authors: ["C. S. Lewis"], publishedDate: year, imageLinks: { thumbnail: gThumb(id) } } });

// A fake Open Library and Google Books, answering by host and endpoint.
function fake({ ol = {}, olSearch = [], google = {}, down = [] } = {}) {
  const asked = [];
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    if (u.host === "www.googleapis.com") {
      const q = u.searchParams.get("q");
      asked.push(`google ${q}`);
      if (down.includes("google")) return new Response("no", { status: 403 });
      return new Response(JSON.stringify({ items: google[q.startsWith("isbn:") ? "isbn" : "title"] || [] }));
    }
    if (u.pathname === "/search.json") {
      asked.push(`ol search ${u.searchParams.get("title")} / ${u.searchParams.get("author")}`);
      if (down.includes("olsearch")) return new Response("down", { status: 503 });
      return new Response(JSON.stringify({ docs: olSearch }));
    }
    asked.push("ol isbn");
    if (down.includes("olisbn")) return new Response("down", { status: 503 });
    return new Response(JSON.stringify(ol));
  };
  return asked;
}
const noSleep = { sleep: async () => {} };
const book = { title: "A Grief Observed", authors: ["C.S. Lewis"], isbn13: ISBN };

test("googleCover keeps a Google Books cover address as given, made https", () => {
  assert.equal(googleCover(gThumb("zyTCAlFPjgYC")), gCover("zyTCAlFPjgYC"));
  assert.equal(googleCover("https://books.google.com/books?id=abcd1234&printsec=frontcover&img=1"), "https://books.google.com/books?id=abcd1234&printsec=frontcover&img=1");
});

test("googleCover refuses anything that isn't one", () => {
  for (const bad of [
    "https://evil.example/books/content?id=abcd1234",
    "https://books.google.com.evil.example/books/content?id=abcd1234",
    "https://books.google.com/books/content?printsec=frontcover", // no id
    "https://books.google.com/books/content?id=ab", // id too short
    "https://books.google.com/books/content?id=abcd1234&x=<script>",
    "javascript:alert(1)//books.google.com/books?id=abcd1234",
    "https://books.google.com/books/content?id=abcd1234#frag",
    null,
    42,
  ]) assert.equal(googleCover(bad), null, String(bad));
});

test("googlePage gives the book's Google Books page", () => {
  assert.equal(googlePage(gThumb("zyTCAlFPjgYC")), "https://books.google.com/books?id=zyTCAlFPjgYC");
  assert.equal(googlePage(olCover(1)), null);
});

test("isCoverUrl takes Google Books covers as well as Open Library and her photos", () => {
  assert.equal(isCoverUrl(gCover("zyTCAlFPjgYC")), true);
  assert.equal(isCoverUrl(olCover(123)), true);
  assert.equal(isCoverUrl("/api/pictures/cover/b1.jpg?v=1"), true);
  assert.equal(isCoverUrl(gThumb("zyTCAlFPjgYC")), false, "http is made https before saving, never saved as http");
  assert.equal(isCoverUrl("https://books.google.com/books/content?id=ab"), false);
});

test("shortTitle drops the subtitle and edition note for searching", () => {
  assert.equal(shortTitle("20,000 Leagues Under the Sea (Deluxe Hardbound Edition)"), "20,000 Leagues Under the Sea");
  assert.equal(shortTitle("The Hobbit: or There and Back Again"), "The Hobbit");
  assert.equal(shortTitle(null), "");
});

test("her edition comes first, then exact titles, then the rest, with no repeats", async () => {
  const asked = fake({
    ol: { [`ISBN:${ISBN}`]: { cover: { medium: olCover(1) } } },
    olSearch: [
      { title: "Grief Observed", author_name: ["C. S. Lewis"], cover_i: 2, first_publish_year: 1961 },
      { title: "Letters to Malcolm", author_name: ["C. S. Lewis"], cover_i: 3 },
      { title: "A Grief Observed", author_name: ["C. S. Lewis"] }, // no cover: left out
      { title: "Grief Observed", author_name: ["C. S. Lewis"], cover_i: 2 }, // same cover again
    ],
    google: { isbn: [vol("isbnHit1", "A Grief Observed", "2009")], title: [vol("other111", "The Four Loves"), vol("exact111", "A grief observed")] },
  });
  const r = await coverChoices({ GOOGLE_BOOKS_KEY: "k" }, book, noSleep);
  assert.deepEqual(r.choices.map((c) => c.cover_url), [olCover(1), gCover("isbnHit1"), olCover(2), gCover("exact111"), olCover(3), gCover("other111")]);
  assert.equal(r.choices[0].edition, true);
  assert.equal(r.choices[1].link, "https://books.google.com/books?id=isbnHit1");
  assert.equal(r.choices[2].year, "1961");
  assert.equal(r.google, true);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(asked, ["ol isbn", "ol search A Grief Observed / lewis", `google isbn:${ISBN}`, "google intitle:A Grief Observed inauthor:lewis"]);
});

test("no more than six choices", async () => {
  fake({ olSearch: Array.from({ length: 5 }, (_, i) => ({ title: "X", cover_i: i + 1 })), google: { title: Array.from({ length: 5 }, (_, i) => vol(`gvol${i}xx`, "X")) } });
  const r = await coverChoices({ GOOGLE_BOOKS_KEY: "k" }, { title: "X book", authors: [] }, noSleep);
  assert.equal(r.choices.length, MAX_CHOICES);
});

test("without a Google key, choices come from Open Library alone and Google is never asked", async () => {
  const asked = fake({ olSearch: [{ title: "A Grief Observed", cover_i: 9 }] });
  const r = await coverChoices({}, book, noSleep);
  assert.equal(r.google, false);
  assert.deepEqual(r.choices.map((c) => c.source), ["Open Library"]);
  assert.ok(!asked.some((a) => a.startsWith("google")));
});

test("a source that doesn't answer is named, and the rest still come back", async () => {
  fake({ down: ["olisbn", "google"], olSearch: [{ title: "A Grief Observed", cover_i: 9 }] });
  const r = await coverChoices({ GOOGLE_BOOKS_KEY: "k" }, book, noSleep);
  assert.deepEqual(r.failed, ["Open Library", "Google Books"]);
  assert.deepEqual(r.choices.map((c) => c.cover_url), [olCover(9)]);
});

test("Google results with no usable cover are left out", async () => {
  fake({ google: { title: [{ id: "x", volumeInfo: { title: "A Grief Observed" } }, { volumeInfo: { title: "A Grief Observed", imageLinks: { thumbnail: "https://evil.example/c.jpg" } } }] } });
  const r = await coverChoices({ GOOGLE_BOOKS_KEY: "k" }, { title: "A Grief Observed", authors: [] }, noSleep);
  assert.deepEqual(r.choices, []);
});

test("Open Library gets a second between calls; no ISBN means no ISBN call", async () => {
  const waits = [];
  const asked = fake({});
  await coverChoices({}, book, { sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(waits, [1000]);
  const asked2 = fake({});
  await coverChoices({}, { title: "Handmade zine", authors: [] }, { sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(asked2, ["ol search Handmade zine / null"]);
  assert.equal(asked.length, 2);
});

test("the queue puts books she passed on last, one entry per book", () => {
  const items = [
    { id: "i1", book_id: "b1", title: "Beta", authors: [] },
    { id: "i2", book_id: "b2", title: "Alpha", authors: [] },
    { id: "i3", book_id: "b2", title: "Alpha", authors: [] }, // second copy
    { id: "i4", book_id: "b4", title: "Gamma", authors: [], cover_url: olCover(1) },
  ];
  assert.deepEqual(queueFor(items, new Set()).map((b) => b.book_id), ["b2", "b1"]);
  assert.deepEqual(queueFor(items, new Set(["b2"])).map((b) => b.book_id), ["b1", "b2"]);
});

test("a choice shows its source, and a Google one links to its Google Books page", () => {
  const html = choiceHtml({ cover_url: gCover("zyTCAlFPjgYC"), source: "Google Books", year: "2009", edition: true, link: "https://books.google.com/books?id=zyTCAlFPjgYC" }, 0);
  assert.match(html, /Google Books, 2009, same ISBN/);
  assert.match(html, /href="https:\/\/books.google.com\/books\?id=zyTCAlFPjgYC" target="_blank" rel="noopener noreferrer">View on Google Books/);
  assert.match(html, /src="https:\/\/books.google.com\/books\/content\?id=zyTCAlFPjgYC&amp;printsec/);
  const ol = choiceHtml({ cover_url: olCover(5), source: "Open Library", year: null, link: null }, 1);
  assert.doesNotMatch(ol, /View on Google Books/);
});
