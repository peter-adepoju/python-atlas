// Life OS, from Python Atlas.
//
// The site has no server: progress lives on the device and syncs through a
// folder in the learner's own Google Drive. So nothing can ask it anything
// from outside. What it can do is speak for itself while it is open.
//
// With a token from Life OS (Your apps) it says where the course has got
// to: the next lesson, how many days are done, the streak, and how many
// review cards are due. And it picks up anything Life OS has been asked to
// pass on: a lesson to mark done, or a note to keep. Each one is applied
// here, through the same progress store the pages use, so a lesson marked
// from Life OS counts exactly as one finished at the keyboard.
//
// The token is kept with progress under "lifeos:token", so it follows the
// learner's devices like everything else, and nowhere near a server,
// because there isn't one.

import { progress } from "./progress.js?v=4ca637ec09";
import { loadCourse, nextDay } from "./resume.js?v=4ca637ec09";

const ENDPOINT = "https://peter-life-os.vercel.app/api/bridge";
const TOKEN_KEY = "lifeos:token";

export const lifeOsToken = () => (progress.get(TOKEN_KEY) || "").trim();
export function setLifeOsToken(value) {
  progress.set(TOKEN_KEY, (value || "").trim());
  dispatchEvent(new CustomEvent("atlas:lifeos-token"));
}

const str = (v) => (typeof v === "string" ? v.trim() : "");

/** Review cards whose turn has come. The review page counts them the same way. */
export function dueCount(cards, now = Date.now()) {
  return cards.filter(([, v]) => v && (!v.due || v.due <= now)).length;
}

/** What the course has to say about itself, in the shape Life OS reads. */
export function summarise({ days, cards, streak, next, notes }, now = Date.now()) {
  const done = days.filter(([, v]) => v && v.done);
  const due = dueCount(cards, now);
  const headline = next
    ? `next up: week ${next.week}, ${next.title}`
    : done.length
      ? `${done.length} days done`
      : "not started yet";

  return {
    headline,
    counts: {
      "days done": done.length,
      "cards due": due,
      "day streak": streak,
      notes: notes.length,
    },
    things: next
      ? [{ id: `lesson:${next.id}`, title: `Week ${next.week}: ${next.title}`, status: "next" }]
      : [],
    note: next ? undefined : "Every built lesson is finished.",
  };
}

async function readState() {
  let next = null;
  try {
    next = nextDay(await loadCourse());
    // The last built day is returned when everything is done, so only
    // offer it while it is genuinely unfinished.
    if (next && progress.get("day:" + next.id)) next = null;
  } catch { /* the course index is not worth a failed sync */ }
  return summarise({
    days: progress.all("day:"),
    cards: progress.all("srs:"),
    streak: progress.streak(),
    next,
    notes: progress.all("note:"),
  });
}

function carryOut(ask) {
  const refused = (why) => ({ id: ask.id, ok: false, result: { why } });
  const detail = ask.detail || {};

  if (ask.what === "close") {
    const raw = str(detail.id);
    const id = raw.startsWith("lesson:") ? raw.slice(7) : raw;
    if (!/^w\d+d\d+$/.test(id)) return refused("A lesson needs its id, like w029d2.");
    if (progress.get("day:" + id)) return { id: ask.id, ok: true, result: { already: true, lesson: id } };
    progress.set("day:" + id, { done: true, at: Date.now() });
    progress.activity(1);
    return { id: ask.id, ok: true, result: { lesson: id } };
  }

  if (ask.what === "note") {
    const note = str(detail.notes) || str(ask.says);
    const raw = str(detail.id);
    const id = raw.startsWith("lesson:") ? raw.slice(7) : raw;
    if (!note || !/^w\d+d\d+$/.test(id)) return refused("A note needs a lesson id and something to say.");
    // Notes are Quill deltas, so a line from Life OS is added as one
    // paragraph rather than replacing what is already written.
    const was = progress.get("note:" + id);
    const ops = was && Array.isArray(was.ops) ? was.ops : [];
    progress.set("note:" + id, { ops: [...ops, { insert: `${note}\n` }] });
    return { id: ask.id, ok: true, result: { noted: id } };
  }

  if (ask.what === "add") {
    return refused("Python Atlas is a course: its lessons are written, not added.");
  }

  if (ask.what === "update") {
    // What has been learnt is the learner's own record.
    return refused("Python Atlas does not change your progress from outside. Open the lesson and work through it.");
  }

  return refused(`Python Atlas does not know how to "${ask.what}".`);
}

async function say(token, body) {
  const r = await fetch(ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Life OS said ${r.status}`);
  return await r.json();
}

/** One exchange: what the course holds, what Life OS asked, what was done. */
export async function talkToLifeOs() {
  const token = lifeOsToken();
  if (!token || !navigator.onLine) return { said: false, carried: 0 };

  const first = await say(token, { state: await readState() });
  const asks = (first && first.requests) || [];
  if (!asks.length) return { said: true, carried: 0 };

  const done = asks.map((ask) => {
    try { return carryOut(ask); }
    catch (e) { return { id: ask.id, ok: false, result: { why: e.message } }; }
  });
  await say(token, { state: await readState(), done });
  return { said: true, carried: done.length };
}

let started = false;
let last = 0;

/** On opening, on coming back to the page, and every five minutes it is in front of you. */
export function startLifeOs() {
  if (started) return;
  started = true;
  const go = () => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - last < 60_000) return;
    last = Date.now();
    talkToLifeOs().catch(() => { /* Life OS being down is not the course's problem */ });
  };
  document.addEventListener("visibilitychange", go);
  addEventListener("online", go);
  setInterval(go, 5 * 60_000);
  go();
}
