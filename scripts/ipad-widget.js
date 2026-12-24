// Laney Belle Library: a Home Screen widget for the Scriptable app on iPad.
// Shows books in the library, the TBR count, how many she's reading and how
// many she's finished this year, with up to three titles she's reading.
// Made for the large and extra large sizes. A tap opens the library app.
//
// Setup (once, on the iPad): paste this whole file into a new Scriptable
// script named "Laney Belle Library" and tap Run. It asks for the iPad widget
// service token's Client ID and Client Secret and keeps them in this iPad's
// keychain, never in the script. README, "iPad widget", has the steps.
//
// Scriptable docs used: ListWidget, WidgetStack, WidgetText, Request,
// Keychain, Alert, FileManager, config, Script (docs.scriptable.app).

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

function tile(row, value, label, big) {
  const t = row.addStack();
  t.layoutVertically();
  t.backgroundColor = new Color("#FFFFFF", 0.08);
  t.cornerRadius = 16;
  t.setPadding(12, 14, 12, 14);
  const v = t.addText(Number(value).toLocaleString("en-US"));
  v.font = Font.boldRoundedSystemFont(big ? 46 : 34);
  v.textColor = WHITE;
  v.minimumScaleFactor = 0.5;
  v.lineLimit = 1;
  const l = t.addText(label.toUpperCase());
  l.font = Font.semiboldSystemFont(big ? 13 : 11);
  l.textColor = BLUSH;
  t.addSpacer(null);
  return t;
}

function build(data, note) {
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
  tile(bottom, data.reading, "Reading now", big);
  bottom.addSpacer(10);
  tile(bottom, data.finished_this_year, `Finished in ${data.year}`, big);

  if (data.reading_titles?.length) {
    w.addSpacer(big ? 16 : 12);
    const h = w.addText("READING NOW");
    h.font = Font.semiboldSystemFont(11);
    h.textColor = SLATE;
    for (const title of data.reading_titles) {
      const t = w.addText(title);
      t.font = Font.systemFont(big ? 16 : 14);
      t.textColor = WHITE;
      t.lineLimit = 1;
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

const widget = build(data, note);
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentExtraLarge();
Script.complete();
