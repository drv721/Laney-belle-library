import test from "node:test";
import assert from "node:assert/strict";
import { widgetStats, yearIn, ozTitles, BAUM_OZ, READING_SHOWN } from "../src/widget.js";

test("yearIn uses Chicago's calendar: just after midnight UTC on New Year's is still last year there", () => {
  assert.equal(yearIn("America/Chicago", new Date("2027-01-01T03:00:00Z")), "2026");
  assert.equal(yearIn("America/Chicago", new Date("2027-01-01T07:00:00Z")), "2027");
});

test("ozTitles counts each of Baum's 14 once, catches her records' spellings, and skips other writers", () => {
  const a = (...names) => JSON.stringify(names);
  const books = [
    { title: "The Wonderful Wizard of Oz", authors: a("Frank L. Baum") },
    { title: "The Wizard of Oz, Leatherbound Classics", authors: a("L FRANK BAUM") },
    { title: "Til Tok of Oz", authors: a("Frank L. Baum") },
    { title: "The Tin Woodsman of Oz", authors: a("Frank L. Baum") },
    { title: "The Tin Woodman of Oz", authors: a("Frank L. Baum") },
    { title: "The Road to Oz", authors: a("Frank L. Baum") },
    { title: "Out of Oz", authors: a("Gregory Maguire") },
    { title: "The Wonder City of Oz", authors: a("John R. Neill") },
    { title: "Grampa In Oz", authors: a("Ruth Plumly") },
    { title: "Rosenbaum essays", authors: a("Ron Rosenbaum") },
    { title: "Bad authors", authors: "not json" },
  ];
  assert.deepEqual(ozTitles(books), ["The Wonderful Wizard of Oz", "The Road to Oz", "Tik-Tok of Oz", "The Tin Woodman of Oz"]);
  assert.equal(BAUM_OZ.length, 14);
});

test("each of the 14 titles matches its own pattern and no other", () => {
  for (const [name, re] of BAUM_OZ) {
    const hits = BAUM_OZ.filter(([, r]) => r.test(name.toLowerCase())).map(([n]) => n);
    assert.deepEqual(hits, [name], name);
    assert.ok(re.test(name.toLowerCase()));
  }
});

test("widgetStats asks for seven results and shapes them", async () => {
  const seen = [];
  const env = {
    DB: {
      prepare: (sql) => (seen.push(sql), sql),
      batch: async () => [
        { results: [{ n: 357 }] },
        { results: [{ n: 12 }] },
        { results: [{ n: 2 }] },
        { results: [{ n: 0 }] },
        { results: [{ title: "Rebecca" }, { title: "Dune" }] },
        { results: [{ title: "The Road to Oz", authors: '["Frank L. Baum"]' }] },
        { results: [{ title: "Glinda of Oz", cover_url: "" }] },
      ],
    },
  };
  const s = await widgetStats(env, new Date("2026-12-24T15:00:00Z"));
  assert.deepEqual({ ...s, at: undefined }, {
    books: 357, tbr: 12, oz: { have: 1, of: 14 }, newest: { title: "Glinda of Oz", cover_url: null },
    reading: 2, finished_this_year: 0, year: "2026", reading_titles: ["Rebecca", "Dune"], at: undefined,
  });
  assert.ok(seen[3].includes("'2026-01-01'") && seen[3].includes("'2027-01-01'"));
  assert.ok(seen[4].includes(`LIMIT ${READING_SHOWN}`));
  assert.ok(seen[6].includes("source <> 'libib'"));
  for (const sql of seen) assert.ok(sql.includes("deleted_at IS NULL"));
});

test("widgetStats gives no newest book when every book came from a Libib import", async () => {
  const env = { DB: { prepare: (s) => s, batch: async () => [0, 0, 0, 0, 1, 1, 1].map((k) => ({ results: k ? [] : [{ n: 0 }] })) } };
  const s = await widgetStats(env);
  assert.equal(s.newest, null);
  assert.deepEqual(s.oz, { have: 0, of: 14 });
});
