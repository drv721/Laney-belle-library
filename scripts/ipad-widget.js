// Laney Belle Library: a Home Screen widget for the Scriptable app on iPad.
// Shows books in the library, the TBR count, how many of L. Frank Baum's 14
// Oz books she has, and the newest book she added. Once she marks books as
// being read, what she's reading and how many she's finished this year show
// under the tiles. Made for the large and extra large sizes. A tap opens the
// library app.
//
// Setup (once, on the iPad): paste this whole file into a new Scriptable
// script named "Laney Belle Library" and tap Run. It asks for the iPad widget
// service token's Client ID and Client Secret and keeps them in this iPad's
// keychain, never in the script. README, "iPad widget", has the steps.
//
// Scriptable docs used: ListWidget, WidgetStack, WidgetText, WidgetImage,
// Request, Keychain, Alert, FileManager, config, Script (docs.scriptable.app).

const APP = "https://melanie-library.vegajunkmail.workers.dev";
const ID_KEY = "laney-belle-library-widget-client-id";
const SECRET_KEY = "laney-belle-library-widget-client-secret";
const NAVY = new Color("#283D58");
const BLUSH = new Color("#FFD1DC");
const SLATE = new Color("#9FC0D2");
const WHITE = Color.white();

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), "laney-belle-library-widget.json");

async function askForToken() {
  const a = new Alert();
  a.title = "Connect the library";
  a.message = "Paste the iPad widget's Client ID and Client Secret from Cloudflare. They stay in this iPad's keychain.";
  a.addTextField("Client ID", Keychain.contains(ID_KEY) ? Keychain.get(ID_KEY) : "");
  a.addSecureTextField("Client Secret", "");
  a.addAction("Save");
  a.addCancelAction("Cancel");
  const picked = await a.presentAlert();
  if (picked !== 0) return false;
  const id = a.textFieldValue(0).trim();
  const secret = a.textFieldValue(1).trim();
  if (!id || !secret) return false;
  Keychain.set(ID_KEY, id);
  Keychain.set(SECRET_KEY, secret);
  return true;
}

async function loadStats() {
  const r = new Request(`${APP}/api/widget`);
  r.headers = {
    "CF-Access-Client-Id": Keychain.get(ID_KEY),
    "CF-Access-Client-Secret": Keychain.get(SECRET_KEY),
  };
  r.timeoutInterval = 20;
  const text = await r.loadString();
  const status = r.response?.statusCode;
  let data = null;
  try { data = JSON.parse(text); } catch { data = null; }
  // A rejected token gets Access's sign-in page, which isn't JSON.
  if (status !== 200 || !data || typeof data.books !== "number") {
    throw new Error(status === 200 ? "The library didn't accept the widget's token." : `The library answered ${status}.`);
  }
  fm.writeString(cachePath, JSON.stringify(data));
  return data;
}

function cached() {
  if (!fm.fileExists(cachePath)) return null;
  try { return JSON.parse(fm.readString(cachePath)); } catch { return null; }
}

function tileBox(row) {
  const t = row.addStack();
  t.layoutVertically();
  t.backgroundColor = new Color("#FFFFFF", 0.08);
  t.cornerRadius = 16;
  t.setPadding(12, 14, 12, 14);
  return t;
}

function label(t, text, big) {
  const l = t.addText(text.toUpperCase());
  l.font = Font.semiboldSystemFont(big ? 13 : 11);
  l.textColor = BLUSH;
  l.lineLimit = 1;
  l.minimumScaleFactor = 0.7;
}

function tile(row, value, text, big) {
  const t = tileBox(row);
  const v = t.addText(typeof value === "number" ? value.toLocaleString("en-US") : String(value));
  v.font = Font.boldRoundedSystemFont(big ? 46 : 34);
  v.textColor = WHITE;
  v.minimumScaleFactor = 0.5;
  v.lineLimit = 1;
  label(t, text, big);
  t.addSpacer(null);
  return t;
}

// The newest book she added: its cover beside its title, or the title alone.
function newestTile(row, newest, cover, big) {
  const t = tileBox(row);
  const line = t.addStack();
  if (cover) {
    const img = line.addImage(cover);
    img.imageSize = new Size(big ? 46 : 36, big ? 70 : 54);
    img.cornerRadius = 4;
    line.addSpacer(12);
  }
  const words = line.addStack();
  words.layoutVertically();
  const title = words.addText(newest ? newest.title : "The next book you add shows here.");
  title.font = newest ? Font.semiboldSystemFont(big ? 18 : 15) : Font.systemFont(big ? 15 : 13);
  title.textColor = WHITE;
  title.lineLimit = 2;
  title.minimumScaleFactor = 0.8;
  words.addSpacer(4);
  label(words, "Newest addition", big);
  line.addSpacer(null);
  t.addSpacer(null);
  return t;
}

async function loadCover(newest) {
  if (!newest?.cover_url || !/^https:\/\//.test(newest.cover_url)) return null;
  try {
    const r = new Request(newest.cover_url);
    r.timeoutInterval = 10;
    return await r.loadImage();
  } catch {
    return null;
  }
}

function build(data, note, cover) {
  const big = config.widgetFamily === "extraLarge";
  const w = new ListWidget();
  w.backgroundColor = NAVY;
  w.url = APP;
  w.setPadding(18, 18, 18, 18);
  w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000); // the earliest; iPadOS decides when

  const head = w.addStack();
  const name = head.addText("Laney Belle");
  name.font = Font.italicSystemFont(big ? 30 : 24);
  name.textColor = WHITE;
  head.addSpacer(8);
  const sub = head.addText("LIBRARY");
  sub.font = Font.semiboldSystemFont(big ? 14 : 12);
  sub.textColor = BLUSH;
  head.addSpacer(null);
  w.addSpacer(big ? 16 : 12);

  if (!data) {
    const t = w.addText(note || "Open Scriptable and run this script to connect the library.");
    t.font = Font.systemFont(15);
    t.textColor = WHITE;
    w.addSpacer(null);
    return w;
  }

  const top = w.addStack();
  tile(top, data.books, "Books", big);
  top.addSpacer(10);
  tile(top, data.tbr, "To be read", big);
  w.addSpacer(10);
  const bottom = w.addStack();
  const oz = data.oz || { have: 0, of: 14 };
  tile(bottom, `${oz.have} of ${oz.of}`, "Baum's Oz books", big);
  bottom.addSpacer(10);
  newestTile(bottom, data.newest, cover, big);

  // Reading shows only once she marks books, so it never sits at zero.
  const reading = data.reading_titles || [];
  if (reading.length || data.finished_this_year > 0) {
    w.addSpacer(big ? 14 : 10);
    if (reading.length) {
      const h = w.addText("READING NOW");
      h.font = Font.semiboldSystemFont(11);
      h.textColor = SLATE;
      const t = w.addText(reading.join(" · "));
      t.font = Font.systemFont(big ? 16 : 14);
      t.textColor = WHITE;
      t.lineLimit = 1;
    }
    if (data.finished_this_year > 0) {
      const f = w.addText(`Finished in ${data.year}: ${data.finished_this_year.toLocaleString("en-US")}`);
      f.font = Font.systemFont(big ? 14 : 12);
      f.textColor = SLATE;
    }
  }
  w.addSpacer(null);
  if (note) {
    const n = w.addText(note);
    n.font = Font.systemFont(11);
    n.textColor = SLATE;
  }
  return w;
}

let data = null;
let note = "";
if (!Keychain.contains(ID_KEY) || !Keychain.contains(SECRET_KEY)) {
  if (config.runsInApp) await askForToken();
}
if (Keychain.contains(ID_KEY) && Keychain.contains(SECRET_KEY)) {
  try {
    data = await loadStats();
  } catch (err) {
    data = cached();
    note = data ? "Showing the last numbers. The library couldn't be reached." : err.message;
    // In the app, a rejected token can be entered again.
    if (config.runsInApp && /token/.test(err.message)) {
      if (await askForToken()) {
        try { data = await loadStats(); note = ""; } catch (e) { note = e.message; }
      }
    }
  }
}

const cover = data ? await loadCover(data.newest) : null;
const widget = build(data, note, cover);
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentExtraLarge();
Script.complete();
