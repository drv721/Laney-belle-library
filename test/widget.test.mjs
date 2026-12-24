import test from "node:test";
import assert from "node:assert/strict";
import { widgetStats, yearIn, READING_SHOWN } from "../src/widget.js";

test("yearIn uses Chicago's calendar: just after midnight UTC on New Year's is still last year there", () => {
  assert.equal(yearIn("America/Chicago", new Date("2027-01-01T03:00:00Z")), "2026");
  assert.equal(yearIn("America/Chicago", new Date("2027-01-01T07:00:00Z")), "2027");
});

test("widgetStats asks for five counts and shapes them", async () => {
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
      ],
    },
  };
  const s = await widgetStats(env, new Date("2026-12-24T15:00:00Z"));
  assert.deepEqual({ ...s, at: undefined }, { books: 357, tbr: 12, reading: 2, finished_this_year: 0, year: "2026", reading_titles: ["Rebecca", "Dune"], at: undefined });
  assert.ok(seen[3].includes("'2026-01-01'") && seen[3].includes("'2027-01-01'"));
  assert.ok(seen[4].includes(`LIMIT ${READING_SHOWN}`));
  for (const sql of seen) assert.ok(sql.includes("deleted_at IS NULL"));
});
