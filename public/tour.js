// The guided tour: a spotlight on each part of the app with a few words about
// what it does. It only shows; nothing she taps here changes her library.
// The phone has a tab bar at the bottom and the iPad and Mac a sidebar, so
// some steps point at a different button on each. A step whose button isn't
// on screen is left out.

const $ = (sel) => document.querySelector(sel);

// Each step: target (a selector, or null for a card in the middle), title, text.
export function tourSteps(isWide) {
  return [
    { target: null, title: "Your library, in one place", text: "Here's a quick look around. Nothing you tap on this tour changes anything." },
    { target: "#search", title: "Find any book", text: "Type a title, an author or an ISBN. Words can be in any order, so \"le guin\" finds Ursula K. Le Guin." },
    { target: "#status-chips", title: "What you're reading", text: "Show only the books you haven't started, are reading, have finished or put down. Tap a book's status to change it." },
    { target: "#view-toggle", title: "Covers or a list", text: "Switch between the covers and a list with more detail about each book." },
    { target: "#books li", title: "Every book has its own page", text: "Tap a book for all its details: where it sits, your notes, your rating and its cover." },
    { target: isWide ? "#add-open" : "#tab-add", title: "Add books", text: "Scan the barcode with the camera or the scanner, or find a book by title or author. Bulk scan takes a whole pile at once." },
    { target: "#tbr-open", title: "TBR", text: "The books you want to read next, with links to buy them. When you get one, Bought it moves it into your library." },
    { target: "#tab-cases", title: "Your bookcases", text: "Each bookcase drawn with its books in their spots, so you can see where anything is." },
    { target: isWide ? "#side-settings" : "#settings-open", title: "Settings", text: "Covers, photos, stats, importing from Libib, and this tour again whenever you want it." },
  ];
}

// The steps whose button is on screen now.
export function visibleSteps(steps, isShown) {
  return steps.filter((s) => !s.target || isShown(s.target));
}

// Where the bubble goes for a target box, inside a view of width x height:
// below the target when it fits, otherwise above, and never off the screen.
export function placeBubble(box, view, bubble, gap = 12) {
  const margin = 12;
  if (!box) {
    return { left: Math.max(margin, (view.width - bubble.width) / 2), top: Math.max(margin, (view.height - bubble.height) / 2), side: "middle" };
  }
  let left = box.left + box.width / 2 - bubble.width / 2;
  left = Math.min(Math.max(margin, left), view.width - bubble.width - margin);
  const below = box.top + box.height + gap;
  const above = box.top - gap - bubble.height;
  if (below + bubble.height <= view.height - margin) return { left, top: below, side: "below" };
  if (above >= margin) return { left, top: above, side: "above" };
  return { left, top: Math.max(margin, view.height - bubble.height - margin), side: "over" };
}

// onDone(finished): finished is true for Done on the last step, false for Skip.
export function wireTour({ onDone = () => {} } = {}) {
  const dlg = $("#tour-dialog");
  const spot = $("#tour-spot");
  const bubble = $("#tour-bubble");
  let steps = [];
  let at = 0;
  let frame = 0;

  const isWide = () => window.matchMedia?.("(min-width: 900px)").matches ?? false;
  const shown = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  function draw() {
    const step = steps[at];
    $("#tour-title").textContent = step.title;
    $("#tour-text").textContent = step.text;
    $("#tour-count").textContent = `${at + 1} of ${steps.length}`;
    $("#tour-back").hidden = at === 0;
    $("#tour-next").textContent = at === steps.length - 1 ? "Done" : "Next";
    follow();
  }

  // Keeps the spotlight on its target as the page scrolls or turns.
  function follow() {
    cancelAnimationFrame(frame);
    const step = steps[at];
    const el = step?.target ? document.querySelector(step.target) : null;
    let box = null;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView?.({ block: "center" });
      const r2 = el.getBoundingClientRect();
      const pad = 6;
      box = { left: r2.left - pad, top: r2.top - pad, width: r2.width + pad * 2, height: r2.height + pad * 2 };
    }
    spot.hidden = !box;
    if (box) Object.assign(spot.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    const b = bubble.getBoundingClientRect();
    const p = placeBubble(box, { width: window.innerWidth, height: window.innerHeight }, { width: b.width || 320, height: b.height || 180 });
    Object.assign(bubble.style, { left: `${p.left}px`, top: `${p.top}px` });
    bubble.dataset.side = p.side;
    if (dlg.open) frame = requestAnimationFrame(follow);
  }

  function finish(finished) {
    cancelAnimationFrame(frame);
    if (dlg.open) dlg.close();
    onDone(finished);
  }

  $("#tour-next").addEventListener("click", () => {
    if (at < steps.length - 1) { at++; draw(); } else finish(true);
  });
  $("#tour-back").addEventListener("click", () => { if (at > 0) { at--; draw(); } });
  $("#tour-skip").addEventListener("click", () => finish(false));
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); }); // Escape is Skip

  return {
    start() {
      steps = visibleSteps(tourSteps(isWide()), shown);
      at = 0;
      dlg.showModal();
      draw();
    },
  };
}
