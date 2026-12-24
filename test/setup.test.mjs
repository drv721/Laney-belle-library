import test from "node:test";
import assert from "node:assert/strict";
import { words, score, matchShelf, SURE } from "../src/spinematch.js";
import { cleanSetupState, defaultState, checkSlots, cleanRowName, readPhoto, rowPhotoId } from "../src/setup.js";
import { openingFor, nextStep, prevStep, deviceKind, slotLabel, fitInside, rowCounts, SETUP_STEPS } from "../public/setup.js";
import { tourSteps, visibleSteps, placeBubble } from "../public/tour.js";
import { isNewer } from "../public/update.js";
import { withPlaceholders } from "../public/cases.js";

const book = (id, title, authors = [], location_id = null) => ({ id, title, authors, location_id });
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("words: plain words, no accents, no leading article", () => {
  assert.deepEqual(words("The Hobbit"), ["hobbit"]);
  assert.deepEqual(words("Cien años de soledad"), ["cien", "anos", "de", "soledad"]);
  assert.deepEqual(words("Pride & Prejudice"), ["pride", "and", "prejudice"]);
  assert.deepEqual(words("The"), ["the"]); // a one-word title keeps its word
  assert.deepEqual(words(""), []);
});

test("score: exact titles beat partial ones; the author helps or hurts", () => {
  const hobbit = book(ID(1), "The Hobbit", ["J.R.R. Tolkien"]);
  assert.ok(score({ title: "The Hobbit", author: "Tolkien" }, hobbit) >= 0.99);
  assert.ok(score({ title: "HOBBIT", author: "" }, hobbit) >= SURE);
  assert.ok(score({ title: "The Hobbit", author: "Someone Else" }, hobbit) < score({ title: "The Hobbit", author: "" }, hobbit));
  assert.equal(score({ title: "", author: "Tolkien" }, hobbit), 0);
  // A spine with the main title only still finds a book with a subtitle.
  const dune = book(ID(2), "Dune: Deluxe Edition", ["Frank Herbert"]);
  assert.ok(score({ title: "Dune", author: "Herbert" }, dune) >= SURE);
  // Unrelated titles stay low.
  assert.ok(score({ title: "Middlemarch", author: "Eliot" }, hobbit) < 0.2);
});

test("matchShelf: one slot per spine, each library book used once, unreadable spines wait", () => {
  const lib = [
    book(ID(1), "Dracula", ["Bram Stoker"]),
    book(ID(2), "Dracula", ["Bram Stoker"], "loc-billy-2"), // a second copy, already in this case
    book(ID(3), "Frankenstein", ["Mary Shelley"]),
  ];
  const slots = matchShelf(
    [{ title: "Dracula", author: "Stoker" }, { title: "Dracula", author: "Stoker" }, { title: "", author: "" }, { title: "Frankenstein", author: "Shelley" }, { title: "A Book Not Here", author: "Nobody" }],
    lib, "loc-billy-2",
  );
  assert.equal(slots.length, 5);
  assert.deepEqual(slots.map((s) => s.pos), [1, 2, 3, 4, 5]);
  assert.equal(slots[0].item_id, ID(2)); // the copy already in this bookcase first
  assert.equal(slots[1].item_id, ID(1)); // then the other copy, never the same one twice
  assert.equal(slots[2].item_id, null);
  assert.equal(slots[3].item_id, ID(3));
  assert.equal(slots[4].item_id, null);
  assert.deepEqual(slots[4].choices, []);
});

test("setup state: only known values, and a change keeps the rest", () => {
  const before = { ...defaultState(), status: "started", step: "cases", place: "loc-1" };
  const r = cleanSetupState({ step: "rows" }, before);
  assert.deepEqual(r.state, { ...before, step: "rows" });
  assert.ok(cleanSetupState({ status: "maybe" }).error);
  assert.ok(cleanSetupState({ step: "nowhere" }).error);
  assert.ok(cleanSetupState({ place: "bad id!" }).error);
  assert.ok(cleanSetupState({ libib: "lost" }).error);
  assert.equal(cleanSetupState({ step: null }).state.step, null);
  assert.equal(cleanSetupState({ tour_done: true }).state.tour_done, true);
});

test("slots and row names are checked", () => {
  assert.equal(checkSlots([{ item_id: null }, { item_id: ID(1) }]), null);
  assert.ok(checkSlots([{ item_id: ID(1) }, { item_id: ID(1) }]));
  assert.ok(checkSlots([{ item_id: "nope" }]));
  assert.ok(checkSlots("x"));
  assert.ok(checkSlots(Array.from({ length: 151 }, () => ({ item_id: null }))));
  assert.equal(cleanRowName("  Top   shelf "), "Top shelf");
  assert.equal(cleanRowName("   "), null);
  assert.equal(cleanRowName(null), null);
  assert.equal(rowPhotoId("loc-billy-2", 3), "loc-billy-2--3");
});

test("readPhoto takes a JPEG and refuses anything else", () => {
  const jpeg = new Uint8Array(200);
  jpeg.set([0xff, 0xd8, 0xff], 0);
  jpeg.set([0xff, 0xd9], 198);
  const b64 = Buffer.from(jpeg).toString("base64");
  assert.equal(readPhoto(b64).length, 200);
  assert.equal(readPhoto(`data:image/jpeg;base64,${b64}`).length, 200);
  assert.equal(readPhoto(Buffer.from("not a picture at all, just words that go on and on and on and on and on and on and on and on and on and on").toString("base64")), null);
  assert.equal(readPhoto(42), null);
});

test("openingFor: the welcome until setup is done, resume when partway, never on the hub", () => {
  assert.equal(openingFor({ status: "new" }), "welcome");
  assert.equal(openingFor({ status: "skipped" }), "welcome"); // Not now asks again next open
  assert.equal(openingFor({ status: "started", step: "rows" }), "resume");
  assert.equal(openingFor({ status: "started", step: null }), "welcome");
  assert.equal(openingFor({ status: "done" }), null);
  assert.equal(openingFor({ status: "new" }, { hub: true }), null);
  assert.equal(openingFor(null), null);
});

test("steps run in order", () => {
  assert.equal(nextStep("libib"), "cases");
  assert.equal(nextStep(SETUP_STEPS.at(-1)), null);
  assert.equal(prevStep("libib"), null);
  assert.equal(prevStep("tbr"), "sets");
  assert.equal(prevStep("sets"), "unplaced");
  assert.equal(nextStep("nonsense"), "libib");
});

test("deviceKind tells iPhone, iPad (even when it says Mac), Mac and others apart", () => {
  assert.equal(deviceKind("Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X)", 5), "iphone");
  assert.equal(deviceKind("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.2 Safari/605.1.15", 5), "ipad");
  assert.equal(deviceKind("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.2 Safari/605.1.15", 0), "mac");
  assert.equal(deviceKind("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36", 0), "chrome");
  assert.equal(deviceKind("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 Edg/131.0", 0), "edge");
  assert.equal(deviceKind("Mozilla/5.0 (Linux; Android 15) Chrome/131.0 Mobile", 5), "android");
});

test("slotLabel names the spot the way she'd say it", () => {
  const billy = { name: "BILLY 2", shelf_word: "Row" };
  assert.equal(slotLabel(billy, 3, 4), "BILLY 2 · Row 3 · Book 4");
  assert.equal(slotLabel(billy, 1, 2, "Top shelf"), "BILLY 2 · Top shelf · Book 2");
  assert.equal(slotLabel({ name: "Kitchen counter case", shelf_word: "Cubby" }, 5, 1), "Kitchen counter case · Cubby 5 · Book 1");
});

test("fitInside shrinks a photo, keeping its shape, and never enlarges", () => {
  assert.deepEqual(fitInside(4032, 3024, 2576), { width: 2576, height: 1932 });
  assert.deepEqual(fitInside(3024, 4032, 1600), { width: 1200, height: 1600 });
  assert.deepEqual(fitInside(800, 600, 1600), { width: 800, height: 600 });
});

test("rowCounts", () => {
  assert.deepEqual(rowCounts([{ item_id: "a" }, { item_id: null }, { item_id: "b" }]), { matched: 2, waiting: 1, total: 3 });
});

test("tour: phone and wide steps point at the buttons each layout has", () => {
  const phone = tourSteps(false).map((s) => s.target);
  const wide = tourSteps(true).map((s) => s.target);
  assert.ok(phone.includes("#tab-add") && phone.includes("#settings-open"));
  assert.ok(wide.includes("#add-open") && wide.includes("#side-settings"));
  assert.equal(phone[0], null); // the opening card has no target
  const shown = visibleSteps(tourSteps(false), (sel) => sel !== "#books li");
  assert.ok(!shown.some((s) => s.target === "#books li"));
  assert.equal(shown[0].target, null);
});

test("tour text has no em dashes", () => {
  for (const s of [...tourSteps(false), ...tourSteps(true)]) assert.ok(!/[\u2014\u2013]/.test(s.title + s.text), s.title);
});

test("placeBubble: below when it fits, above when not, always on screen", () => {
  const view = { width: 390, height: 844 };
  const bubble = { width: 340, height: 180 };
  const below = placeBubble({ left: 16, top: 100, width: 358, height: 44 }, view, bubble);
  assert.equal(below.side, "below");
  assert.equal(below.top, 156);
  assert.ok(below.left >= 12 && below.left + 340 <= 378);
  const above = placeBubble({ left: 100, top: 760, width: 60, height: 50 }, view, bubble);
  assert.equal(above.side, "above");
  assert.equal(above.top, 760 - 12 - 180);
  const middle = placeBubble(null, view, bubble);
  assert.equal(middle.side, "middle");
  assert.equal(middle.left, 25);
});

test("isNewer only when both versions are known and differ", () => {
  assert.equal(isNewer("a", "b"), true);
  assert.equal(isNewer("a", "a"), false);
  assert.equal(isNewer(null, "b"), false);
  assert.equal(isNewer("local", "b"), false);
});

test("withPlaceholders puts setup's waiting books in their spots on the case", () => {
  const row = [{ id: "x", shelf_pos: 1 }, { id: "y", shelf_pos: 3 }];
  const slots = [{ pos: 1, item_id: "x" }, { pos: 2, item_id: null, title: "Rebecca" }, { pos: 3, item_id: "y" }, { pos: 4, item_id: null, title: "" }];
  const all = withPlaceholders(row, slots);
  assert.deepEqual(all.map((b) => b.id ?? `hole${b.shelf_pos}`), ["x", "hole2", "y", "hole4"]);
  assert.equal(all[1].title, "Rebecca");
  // A book saved into a placeholder's spot since wins.
  assert.equal(withPlaceholders([{ id: "z", shelf_pos: 2 }], slots).filter((b) => b.placeholder).length, 1);
  assert.equal(withPlaceholders(row, null), row);
});

test("shelf reader: OpenRouter key sends Anthropic's message format to OpenRouter with a bearer token", async () => {
  const { readSpines, readerFor, OPENROUTER_MODEL } = await import("../src/setup.js");
  assert.equal(readerFor({}), null);
  assert.equal(readerFor({ OPENROUTER_API_KEY: "or" }).via, "openrouter");
  assert.equal(readerFor({ OPENROUTER_API_KEY: "or", ANTHROPIC_API_KEY: "an" }).via, "anthropic");
  const real = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    const headers = new Headers(init.headers);
    seen.push({ url: String(url), auth: headers.get("authorization"), xkey: headers.get("x-api-key"), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({
      id: "msg_1", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", stop_sequence: null,
      content: [{ type: "text", text: JSON.stringify({ books: [{ title: "Dracula", author: "Bram Stoker" }] }) }],
      usage: { input_tokens: 1, output_tokens: 1 },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 0xff, 0xd9]);
    const books = await readSpines({ OPENROUTER_API_KEY: "or-key" }, jpeg);
    assert.deepEqual(books, [{ title: "Dracula", author: "Bram Stoker" }]);
    const r = seen[0];
    assert.equal(r.url, "https://openrouter.ai/api/v1/messages");
    assert.equal(r.auth, "Bearer or-key");
    assert.equal(r.xkey, null);
    assert.ok(!String(r.url).includes("anthropic.com"));
    assert.equal(r.body.model, OPENROUTER_MODEL);
    assert.equal(r.body.output_config.format.type, "json_schema");
    assert.equal(r.body.fallbacks, undefined);
    assert.equal(r.body.messages[0].content[0].source.media_type, "image/jpeg");
    // An Anthropic key goes to Anthropic, with the fallback.
    await readSpines({ ANTHROPIC_API_KEY: "an-key" }, jpeg);
    assert.match(seen[1].url, /^https:\/\/api\.anthropic\.com\/v1\/messages/);
    assert.ok(seen[1].xkey === "an-key" || seen[1].auth === "Bearer an-key"); // SDK 1.x sends the key as a bearer token
    assert.equal(seen[1].body.fallbacks, "default");
  } finally {
    globalThis.fetch = real;
  }
});
