// The tab bar (iPhone) and sidebar (iPad and Mac). It shows on the screens
// she moves between (Library, TBR, Bookcases, Collections, Stats) and stays out of the
// way on screens with their own Back and work in progress (bulk scan, shelf
// scan, import, select mode) and on the hub.

// Which tab is lit, and whether the bar shows, from what is on screen.
export function tabState({ library = false, tbr = false, cases = false, sets = false, stats = false, hub = false, selecting = false } = {}) {
  if (hub || selecting) return { show: false, active: "" };
  const active = tbr ? "tbr" : cases ? "cases" : sets ? "sets" : stats ? "stats" : library ? "library" : "";
  return { show: active !== "", active };
}

// inHub: true while this device is the hub, even when the hub has opened
// Bookcases or a book over itself, so the kiosk never shows the tabs.
export function wireTabs({ inHub = () => false } = {}) {
  const $ = (sel) => document.querySelector(sel);
  const bar = $("#tabbar");
  const shown = (id) => !$(id).hidden;
  function sync() {
    const { show, active } = tabState({
      library: shown("#library-view"),
      tbr: shown("#tbr-view"),
      cases: shown("#cases-view"),
      sets: shown("#sets-view"),
      stats: shown("#stats-view"),
      hub: shown("#hub-view") || inHub(),
      selecting: document.body.classList.contains("selecting"),
    });
    bar.hidden = !show;
    document.body.classList.toggle("tabs-on", show);
    for (const b of bar.querySelectorAll("[data-tab]")) {
      if (b.dataset.tab === active) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    }
  }
  // Each screen shows and hides itself, so watch for that rather than
  // asking every screen to report in.
  const watch = new MutationObserver(sync);
  for (const id of ["#library-view", "#tbr-view", "#cases-view", "#sets-view", "#stats-view", "#hub-view", "#bulk-view", "#import-view", "#shelf-view"]) {
    const el = $(id);
    if (el) watch.observe(el, { attributes: true, attributeFilter: ["hidden"] });
  }
  watch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  sync();
}
