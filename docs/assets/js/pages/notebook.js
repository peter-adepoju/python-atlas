// The notebook: every lesson note in one place, each on a full page.
import "./common.js?v=437304b0e2";
import { $, h, SITE } from "../site.js?v=437304b0e2";
import { progress } from "../progress.js?v=437304b0e2";
import { noteEditor, exportButtons, allNotes } from "../notes.js?v=437304b0e2";

// "120 words", "2 images" or "45 words, 1 image".
function size(n) {
  const pics = (n.ops || []).filter((o) => o.insert && o.insert["note-image"]).length;
  const parts = [];
  if (n.words || !pics) parts.push(`${n.words || 0} word${n.words === 1 ? "" : "s"}`);
  if (pics) parts.push(`${pics} image${pics === 1 ? "" : "s"}`);
  return parts.join(", ");
}

const course = await (await fetch(SITE.root + "assets/data/course.json")).json();
const built = new Set(course.built);
const days = new Map();
for (const w of course.weeks) for (const d of w.days) if (built.has(d.id)) days.set(d.id, { ...d, week: w.week, weekTitle: w.title });
const where = (d) => `Week ${d.week}, Day ${d.day}`;

const list = $("#nb-notes"), pick = $("#nb-day"), host = $("#nb-host"), head = $("#nb-head");
let editor = null, current = null;

// The lesson picker, grouped by week.
let group = null, lastWeek = 0;
for (const d of days.values()) {
  if (d.week !== lastWeek) { group = h("optgroup", { label: `Week ${d.week}: ${d.weekTitle}` }); pick.append(group); lastWeek = d.week; }
  group.append(h("option", { value: d.id }, `Day ${d.day}: ${d.title}`));
}
pick.addEventListener("change", () => { if (pick.value) location.hash = pick.value; });

function drawList() {
  const notes = allNotes().filter((n) => days.has(n.id));
  const fmt = (t) => t ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
  list.replaceChildren(...notes.map((n) => {
    const d = days.get(n.id);
    return h("li", {}, h("a", { href: "#" + n.id, class: n.id === current ? "is-here" : "", "aria-current": n.id === current ? "page" : null },
      h("strong", {}, d.title), h("span", {}, `${where(d)} · ${size(n)} · ${fmt(n.at)}`)));
  }));
  if (!notes.length) list.append(h("li", { class: "nb-none" }, "No notes yet."));
}

async function open(id) {
  const d = days.get(id);
  if (!d || id === current) return;
  if (editor) editor.destroy();
  editor = null;
  current = id;
  pick.value = id;
  drawList();
  head.hidden = false;
  $("#nb-lesson").href = `days/${id}.html`;
  $("#nb-lesson").textContent = `Open the lesson: ${where(d)}`;
  const info = { id, title: d.title, where: where(d) };
  $("#nb-actions").replaceChildren(...exportButtons(() => editor, info));
  try {
    editor = await noteEditor(host, info);
    if (current !== id) { editor.destroy(); return; }
    document.title = `Notes: ${d.title} · ${SITE.name}`;
    if (matchMedia("(max-width: 900px)").matches) $("#nb-main").scrollIntoView({ behavior: "smooth" });
    editor.quill.focus();
  } catch (e) {
    host.replaceChildren(h("p", { class: "nb-loading" }, "The notebook couldn't load. Check your connection and reload the page."));
  }
}

let t = null;
progress.subscribe((key) => { if (key === "*" || String(key).startsWith("note:")) { clearTimeout(t); t = setTimeout(drawList, 300); } });
addEventListener("hashchange", () => open(location.hash.slice(1)));
drawList();
const first = location.hash.slice(1) || (allNotes().find((n) => days.has(n.id)) || {}).id;
if (first) open(first);
