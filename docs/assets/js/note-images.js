// Images in lesson notes. A note only holds a short id for each image; the image itself is kept in
// this browser's IndexedDB (which has far more room than the progress store) and, when the learner
// is signed in, in the "images" folder of "Python Atlas" in their own Google Drive, so it follows the
// note to their other devices. Each image is made small before it is kept.
import { progress } from "./progress.js?v=363dc0756e";
import { hasToken, AuthNeeded } from "./google.js?v=363dc0756e";
import { atlasFolders, findFiles, download, createFile, escapeQuery } from "./drive.js?v=363dc0756e";

const DB = "atlas-notes", STORE = "images";
const MAX_SIDE = 1600;          // longest side, in pixels
const TARGET = 450 * 1024;      // aim for at most this many bytes

let opening = null;
function db() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { opening = null; reject(req.error); };
    });
  }
  return opening;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = t.onabort = () => reject(t.error);
  });
}
const getLocal = (id) => tx("readonly", (s) => s.get(id)).catch(() => null);
const putLocal = (id, rec) => tx("readwrite", (s) => s.put(rec, id));
const localIds = () => tx("readonly", (s) => s.getAllKeys()).catch(() => []);

const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
const fileName = (id, blob) => `${id}.${(blob.type || "image/webp").split("/")[1] || "webp"}`;

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/** Make an image file small: at most MAX_SIDE pixels on its longest side, WebP (or JPEG), on white. */
export async function shrink(file) {
  const bmp = await createImageBitmap(file);
  let scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  let quality = 0.86;
  let best = null;
  for (let i = 0; i < 8; i++) {
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";             // transparent parts become white, like the note's page
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    let blob = await toBlob(c, "image/webp", quality);
    if (!blob || blob.type !== "image/webp") blob = await toBlob(c, "image/jpeg", quality); // browsers without WebP
    if (!blob) break;
    best = { blob, width: w, height: h };
    if (blob.size <= TARGET) break;
    if (quality > 0.62) quality -= 0.12; else scale *= 0.8;
  }
  if (bmp.close) bmp.close();
  if (!best) throw new Error("This image couldn't be read.");
  return best;
}

/** Keep a (small) image and return its id. It is sent to Drive in the background. */
export async function storeImage(blob) {
  const id = newId();
  await putLocal(id, { blob, at: Date.now(), synced: false });
  upload(id).catch(() => {});
  return id;
}

/** Keep an image that already has an id (brought across from the old accounts). */
export async function keepImage(id, blob) {
  await putLocal(id, { blob, at: Date.now(), synced: false });
  upload(id).catch(() => {});
}
export const hasLocal = async (id) => !!(await getLocal(id));

async function upload(id) {
  const rec = await getLocal(id);
  if (!rec || rec.synced) return;
  if (!progress.user() || !hasToken()) return;      // sent later, after the next sync
  const f = await atlasFolders();
  // Already there (sent by another tab, or before this device forgot it)?
  const there = await findFiles(`'${f.images}' in parents and trashed=false and appProperties has { key='image' and value='${escapeQuery(id)}' }`);
  if (!there.length) await createFile(fileName(id, rec.blob), f.images, rec.blob, { atlas: "image", image: id });
  await putLocal(id, { ...rec, synced: true });
}

/** Send any images kept while signed out or offline, now that the learner is signed in. */
export async function uploadPending(ids) {
  if (!progress.user() || !hasToken()) return;
  for (const id of ids || await localIds()) {
    try { await upload(id); } catch (e) { if (e instanceof AuthNeeded) return; /* else try again next time */ }
  }
}

const urls = new Map();
/** A URL for the image, from this device or else from Drive. Null if it can't be found. */
export function imageUrl(id) {
  if (!urls.has(id)) {
    urls.set(id, (async () => {
      let rec = await getLocal(id);
      if (!rec && progress.user() && hasToken()) {
        try {
          const f = await atlasFolders();
          const found = await findFiles(`'${f.images}' in parents and trashed=false and appProperties has { key='image' and value='${escapeQuery(id)}' }`);
          if (found.length) {
            const blob = await (await download(found[0].id)).blob();
            rec = { blob, at: Date.now(), synced: true };
            putLocal(id, rec).catch(() => {});
          }
        } catch { /* not reachable now */ }
      }
      if (!rec) { urls.delete(id); return null; }
      return URL.createObjectURL(rec.blob);
    })());
  }
  return urls.get(id);
}
