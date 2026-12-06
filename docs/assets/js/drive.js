// A small Google Drive client (adapted from Cadence's). With the drive.file permission the site can only
// see the files it made, never the rest of the learner's Drive. Everything lives in a "Python Atlas"
// folder they can open themselves: "sync" holds one progress file per device, "images" the note images.
import { gfetch, gjson, googleAccount, AuthNeeded } from "./google.js?v=363dc0756e";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";
const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

export async function findFiles(q) {
  const out = [];
  let page = "";
  do {
    const u = new URL(API + "/files");
    u.searchParams.set("q", q);
    u.searchParams.set("fields", "nextPageToken,files(id,name,modifiedTime,appProperties)");
    u.searchParams.set("pageSize", "200");
    u.searchParams.set("spaces", "drive");
    if (page) u.searchParams.set("pageToken", page);
    const r = await gjson(u.toString());
    out.push(...r.files);
    page = r.nextPageToken || "";
  } while (page);
  return out;
}

async function ensureFolder(name, parent, tag) {
  const q = `mimeType='${FOLDER}' and trashed=false and appProperties has { key='atlas' and value='${esc(tag)}' }` + (parent ? ` and '${parent}' in parents` : "");
  const found = await findFiles(q);
  if (found.length) return found.sort((a, b) => a.id.localeCompare(b.id))[0].id;
  const r = await gjson(API + "/files?fields=id", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}), appProperties: { atlas: tag } }),
  });
  return r.id;
}

async function alive(ids) {
  for (const id of [ids.root, ids.sync, ids.images]) {
    const r = await gfetch(`${API}/files/${id}?fields=trashed`);
    if (!r.ok || (await r.json()).trashed) return false;
  }
  return true;
}

const foldersKey = () => "atlas.drive.folders." + (googleAccount() || {}).sub;
let folders = null;
/** The ids of "Python Atlas", its "sync" and its "images" folders, made if needed. */
export async function atlasFolders() {
  if (folders && folders.key === foldersKey()) return folders;
  try {
    const known = JSON.parse(localStorage.getItem(foldersKey()) || "null");
    // Check once per page that the learner hasn't deleted the folders in Drive.
    if (known && known.root && known.sync && known.images && await alive(known)) return (folders = { ...known, key: foldersKey() });
  } catch (e) { if (e instanceof AuthNeeded || e instanceof TypeError) throw e; /* else look them up */ }
  const root = await ensureFolder("Python Atlas", null, "root");
  const sync = await ensureFolder("sync", root, "sync");
  const images = await ensureFolder("images", root, "images");
  folders = { root, sync, images, key: foldersKey() };
  try { localStorage.setItem(foldersKey(), JSON.stringify({ root, sync, images })); } catch { /* ignore */ }
  return folders;
}
/** Forget the saved folder ids (when a folder was deleted in Drive). */
export function forgetFolders() {
  folders = null;
  try { localStorage.removeItem(foldersKey()); } catch { /* ignore */ }
}

export async function download(id) {
  const r = await gfetch(`${API}/files/${id}?alt=media`);
  if (!r.ok) throw new Error("Drive download " + r.status);
  return r;
}

export function createFile(name, parent, blob, props = {}) {
  const meta = { name, parents: [parent], mimeType: blob.type || "application/octet-stream", appProperties: props };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
  form.append("file", blob);
  return gjson(UPLOAD + "/files?uploadType=multipart&fields=id,name,modifiedTime", { method: "POST", body: form });
}

export function updateFile(id, blob) {
  return gjson(`${UPLOAD}/files/${id}?uploadType=media&fields=id,name,modifiedTime`, {
    method: "PATCH", headers: { "Content-Type": blob.type || "application/octet-stream" }, body: blob,
  });
}

export async function trashFile(id) {
  const r = await gfetch(`${API}/files/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) });
  if (!r.ok && r.status !== 404) throw new Error("Drive trash " + r.status);
}

export const folderUrl = (id) => "https://drive.google.com/drive/folders/" + id;
export { esc as escapeQuery };
