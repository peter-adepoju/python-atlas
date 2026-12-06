// Images in lesson notes. A note only holds a short id for each image; the image itself is kept in
// this browser's IndexedDB (which has far more room than the progress store) and, when the learner
// is signed in, in their own private folder of the "note-images" bucket in Supabase Storage, so it
// follows the note to their other devices. Each image is made small before it is kept.
import { progress, getClient } from "./progress.js?v=437304b0e2";

const DB = "atlas-notes", STORE = "images", BUCKET = "note-images";
const MAX_SIDE = 1600;          // longest side, in pixels
const TARGET = 450 * 1024;      // aim for at most this many bytes (the bucket allows 1 MB)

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
const remotePath = (uid, id) => `${uid}/${id}`;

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

/** Keep a (small) image and return its id. It is sent to the account in the background. */
export async function storeImage(blob) {
  const id = newId();
  await putLocal(id, { blob, at: Date.now(), synced: false });
  upload(id).catch(() => {});
  return id;
}

async function upload(id) {
  const rec = await getLocal(id);
  if (!rec || rec.synced) return;
  const client = await getClient();     // also loads the sign-in session
  const user = progress.user();
  if (!client || !user) return;
  const { error } = await client.storage.from(BUCKET)
    .upload(remotePath(user.id, id), rec.blob, { contentType: rec.blob.type || "image/webp", upsert: true });
  if (error) throw error;
  await putLocal(id, { ...rec, synced: true });
}

/** Send any images kept while signed out or offline, now that the learner is signed in. */
export async function uploadPending(ids) {
  if (!(await getClient()) || !progress.user()) return;
  for (const id of ids || await localIds()) {
    try { await upload(id); } catch { /* try again next time */ }
  }
}

const urls = new Map();
/** A URL for the image, from this device or else from the account. Null if it can't be found. */
export function imageUrl(id) {
  if (!urls.has(id)) {
    urls.set(id, (async () => {
      let rec = await getLocal(id);
      if (!rec) {
        const client = await getClient();
        const user = progress.user();
        if (client && user) {
          const { data, error } = await client.storage.from(BUCKET).download(remotePath(user.id, id));
          if (!error && data) {
            rec = { blob: data, at: Date.now(), synced: true };
            putLocal(id, rec).catch(() => {});
          }
        }
      }
      if (!rec) { urls.delete(id); return null; }
      return URL.createObjectURL(rec.blob);
    })());
  }
  return urls.get(id);
}
