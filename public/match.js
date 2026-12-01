// Search on screens that already hold their books (TBR, Shelf scan's finder).
// Like the library's search box: each word has to be in the title or an
// author's name, in any order, or be the ISBN. Here case, accents and
// punctuation don't count either, so "garcia" finds García Márquez.

export function fold(s) {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
}

export function matchesSearch(book, q) {
  const words = fold(q).split(" ").filter(Boolean);
  if (!words.length) return true;
  const raw = String(q ?? "").replace(/[\s-]/g, "");
  if (raw && (raw === book.isbn13 || raw === book.isbn10)) return true;
  const text = ` ${fold(`${book.title ?? ""} ${(book.authors || []).join(" ")}`)} `;
  return words.every((w) => text.includes(w));
}
