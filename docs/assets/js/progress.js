// Progress is stored on this device first and copied to the learner's own Google Drive when signed in.
//
// Each account has its own space on the device. Signing out removes the account's copy from the
// device (after saving anything unsent), so the next person sees nothing of it.
//
// When nobody is signed in, progress is kept on this device (localStorage), so a lesson can be
// done bit by bit: close the page, come back tomorrow, and everything solved or typed so far is
// still there. On a shared or borrowed device, "Forget progress on this device" on the account
// page clears it. Progress made before signing in is added to the account you sign in to.
//
// Sync works like Cadence's: each device keeps its own file in "Python Atlas/sync" in the learner's
// Drive ("device-<id>.json", the whole progress store) and reads the other devices' files. Only one
// device ever writes a given file, so devices can't overwrite each other. Every key carries the time
// it was last changed, and merging keeps the newest value of each key.
import { today } from "./site.js?v=461e8854da";
import { googleAccount, googleReady, onGoogle, connect, disconnect, hasToken, AuthNeeded, resumeOnNextTap } from "./google.js?v=461e8854da";
import { atlasFolders, forgetFolders, findFiles, download, createFile, updateFile, trashFile } from "./drive.js?v=461e8854da";

const GUEST = "atlas.progress.guest";
const LEGACY = "atlas.progress.v1";   // the old signed-out space, kept on the device until sign-in
const userKey = (sub) => "atlas.progress.g." + sub;
const store = () => localStorage;
// Earlier versions kept signed-out progress only for the browser session; bring any of it across.
(function keepSessionProgress() {
  try {
    for (const k of [GUEST, GUEST + ".dirty"]) {
      const old = sessionStorage.getItem(k);
      if (old === null) continue;
      if (k === GUEST) {
        const merged = JSON.parse(localStorage.getItem(k) || "{}");
        for (const [key, e] of Object.entries(JSON.parse(old) || {})) if (!merged[key] || merged[key].t < e.t) merged[key] = e;
        localStorage.setItem(k, JSON.stringify(merged));
      } else if (localStorage.getItem(k) === null) {
        localStorage.setItem(k, old);
      }
      sessionStorage.removeItem(k);
    }
  } catch { /* storage blocked */ }
})();

const subs = new Set();
let account = googleAccount();        // who is signed in, known at once from the saved sign-in
let KEY = account ? userKey(account.sub) : GUEST;
let user = null;
const dirty = new Set();              // keys changed here and not yet in this device's Drive file
let state = load();

function load(key = KEY) {
  try {
    const found = JSON.parse(store().getItem(key));
    if (found) return found;
    if (key === GUEST) return JSON.parse(localStorage.getItem(LEGACY)) || {};
    return {};
  } catch { return {}; }
}
function save() {
  try { store().setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
}
function emit(key) { subs.forEach((f) => f(key)); }

/** The signed-in learner, shaped as the pages expect: { id, email, user_metadata: { full_name, avatar_url } }. */
function makeUser() {
  if (!account) return null;
  const own = state["profile:name"] && state["profile:name"].v;
  return { id: account.sub, email: account.email, user_metadata: { full_name: own || account.name, avatar_url: account.picture } };
}
user = makeUser();

export const progress = {
  get(key) { return state[key] ? state[key].v : undefined; },
  all(prefix) {
    return Object.entries(state).filter(([k]) => k.startsWith(prefix)).map(([k, e]) => [k, e.v]);
  },
  set(key, value) {
    state[key] = { v: value, t: Date.now() };
    save(); emit(key);
    markDirty(key);
    if (key === "profile:name") { user = makeUser(); authSubs.forEach((f) => f(user)); }
    if (user) schedulePush();
  },
  /** Merge-update an object value, keeping the best numbers where it makes sense. */
  update(key, fn) { this.set(key, fn(this.get(key))); },
  subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  user: () => user,

  /** Record that the learner did something today (for the streak and heatmap). */
  activity(points = 1) {
    const k = "act:" + today();
    const cur = this.get(k) || { pts: 0 };
    this.set(k, { pts: cur.pts + points });
  },
  streak() {
    const days = new Set(this.all("act:").map(([k]) => k.slice(4)));
    let n = 0;
    const d = new Date();
    const fmt = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    if (!days.has(fmt(d))) d.setDate(d.getDate() - 1); // today not started yet: count up to yesterday
    while (days.has(fmt(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  },
  export() { return JSON.stringify(state, null, 1); },
  import(text) { return mergeIn(JSON.parse(text)); },
};

/** Add entries ({ key: { v, t } }) from a file or another store, keeping the newer of each. Returns how many changed. */
export function mergeIn(incoming, { fromSync = false } = {}) {
  let n = 0;
  for (const [k, e] of Object.entries(incoming || {})) {
    if (!e || typeof e.t !== "number") continue;
    if (!state[k] || state[k].t < e.t) {
      state[k] = e;
      n++;
      if (!fromSync) { dirty.add(k); edits++; }
    }
  }
  if (n) {
    save();
    if (!fromSync) saveDirty();
    emit("*");
    if (account && incoming["profile:name"] && state["profile:name"] === incoming["profile:name"]) {
      user = makeUser();
      authSubs.forEach((f) => f(user));
    }
    if (!fromSync && user) schedulePush();
  }
  return n;
}

// ------------------------------------------------------------ Drive sync

const dirtyKey = () => KEY + ".dirty";
const metaKey = () => "atlas.sync.meta." + (account ? account.sub : "");
const DEVICE = (() => {
  try {
    let id = localStorage.getItem("atlas.device");
    if (!id) { id = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join(""); localStorage.setItem("atlas.device", id); }
    return id;
  } catch { return "unknown"; }
})();
const STALE = 60 * 86400000;     // files of devices not seen for 60 days are removed once merged

const sync = { status: "off", last: 0, error: "" };
const syncSubs = new Set();
const afterSync = new Set();
let pushTimer = null;
let lastRun = 0;
let edits = 0;                    // counts local changes, to know if any came in during an upload

(function loadDirty() {
  try { (JSON.parse(store().getItem(dirtyKey())) || []).forEach((k) => dirty.add(k)); } catch { /* ignore */ }
})();
function saveDirty() {
  try { store().setItem(dirtyKey(), JSON.stringify([...dirty])); } catch { /* ignore */ }
}
function setSync(status, error = "") {
  sync.status = status;
  sync.error = error;
  if (status === "synced") sync.last = Date.now();
  syncSubs.forEach((f) => f({ ...sync, pending: dirty.size }));
}
export function onSync(fn) { syncSubs.add(fn); fn({ ...sync, pending: dirty.size }); return () => syncSubs.delete(fn); }
/** Run something after each successful sync (note images use it to send pictures waiting to go). */
export function whenSynced(fn) { afterSync.add(fn); return () => afterSync.delete(fn); }

function markDirty(key) { dirty.add(key); edits++; saveDirty(); }

function schedulePush(delay = 2500) {
  clearTimeout(pushTimer);
  if (!user) return;
  if (sync.status !== "paused") setSync("pending");
  pushTimer = setTimeout(() => syncNow(), delay);
}

function loadMeta() {
  try { return JSON.parse(localStorage.getItem(metaKey())) || { seen: {} }; } catch { return { seen: {} }; }
}
const saveMeta = (m) => { try { localStorage.setItem(metaKey(), JSON.stringify(m)); } catch { /* ignore */ } };

async function driveSync() {
  const f = await atlasFolders();
  const m = loadMeta();
  let files;
  try { files = await findFiles(`'${f.sync}' in parents and trashed=false`); }
  catch (e) { if (e instanceof AuthNeeded) throw e; forgetFolders(); throw e; }
  const mineName = `device-${DEVICE}.json`;
  // Two tabs can both make this device's file the first time: keep one, read and remove the others.
  const own = files.filter((x) => x.name === mineName).sort((a, b) => a.id.localeCompare(b.id));
  const mine = own[0];
  let pulled = 0;
  for (const x of files) {
    if (x === mine || !x.name.startsWith("device-")) continue;
    if (m.seen[x.id] === x.modifiedTime) continue;
    try {
      const j = await (await download(x.id)).json();
      if (j && j.data) pulled += mergeIn(j.data, { fromSync: true });
      m.seen[x.id] = x.modifiedTime;
    } catch (e) { if (e instanceof AuthNeeded) throw e; /* a broken file shouldn't stop the rest */ }
  }
  for (const id of Object.keys(m.seen)) if (!files.some((x) => x.id === id)) delete m.seen[id];

  const needUpload = dirty.size || !mine || (pulled && (!m.uploadedAt || Date.now() - m.uploadedAt > 86400000));
  if (needUpload) {
    const v = edits;
    const sent = new Set(dirty);
    const blob = new Blob([JSON.stringify({ app: "python-atlas", v: 1, device: DEVICE, at: new Date().toISOString(), data: state })], { type: "application/json" });
    if (mine) await updateFile(mine.id, blob);
    else await createFile(mineName, f.sync, blob, { atlas: "device", device: DEVICE });
    m.uploadedAt = Date.now();
    if (v === edits) dirty.clear(); else sent.forEach((k) => dirty.delete(k));
    saveDirty();
    // This device's file now holds everything, so duplicates and long-unused devices' files can go.
    for (const x of files) {
      if (x === mine || !x.name.startsWith("device-")) continue;
      const dup = x.name === mineName;
      if (dup || (Date.now() - Date.parse(x.modifiedTime) > STALE && m.seen[x.id] === x.modifiedTime)) {
        await trashFile(x.id).catch(() => {});
        delete m.seen[x.id];
      }
    }
  }
  saveMeta(m);
}

let running = null;
let again = false;
/** Fetch what other devices saved and send what's waiting, now. */
export function syncNow() {
  clearTimeout(pushTimer);
  if (running) { again = true; return running; }
  running = (async () => {
    do { again = false; await runOnceLocked(); } while (again);
  })().finally(() => { running = null; });
  return running;
}
// Tabs on the same device take turns, so they never upload this device's file at the same time.
function runOnceLocked() {
  return navigator.locks ? navigator.locks.request("atlas-sync", runOnce) : runOnce();
}

async function runOnce() {
  if (!user) { setSync("off"); return; }
  if (navigator.onLine === false) { setSync("offline"); return; }
  if (!hasToken()) { setSync("paused"); resumeOnNextTap(() => syncNow()); return; }
  setSync("pending");
  try {
    await driveSync();
    lastRun = Date.now();
    setSync("synced");
    afterSync.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
    // Note images kept while signed out or offline go to Drive now (a small module, loaded once).
    import("./note-images.js?v=461e8854da").then((m) => m.uploadPending()).catch(() => {});
  } catch (e) {
    if (e instanceof AuthNeeded) { setSync("paused"); resumeOnNextTap(() => syncNow()); return; }
    if (navigator.onLine === false || e instanceof TypeError) { setSync("offline"); return; }
    console.warn("Progress sync failed", e);
    setSync("error", String(e.message || e).slice(0, 200));
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => syncNow(), 30000);
  }
}

/** Use the space for this account (or the signed-out space), bringing signed-out progress along. */
function switchTo(acc) {
  account = acc;
  const key = acc ? userKey(acc.sub) : GUEST;
  if (key !== KEY) {
    KEY = key;
    state = load();
    dirty.clear();
    try { (JSON.parse(store().getItem(dirtyKey())) || []).forEach((k) => dirty.add(k)); } catch { /* ignore */ }
  }
  if (acc) {
    // Progress made while signed out (or saved on the device by older versions of the site) joins
    // the account, and leaves the signed-out space.
    let legacy = {};
    try { legacy = JSON.parse(localStorage.getItem(LEGACY)) || {}; } catch { /* ignore */ }
    for (const guest of [legacy, load(GUEST)]) {
      for (const k of Object.keys(guest)) if (!state[k] || state[k].t < guest[k].t) { state[k] = guest[k]; dirty.add(k); }
    }
    try {
      for (const k of [LEGACY, LEGACY + ".dirty", "atlas.progress.dirty", GUEST, GUEST + ".dirty"]) localStorage.removeItem(k);
    } catch { /* ignore */ }
    saveDirty();
    save();
  }
  user = makeUser();
  emit("*");
  authSubs.forEach((f) => f(user));
}

// Signed in or out (here or in another tab).
onGoogle(({ account: acc }) => {
  const was = account && account.sub;
  const now = acc && acc.sub;
  if (was === now) return;
  if (!now) {
    // Signed out in another tab: this tab follows, and the account's copy is already gone.
    switchTo(null);
    setSync("off");
    return;
  }
  switchTo(acc);
  syncNow();
});

/** Sign in with Google (call it from a click). Progress on this device joins the account. */
export async function signIn() {
  return connect({ prompt: googleAccount() ? "" : "select_account" });
}

/** Sign out: save anything unsent, then remove this account's progress from the device. */
export async function signOut() {
  if (!user) return;
  if (hasToken()) await syncNow();
  if (dirty.size && !confirm(`${dirty.size} recent change${dirty.size === 1 ? " hasn't" : "s haven't"} reached your Google Drive yet (you may be offline). If you sign out now, ${dirty.size === 1 ? "it" : "they"} will be lost. Sign out anyway?`)) return;
  const mine = KEY, meta = metaKey();
  try { for (const k of [mine, mine + ".dirty", meta]) localStorage.removeItem(k); } catch { /* ignore */ }
  forgetFolders();
  disconnect();          // tells onGoogle, which switches to the signed-out space
}

/** Save now: on this device at once, and to Drive if signed in. Says where it went. */
export async function saveNow() {
  save();
  if (user && hasToken()) {
    await syncNow();
    return dirty.size ? "device" : "account";
  }
  return "device";
}

/** Signed out only: remove the progress kept on this device (for shared or borrowed devices). */
export function forgetDevice() {
  if (user) return false;
  try {
    for (const k of [GUEST, GUEST + ".dirty", LEGACY, LEGACY + ".dirty", "atlas.progress.dirty"]) localStorage.removeItem(k);
  } catch { /* ignore */ }
  state = {};
  dirty.clear();
  emit("*");
  return true;
}

const authSubs = new Set();
export function onAuth(fn) { authSubs.add(fn); fn(user); return () => authSubs.delete(fn); }
/** Accounts are available on this copy of the course (a Google client ID is set). */
export const accountsOn = googleReady;

// Keep in step: when the page comes back into view, every two minutes while it's open, and when
// the connection returns. When the page is hidden (switching apps, closing a tab), send what's waiting.
function maybeSync() { if (user && Date.now() - lastRun > 15000) syncNow(); }
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") { if (user && dirty.size && hasToken()) syncNow(); }
  else maybeSync();
});
addEventListener("focus", maybeSync);
addEventListener("online", () => { if (user) syncNow(); });
addEventListener("offline", () => { if (user) setSync("offline"); });
// Another tab on this device saved something: take it from shared storage.
addEventListener("storage", (e) => {
  if (e.key === KEY) { state = load(); emit("*"); }
  if (e.key === dirtyKey()) { try { (JSON.parse(e.newValue) || []).forEach((k) => dirty.add(k)); } catch { /* ignore */ } }
});
setInterval(() => { if (document.visibilityState === "visible") maybeSync(); }, 120000);
if (user) setTimeout(() => syncNow(), 0);

// Before December 2026 accounts had their own space on the device ("atlas.progress.u.<id>", with an
// "sb-...-auth-token" sign-in). That service is closed; any such copy joins this device's progress once.
try {
  const old = Object.keys(localStorage).filter((k) => /^atlas\.progress\.u\.[^.]+$/.test(k));
  for (const k of old) {
    try { mergeIn(JSON.parse(localStorage.getItem(k) || "{}")); } catch { /* unreadable: skip */ }
    localStorage.removeItem(k);
    localStorage.removeItem(k + ".dirty");
  }
  for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token$/.test(k)) localStorage.removeItem(k);
} catch { /* storage blocked */ }
