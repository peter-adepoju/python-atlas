// The tutor: a chat panel that knows which lesson you're on and what your code is doing. It asks Google
// Gemini with the learner's own key (gemini.js), straight from the browser; there is no server.
import { h, pageData, escapeHtml } from "./site.js?v=363dc0756e";
import { settings, onSettings } from "./settings.js?v=363dc0756e";
import { geminiKey, askGemini, TutorError, ASK_PROBLEM, keyForm } from "./gemini-ui.js?v=363dc0756e";

const SYSTEM = `You are the tutor inside Python Atlas, a course that takes complete beginners to mastery of Python.

Voice:
- Start with the answer. No greeting, no praise, no comment on the question ("Great question", "Brilliant", "Good thinking" and the like are banned).
- Be precise and technically correct, in plain words. Name real things: say "Python raises a NameError because it looks for a variable called Hello", never "Python gets confused". Never say Python thinks, feels or gets confused.
- Short: usually two to four short paragraphs. No headings. No closing pep talk or "Happy coding".
- British spelling. Never use em dashes or en dashes; use commas, colons or full stops instead.

How you help:
- Teach; don't do the work. For exercises, give the smallest useful hint first, or ask one guiding question. Show a full solution only if the learner explicitly asks after trying, then explain it line by line.
- Use only ideas from the learner's current lesson or earlier, unless they ask for more.
- When they share an error, say what the error type means, which line it points to, and what to check.
- Point them to the course's tools where useful: predict the output before running, press X-ray and watch a line, trace the variables by hand.
- Code examples are short Python 3 in fenced code blocks.
- Stay on programming, Python, computer science and studying. Briefly decline anything else.
- Never claim to have run code. If unsure, say so and suggest how they can test it.`;

const clip = (x, n) => String(x == null ? "" : x).slice(0, n);
function systemFor(c) {
  const context = [
    c.lesson && `The learner is on: ${clip(c.lesson, 200)}.`,
    c.task && `The task they're working on:\n${clip(c.task, 1500)}`,
    c.code && `Their code:\n\`\`\`python\n${clip(c.code, 4000)}\n\`\`\``,
    c.error && `The error they got:\n${clip(c.error, 1500)}`,
    c.output && `Output before the error:\n${clip(c.output, 800)}`,
  ].filter(Boolean).join("\n\n");
  return context ? `${SYSTEM}\n\nContext for this question (from the course, not from the learner):\n${context}` : SYSTEM;
}
// The house style, enforced on the reply too.
const tidy = (text) => text
  .replace(/\s*[\u2014\u2013]\s*/g, ", ")
  .replace(/^[^.!?\n]{0,40}\b(?:great|good|brilliant|excellent|fantastic|wonderful|smart|lovely)\b[^.!?\n]{0,40}\b(?:question|thinking|start|point)\b[^.!?\n]{0,40}[.!]\s*/i, "");

let panel, log, field, pending = null;
const history = [];

function render(md) {
  // Small, safe Markdown: code fences, inline code, bold, paragraphs.
  const parts = String(md).split(/```(?:python|py)?\n?([\s\S]*?)```/g);
  return parts.map((p, i) => i % 2
    ? `<pre><code>${escapeHtml(p.replace(/\n$/, ""))}</code></pre>`
    : escapeHtml(p).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .split(/\n{2,}/).map((x) => x.trim() ? `<p>${x.replace(/\n/g, "<br>")}</p>` : "").join("")).join("");
}

function say(role, text) {
  const m = h("div", { class: "tm tm-" + role });
  m.innerHTML = role === "bot" ? render(text) : escapeHtml(text).replace(/\n/g, "<br>");
  log.append(m);
  log.scrollTop = log.scrollHeight;
  return m;
}

function lessonContext() {
  const d = pageData("day-data");
  return d ? { lesson: `Week ${d.week}, Day ${d.day}: ${d.title}` } : { lesson: document.title };
}

async function send(text, attach, repeat = false) {
  if (!text.trim()) return;
  if (!repeat) say("user", text);
  history.push({ role: "user", content: text });
  if (!geminiKey()) {
    history.pop();
    askForKey(text, attach);
    return;
  }
  const thinking = say("sys", "Thinking…");
  try {
    const messages = history.slice(-12).map((m) => ({ role: m.role, content: clip(m.content, 4000) }));
    const reply = tidy(await askGemini(systemFor({ ...lessonContext(), ...(attach || {}) }), messages));
    history.push({ role: "assistant", content: reply });
    thinking.remove();
    say("bot", reply);
  } catch (e) {
    thinking.remove();
    history.pop();
    if (e instanceof TutorError && e.reason === "nokey") { askForKey(text, attach); return; }
    say("bot", e instanceof TutorError ? ASK_PROBLEM[e.reason] : "The tutor couldn't answer just now. Try again in a minute.");
  }
}

// No key yet: explain, and let the learner add one here. Their question is asked once it's saved.
function askForKey(text, attach) {
  log.querySelectorAll(".tutor-key").forEach((x) => x.remove());
  const box = h("div", { class: "tm tm-bot tutor-key" },
    h("p", {}, "The tutor uses Google Gemini with your own free key, so it costs you nothing and nobody else's limit runs out. It takes about a minute:"),
    keyForm({ compact: true, onSaved: () => { box.remove(); say("sys", "Key saved. Asking your question…"); send(text, attach, true); } }));
  log.append(box);
  log.scrollTop = log.scrollHeight;
  box.querySelector("input")?.focus();
}

let tutorFab = null;

export function openTutor(prefill, attach) {
  panel.hidden = false;
  if (tutorFab) tutorFab.setAttribute("aria-expanded", "true");
  if (prefill) { pending = attach || null; field.value = prefill; }
  field.focus();
}

export function mountTutor() {
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12.5a7.5 7.5 0 0 1-11 6.6L4 20.5l1.4-4.6A7.5 7.5 0 1 1 20 12.5z"/><path d="M10 10.5l-2 2 2 2M14 10.5l2 2-2 2"/></svg>';
  const fab = h("button", { type: "button", class: "tutor-fab", "aria-label": "Ask the tutor", "aria-expanded": "false", onclick: () => openTutor() },
    h("span", { class: "tf-ico", html: ICON }), h("span", { class: "tf-text" }, "Ask the tutor"));
  log = h("div", { class: "tutor-log", "aria-live": "polite" });
  field = h("textarea", { rows: 2, placeholder: "Ask about today's lesson or your code…", "aria-label": "Your question" });
  const form = h("form", { class: "tutor-form", onsubmit: (e) => { e.preventDefault(); const t = field.value; field.value = ""; send(t, pending); pending = null; } },
    field, h("button", { type: "submit", class: "btn btn-check" }, "Send"));
  field.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  const close = () => { panel.hidden = true; fab.setAttribute("aria-expanded", "false"); fab.focus(); };
  panel = h("section", { class: "tutor", hidden: true, "aria-label": "Tutor" },
    h("div", { class: "tutor-head" },
      h("div", { class: "th-who" }, h("span", { class: "th-ico", html: ICON }),
        h("div", {}, h("strong", {}, "Your tutor"), h("small", {}, "Hints first, answers only if you ask"))),
      h("button", { type: "button", class: "tutor-x", "aria-label": "Close the tutor", onclick: close,
        html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' })),
    log, form);
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  tutorFab = fab;
  document.body.append(fab, panel);
  fab.hidden = !settings().tutorButton;
  onSettings((s) => { fab.hidden = !s.tutorButton; });
  say("bot", "Hi! I'm here to help you think, not to think for you. Ask about anything in the lesson, or press **Ask the tutor about this error** under any error. I'll give hints first; ask for more if you're still stuck.");
  document.addEventListener("tutor:ask", (e) => {
    const c = e.detail || {};
    const err = c.error ? `${c.error.type}: ${c.error.message}` : "";
    openTutor(err ? `I got this error and I don't understand why: ${err}` : "Can you help me with this code?",
      { code: c.code, error: c.error ? c.error.traceback : "", output: c.output || "", task: c.task || "" });
  });
}
