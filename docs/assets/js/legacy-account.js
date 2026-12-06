// Accounts used to live with Supabase (sign-in with Google or with an email and password). A device that
// is still signed in that way brings everything across, once: the account's copy on this device, what the
// account held online, and the images in its notes. It all becomes this device's progress (or joins the
// Google account signed in now), and the old sign-in is forgotten. Signing in with Google then keeps it
// in the learner's own Drive.
import { SITE } from "./site.js?v=363dc0756e";
import { progress, mergeIn } from "./progress.js?v=363dc0756e";

const OLD_SPACE = (id) => "atlas.progress.u." + id;

function oldSession() {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (/^sb-.*-auth-token$/.test(k)) {
      try { return { key: k, user: JSON.parse(localStorage.getItem(k)).user || null }; } catch { return { key: k, user: null }; }
    }
  }
  return null;
}

let busy = false;
export async function bringAcross() {
  if (busy) return;
  busy = true;
  try {
    const old = oldSession();
    if (!old) return;
    const id = old.user && old.user.id;
    let moved = 0;
    // 1. The account's copy on this device.
    if (id) {
      try { moved += mergeIn(JSON.parse(localStorage.getItem(OLD_SPACE(id)) || "{}")); } catch { /* unreadable: skip */ }
      localStorage.removeItem(OLD_SPACE(id));
      localStorage.removeItem(OLD_SPACE(id) + ".dirty");
    }
    // 2. What the account held online, and its note images. Needs the old service to still answer.
    if (SITE.supabaseUrl && SITE.supabaseKey && navigator.onLine !== false) {
      const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
      const client = createClient(SITE.supabaseUrl, SITE.supabaseKey, { auth: { persistSession: true, detectSessionInUrl: false } });
      const { data } = await client.auth.getSession();
      const session = data && data.session;
      if (session) {
        const rows = {};
        for (let from = 0; ; from += 1000) {
          const { data: page, error } = await client.from("progress").select("key,value,updated_at").eq("user_id", session.user.id).range(from, from + 999);
          if (error) throw error;
          for (const r of page) rows[r.key] = { v: r.value, t: Date.parse(r.updated_at) };
          if (page.length < 1000) break;
        }
        moved += mergeIn(rows);
        await moveImages(client, session.user.id);
        await client.auth.signOut({ scope: "local" }).catch(() => {});
      }
    }
    localStorage.removeItem(old.key);
    try {
      localStorage.setItem("atlas.legacy.moved", JSON.stringify({ email: (old.user && old.user.email) || "", at: Date.now(), moved }));
    } catch { /* ignore */ }
  } catch (e) {
    console.warn("Couldn't bring the old account across yet; trying again next time.", e);
  } finally { busy = false; }
}

async function moveImages(client, uid) {
  const ids = new Set();
  for (const [, note] of progress.all("note:")) {
    for (const o of (note && note.ops) || []) if (o.insert && o.insert["note-image"]) ids.add(o.insert["note-image"].id);
  }
  if (!ids.size) return;
  const { hasLocal, keepImage } = await import("./note-images.js?v=363dc0756e");
  for (const id of ids) {
    if (await hasLocal(id)) continue;
    const { data, error } = await client.storage.from("note-images").download(`${uid}/${id}`);
    if (!error && data) await keepImage(id, data).catch(() => {});
  }
}
