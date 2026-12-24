// Tells her when Daniel has put out a new version. The app notes which
// version it opened with (each deploy has its own id), checks again when she
// comes back to the app and every half hour, and when the id has changed it
// shows a bar with Restart, which reloads the app.

const $ = (sel) => document.querySelector(sel);
export const CHECK_EVERY_MS = 30 * 60 * 1000;

// A new version is ready when both ids are known and they differ. "local" is
// the id on a Mac running the app for testing, where there's nothing to update.
export function isNewer(openedWith, now) {
  return Boolean(openedWith && now && openedWith !== "local" && now !== "local" && openedWith !== now);
}

export function wireUpdates({ api }) {
  let openedWith = null;
  let last = 0;

  async function check() {
    last = Date.now();
    try {
      const { id } = await api("/api/version");
      if (!openedWith) openedWith = id;
      else if (isNewer(openedWith, id)) $("#update-bar").hidden = false;
    } catch {
      // Offline or signed out: try again next time.
    }
  }

  $("#update-restart").addEventListener("click", () => location.reload());
  $("#update-later").addEventListener("click", () => { $("#update-bar").hidden = true; });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && Date.now() - last > 60 * 1000) check();
  });
  setInterval(check, CHECK_EVERY_MS);
  check();
}
