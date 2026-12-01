// The library's search box. Each word she types has to be in the title or an
// author's name, in any order, or be the ISBN. So "le guin", "guin ursula" and
// "guin dispossessed" all find The Dispossessed by Ursula K. Le Guin, where a
// whole-phrase match would miss two of them.

export const MAX_WORDS = 8;

export function searchWords(q) {
  return String(q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);
}

// % and _ are wildcards in LIKE, so a typed one is matched as itself.
const likeWord = (w) => `%${w.replace(/[\\%_]/g, (c) => "\\" + c)}%`;

// SQL to add to the WHERE of a query over books b: one clause and its binds per word.
export function searchClause(q) {
  const where = [];
  const binds = [];
  for (const w of searchWords(q)) {
    where.push("(b.title LIKE ? ESCAPE '\\' OR b.authors LIKE ? ESCAPE '\\' OR b.isbn13 = ? OR b.isbn10 = ?)");
    binds.push(likeWord(w), likeWord(w), w, w);
  }
  return { where, binds };
}
