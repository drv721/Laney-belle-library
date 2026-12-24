// GET /api/widget: the few numbers the iPad Home Screen widget shows.
// Books in the library, the TBR count, how many she's reading and finished
// this year (on Chicago's calendar), and up to three titles she's reading.
// TBR books aren't in the library counts. Removed books never count.

import { TBR } from "./tbr.js";

const LIVE = "s.deleted_at IS NULL";
export const READING_SHOWN = 3;

// The year on her clock, as "YYYY".
export function yearIn(timeZone, now = new Date()) {
  return new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric" }).format(now);
}

export async function widgetStats(env, now = new Date()) {
  const year = yearIn("America/Chicago", now);
  const q = (sql) => env.DB.prepare(sql);
  const [library, tbr, reading, finished, titles] = await env.DB.batch([
    q(`SELECT COUNT(*) AS n FROM shelf_items s WHERE ${LIVE} AND s.list_code <> '${TBR}'`),
    q(`SELECT COUNT(*) AS n FROM shelf_items s WHERE ${LIVE} AND s.list_code = '${TBR}'`),
    q(`SELECT COUNT(*) AS n FROM shelf_items s WHERE ${LIVE} AND s.list_code <> '${TBR}' AND s.status_code = 'in_progress'`),
    q(`SELECT COUNT(*) AS n FROM shelf_items s WHERE ${LIVE} AND s.list_code <> '${TBR}' AND s.completed_date >= '${year}-01-01' AND s.completed_date < '${Number(year) + 1}-01-01'`),
    q(`SELECT b.title FROM shelf_items s JOIN books b ON b.id = s.book_id
        WHERE ${LIVE} AND s.list_code <> '${TBR}' AND s.status_code = 'in_progress'
        ORDER BY s.updated_at DESC LIMIT ${READING_SHOWN}`),
  ]);
  const n = (r) => Number(r.results[0]?.n ?? 0);
  return {
    books: n(library),
    tbr: n(tbr),
    reading: n(reading),
    finished_this_year: n(finished),
    year,
    reading_titles: titles.results.map((r) => r.title),
    at: now.toISOString(),
  };
}
