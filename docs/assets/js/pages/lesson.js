// The shorter lesson (prototype): a 45-minute core page and a separate, optional "More practice" page.
import "./common.js?v=e33dd2aedb";
import { $, $$, pageData, toast } from "../site.js?v=e33dd2aedb";
import { mountConsoles } from "../console.js?v=e33dd2aedb";
import { mountQuizzes, mountParsons } from "../quiz.js?v=e33dd2aedb";
import { mountWidgets } from "../widgets/index.js?v=e33dd2aedb";
import { progress } from "../progress.js?v=e33dd2aedb";
import { ensure } from "../runtime.js?v=e33dd2aedb";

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

  const done = $("#v2-done");
  const meter = () => {
    const n = data.core.filter(solved).length;
    const label = $("#v2-progress");
    if (label) label.textContent = data.core.length ? `${n} of ${data.core.length} exercises` : "";
    if (done && progress.get("day:" + data.id)) { done.textContent = "Done for today ✓"; done.classList.add("is-done"); }
  };
  meter();
  progress.subscribe(meter);

  if (done) done.addEventListener("click", () => {
    const left = data.core.filter((id) => !solved(id)).length;
    if (left && !confirm(`${left} of today's ${data.core.length} exercises ${left === 1 ? "is" : "are"} still open. Mark today done anyway?`)) return;
    progress.set("day:" + data.id, { done: true, at: Date.now() });
    progress.activity(5);
    toast("Done for today. See you tomorrow.", "ok");
  });
}

if (window.CodeMirror) start();
else addEventListener("load", start);
