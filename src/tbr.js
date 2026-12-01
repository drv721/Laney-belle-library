// TBR (to be read): books she wants to buy and read. They sit on the wish
// list (code "wish"), labeled TBR, and stay out of the library until she
// taps Bought it on the TBR screen.

export const TBR = "wish";

// Her own store link and a priority, for TBR books. Cleans them in place,
// or returns what's wrong.
export function checkTbrFields(item) {
  if ("buy_url" in item) {
    const v = item.buy_url === null ? "" : String(item.buy_url).trim();
    if (!v) item.buy_url = null;
    else {
      let u = null;
      try { u = new URL(v); } catch {}
      if (!u || u.protocol !== "https:" || v.length > 2000) return "The store link needs to be a full web address that starts with https://.";
      item.buy_url = v;
    }
  }
  if ("priority" in item && item.priority !== null && ![1, 2, 3].includes(item.priority)) {
    return "Priority needs to be high, medium or low.";
  }
  return null;
}
