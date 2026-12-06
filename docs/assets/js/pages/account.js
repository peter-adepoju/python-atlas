import "./common.js?v=363dc0756e";
import { $, h, toast } from "../site.js?v=363dc0756e";
import { progress, accountsOn, onAuth, onSync, syncNow, signIn, signOut, forgetDevice } from "../progress.js?v=363dc0756e";
import { googleError, onGoogle, loadGis, connect, hasToken } from "../google.js?v=363dc0756e";
import { atlasFolders, folderUrl } from "../drive.js?v=363dc0756e";
import { displayName, avatar } from "../user.js?v=363dc0756e";

function message(text, kind = "info") {
  const m = $("#auth-msg");
  m.hidden = !text;
  m.textContent = text || "";
  m.className = "auth-msg is-" + kind;
}

function stats() {
  const days = progress.all("day:").length;
  const solvedList = progress.all("ex:").filter(([, v]) => v.solved);
  const points = solvedList.reduce((a, [, v]) => a + (v.points || 0), 0);
  const card = (n, label) => h("div", { class: "stat-card" }, h("strong", {}, n), h("span", {}, label));
  $("#stats").replaceChildren(card(days, "days complete"), card(solvedList.length, "exercises solved"), card(points, "points"), card(progress.streak(), "day streak"));
}

// Signed out, progress lives on this device. Say so, and offer a way to clear it on a shared device.
function deviceNote(host) {
  if (!host || host.querySelector(".device-note")) return;
  const count = progress.all("ex:").filter(([, v]) => v && v.solved).length;
  const btn = h("button", { type: "button", class: "btn btn-quiet" }, "Forget progress on this device");
  const note = h("div", { class: "panel device-note" },
    h("h2", { class: "mini" }, "Progress on this device"),
    h("p", {}, (count ? `This browser is keeping your progress (${count} exercise${count === 1 ? "" : "s"} solved so far), ` : "This browser keeps your progress, ")
      + "so you can do a lesson bit by bit and carry on later. Sign in to keep it on every device. On a shared or borrowed computer, clear it when you've finished."),
    btn);
  btn.addEventListener("click", () => {
    if (!confirm("Remove all the progress kept in this browser? Solved exercises, code you've typed and quiz answers will be gone from this device.")) return;
    forgetDevice();
    note.querySelector("p").textContent = "Done. Nothing of your progress is kept in this browser now.";
    btn.remove();
  });
  host.append(note);
}

// Accounts used to be kept elsewhere; progress from an old account on this device has been brought across.
function movedNote(host, signedIn) {
  host.querySelector(".moved-note")?.remove();
  let moved = null;
  try { moved = JSON.parse(localStorage.getItem("atlas.legacy.moved") || "null"); } catch { /* none */ }
  if (!moved) return;
  const close = h("button", { type: "button", class: "btn btn-quiet btn-sm" }, "OK");
  const who = moved.email ? ` (${moved.email})` : "";
  const note = h("div", { class: "panel moved-note" },
    h("h2", { class: "mini" }, "Your old account's progress is here"),
    h("p", {}, signedIn
      ? `Sign-in now works through Google, and your progress is kept in your own Google Drive. Everything from your old account${who} has been added to this one.`
      : `Sign-in now works through Google, and your progress is kept in your own Google Drive. Everything from your old account${who} is on this device now. Sign in with Google to keep it on every device.`),
    close);
  close.addEventListener("click", () => { try { localStorage.removeItem("atlas.legacy.moved"); } catch { /* ignore */ } note.remove(); });
  host.prepend(note);
}

if (!accountsOn()) {
  $("#acct-off").hidden = false;
  deviceNote($("#acct-off"));
} else {
  loadGis().catch(() => {});   // ready before the click, so Google's window may open
  onAuth((user) => {
    $("#acct-signin").hidden = !!user;
    $("#acct-in").hidden = !user;
    if (!user) { deviceNote($("#acct-signin .auth-card")); movedNote($("#acct-signin .auth-card"), false); return; }
    $("#p-name").textContent = displayName(user);
    $("#p-email").textContent = user.email || "";
    avatar(user, $("#p-avatar"));
    const own = progress.get("profile:name");
    if (document.activeElement !== $("#name-edit")) $("#name-edit").value = own || user.user_metadata.full_name || "";
    movedNote($("#acct-in"), true);
    stats();
  });
  progress.subscribe(() => { if (progress.user()) stats(); });
  onGoogle(() => { const e = googleError(); message(e, "error"); });

  // Show whether this device's progress is saved to Drive, so nothing is ever a mystery.
  onSync((s) => {
    const dot = $("#sync-dot"), text = $("#sync-text");
    if (!dot) return;
    dot.className = "sync-dot is-" + s.status;
    const when = s.last ? new Date(s.last).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    text.textContent = {
      synced: `Progress saved to your Google Drive${when ? " at " + when : ""}. It appears on every device where you sign in with this Google account.`,
      pending: "Saving your progress to your Google Drive…",
      paused: "Google's sign-in lasts an hour, so syncing is paused. Press Sync now (or tap anywhere) to carry on. Your progress is safe on this device.",
      offline: `You're offline. ${s.pending ? `${s.pending} change${s.pending === 1 ? "" : "s"} will be saved` : "Your progress will be saved"} to your Drive when you're back online.`,
      error: `Couldn't reach your Google Drive (${s.error}). Your progress is safe on this device and will be sent when the connection works.`,
      off: "Checking your saved progress…",
    }[s.status] || "";
    if (s.status === "synced") showFolder();
  });
  $("#sync-now").onclick = async () => {
    const b = $("#sync-now");
    b.disabled = true;
    if (!hasToken()) await connect();      // straight from the click, so Google's window may open
    await syncNow();
    b.disabled = false;
  };
  $("#google").onclick = async () => {
    message("");
    const ok = await signIn();
    if (!ok && googleError()) message(googleError(), "error");
  };
  $("#name-form").onsubmit = (e) => {
    e.preventDefault();
    progress.set("profile:name", $("#name-edit").value.trim());
    toast("Name saved", "ok");
  };
  $("#signout").onclick = () => signOut();
}

let folderShown = false;
async function showFolder() {
  if (folderShown) return;
  try {
    const f = await atlasFolders();
    const a = $("#drive-folder");
    a.href = folderUrl(f.root);
    a.hidden = false;
    folderShown = true;
  } catch { /* shown next time */ }
}

$("#export").onclick = () => {
  const blob = new Blob([progress.export()], { type: "application/json" });
  const a = h("a", { href: URL.createObjectURL(blob), download: "python-atlas-progress.json" });
  document.body.append(a); a.click(); a.remove();
};
$("#import").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try { progress.import(await f.text()); toast("Progress loaded", "ok"); } catch { toast("That file couldn't be read."); }
};
