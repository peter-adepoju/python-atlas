// The shorter lesson (prototype): a 45-minute core page and a separate, optional "More practice" page.
import "./common.js?v=437304b0e2";
import { $, $$, h, pageData, toast, SITE } from "../site.js?v=437304b0e2";
import { mountConsoles } from "../console.js?v=437304b0e2";
import { mountQuizzes, mountParsons } from "../quiz.js?v=437304b0e2";
import { mountWidgets } from "../widgets/index.js?v=437304b0e2";
import { progress } from "../progress.js?v=437304b0e2";
import { ensure } from "../runtime.js?v=437304b0e2";
import { noteEditor, exportButtons } from "../notes.js?v=437304b0e2";

const data = pageData("day-data");
const solved = (id) => !!(progress.get("ex:" + id) || {}).solved;

function start() {
  mountConsoles();
  mountQuizzes();
  mountParsons();
  mountWidgets();
  setTimeout(() => ensure().catch(() => {}), 400);
  progress.set("last:day", { id: data.id });

  // Contents: a small list that opens under the bar, and closes when a section is chosen.
  const btn = $(".v2-contents"), toc = $("#v2-toc");
  if (btn && toc) {
    const show = (open) => { toc.hidden = !open; btn.setAttribute("aria-expanded", String(open)); };
    btn.addEventListener("click", () => show(toc.hidden));
    $$("a", toc).forEach((a) => a.addEventListener("click", () => show(false)));
    addEventListener("keydown", (e) => { if (e.key === "Escape") show(false); });
  }

  notesPanel();

  const done = $("#v2-done");
  const meter = () => {
    const n = data.core.filter(solved).length;
    const label = $("#v2-progress");
    if (label) label.textContent = data.core.length ? `${n} of ${data.core.length} exercise${data.core.length === 1 ? "" : "s"}` : "";
    if (done && progress.get("day:" + data.id)) { done.textContent = "Done for today ✓"; done.classList.add("is-done"); }
  };
  meter();
  progress.subscribe(meter);

  if (done) done.addEventListener("click", () => {
    const left = data.core.filter((id) => !solved(id)).length;
    const open = data.core.length === 1 ? "Today's exercise is still open." : `${left} of today's ${data.core.length} exercises ${left === 1 ? "is" : "are"} still open.`;
    if (left && !confirm(`${open} Mark today done anyway?`)) return;
    progress.set("day:" + data.id, { done: true, at: Date.now() });
    progress.activity(5);
    toast("Done for today. See you tomorrow.", "ok");
  });
}

// The notes panel's width, in pixels: dragged on its left edge, kept between lessons.
const NOTES_MIN = 320;
const notesMax = () => Math.max(NOTES_MIN, window.innerWidth - 360);
function setWidth(px, keep = true) {
  const w = Math.round(Math.min(notesMax(), Math.max(NOTES_MIN, px)));
  document.documentElement.style.setProperty("--nb-w", w + "px");
  if (keep) { try { localStorage.setItem("atlas.notes.width", String(w)); } catch { /* storage blocked */ } }
  return w;
}
function resizeHandle() {
  const handle = h("button", { type: "button", class: "nb-resize", role: "separator", "aria-orientation": "vertical",
    "aria-label": "Resize notes (drag, or use the arrow keys; double-click to reset)", title: "Drag to resize" });
  const now = () => handle.parentElement.getBoundingClientRect().width;
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("nb-resizing");
    const move = (ev) => setWidth(window.innerWidth - ev.clientX);
    const up = () => {
      document.body.classList.remove("nb-resizing");
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  });
  handle.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 120 : 40;
    if (e.key === "ArrowLeft") { e.preventDefault(); setWidth(now() + step); }
    if (e.key === "ArrowRight") { e.preventDefault(); setWidth(now() - step); }
  });
  handle.addEventListener("dblclick", () => {
    document.documentElement.style.removeProperty("--nb-w");
    try { localStorage.removeItem("atlas.notes.width"); } catch { /* storage blocked */ }
  });
  // A width kept from a wider window still leaves room for the lesson.
  window.addEventListener("resize", () => { if (document.documentElement.style.getPropertyValue("--nb-w")) setWidth(now(), false); });
  return handle;
}

// Notes: a panel beside the lesson (a full-screen sheet on a phone), with the same note as the notebook.
function notesPanel() {
  const btn = $(".v2-notes");
  if (!btn) return;
  const info = { id: data.id, title: data.title, where: `Week ${data.week}, Day ${data.day}` };
  let panel = null, editor = null;
  const show = async (open, focus = true) => {
    if (open && !panel) {
      const host = h("div", { class: "nb-drawer-body" });
      const close = h("button", { type: "button", class: "nb-close", "aria-label": "Close notes", onclick: () => show(false) }, "×");
      panel = h("aside", { class: "nb-drawer", id: "nb-drawer", "aria-label": "Your notes" },
        h("div", { class: "nb-drawer-head" }, h("strong", {}, "Your notes"),
          h("a", { href: `${SITE.root}notebook.html#${data.id}`, class: "nb-drawer-all" }, "Notebook"), close),
        host, h("div", { class: "nb-drawer-foot" }, ...exportButtons(() => editor, info)));
      panel.prepend(resizeHandle());
      document.body.append(panel);
      panel.addEventListener("keydown", (e) => { if (e.key === "Escape") show(false); });
      try { editor = await noteEditor(host, { ...info, compact: true }); }
      catch { host.replaceChildren(h("p", { class: "nb-loading" }, "Notes couldn't load. Check your connection and try again.")); panel.remove(); panel = null; return; }
    }
    if (!panel) return;
    panel.hidden = !open;
    document.body.classList.toggle("notes-open", open);
    btn.setAttribute("aria-expanded", String(open));
    try { localStorage.setItem("atlas.notes.open", open ? "1" : ""); } catch { /* storage blocked */ }
    if (open && editor && focus) editor.quill.focus();
    if (!open && editor) { editor.save(); btn.focus(); }
  };
  btn.addEventListener("click", () => show(!(panel && !panel.hidden)));
  try { const w = +localStorage.getItem("atlas.notes.width"); if (w) setWidth(w, false); } catch { /* storage blocked */ }
  // Keep the panel open from one lesson to the next on a wide screen, if it was left open.
  try { if (localStorage.getItem("atlas.notes.open") && matchMedia("(min-width: 1180px)").matches) show(true, false); } catch { /* storage blocked */ }
}

if (window.CodeMirror) start();
else addEventListener("load", start);
