import "./common.js?v=4ca637ec09";
import { $, h, toast } from "../site.js?v=4ca637ec09";
import { settings, update, reset, onSettings, DEFAULTS } from "../settings.js?v=4ca637ec09";
import { mountConsoles } from "../console.js?v=4ca637ec09";
import { keyForm, geminiKey, setGeminiKey } from "../gemini-ui.js?v=4ca637ec09";
import { lifeOsToken, setLifeOsToken, talkToLifeOs } from "../lifeos.js?v=4ca637ec09";

const GROUPS = [
  ["Appearance", [
    { key: "theme", title: "Theme", desc: "Light, dark, or follow your device's setting.", options: [["auto", "Match device"], ["light", "Light"], ["dark", "Dark"]] },
    { key: "textSize", title: "Text size", desc: "Size of all text on the site.", options: [[0.9, "Small"], [1, "Normal"], [1.12, "Large"], [1.25, "Extra large"]] },
    { key: "codeSize", title: "Code size", desc: "Size of code in editors and consoles.", options: [[0.9, "Small"], [1, "Normal"], [1.15, "Large"], [1.3, "Extra large"]] },
  ]],
  ["Coding", [
    { key: "wrap", title: "Wrap long lines", desc: "Long lines of code continue on the next line instead of scrolling sideways.", toggle: true },
    { key: "xraySpeed", title: "X-ray playback speed", desc: "How fast Play moves through the steps.", options: [[1400, "Slow"], [800, "Normal"], [400, "Fast"]] },
    { key: "xrayEvery", title: "Show every object in X-ray", desc: "Draw numbers and strings inside lists as separate objects with arrows. More detailed, busier.", toggle: true },
  ]],
  ["Comfort", [
    { key: "motion", title: "Reduce motion", desc: "Turn off animations and moving demos.", toggle: true, on: "reduce", off: "auto" },
    { key: "tutorButton", title: "Show the tutor button", desc: "The floating 'Ask the tutor' button. Error messages still offer the tutor when it's hidden.", toggle: true },
  ]],
];

function control(item) {
  const s = settings();
  if (item.toggle) {
    const on = item.on !== undefined ? s[item.key] === item.on : !!s[item.key];
    return h("button", { type: "button", class: "switch", role: "switch", "aria-checked": String(on), "aria-label": item.title,
      onclick: () => update({ [item.key]: item.on !== undefined ? (on ? item.off : item.on) : !on }) });
  }
  return h("div", { class: "seg", role: "group", "aria-label": item.title },
    item.options.map(([v, label]) => h("button", { type: "button", "aria-pressed": String(s[item.key] === v), onclick: () => update({ [item.key]: v }) }, label)));
}

function draw() {
  const focused = document.activeElement && document.activeElement.closest(".setting") ? document.activeElement.closest(".setting").querySelector(".setting-t").textContent : null;
  const focusedText = document.activeElement ? document.activeElement.textContent : "";
  $("#settings").replaceChildren(...GROUPS.map(([name, items]) => h("section", { class: "settings-group" },
    h("h2", {}, name),
    h("div", { class: "panel" }, items.map((it) => h("div", { class: "setting" },
      h("div", { class: "setting-t" }, it.title), h("p", { class: "setting-d", style: "margin:0" }, it.desc),
      h("div", { class: "setting-c" }, control(it))))))));
  if (focused) {
    const row = [...document.querySelectorAll(".setting")].find((r) => r.querySelector(".setting-t").textContent === focused);
    const btn = row && ([...row.querySelectorAll(".setting-c button")].find((b) => b.textContent === focusedText) || row.querySelector(".setting-c button"));
    if (btn) btn.focus();
  }
}
draw();
onSettings(draw);

// The tutor's Gemini key, kept on this device only.
function drawKey() {
  const body = $("#tutor-key-body");
  const key = geminiKey();
  if (key) {
    const remove = h("button", { type: "button", class: "btn btn-quiet" }, "Remove the key");
    remove.addEventListener("click", () => { setGeminiKey(""); toast("Key removed from this device"); });
    body.replaceChildren(
      h("p", { class: "setting-d" }, `The tutor is using your Gemini key ending in ${key.slice(-4)}. It's kept on this device only; add it on your other devices too.`),
      remove);
  } else {
    body.replaceChildren(
      h("p", { class: "setting-d" }, "The tutor answers with Google Gemini, using your own free key. Add one here to switch it on."),
      keyForm());
  }
}
drawKey();
addEventListener("atlas:gemini-key", drawKey);

// Life OS: the token that lets the course and Life OS hear each other.
function drawLifeOs() {
  const body = $("#lifeos-body");
  if (!body) return;
  const token = lifeOsToken();
  if (token) {
    const off = h("button", { type: "button", class: "btn btn-quiet" }, "Disconnect");
    off.addEventListener("click", () => { setLifeOsToken(""); toast("Life OS disconnected"); });
    body.replaceChildren(
      h("p", { class: "setting-d" }, "Life OS knows where the course has got to: the next lesson, days done, your streak and cards due. It can ask the course to mark a lesson done or keep a note, and nothing else."),
      off);
    return;
  }
  const input = h("input", { type: "password", class: "w-input gk-input", placeholder: "Paste the token from Life OS", "aria-label": "Life OS token", autocomplete: "off", spellcheck: "false" });
  const save = h("button", { type: "button", class: "btn btn-check" }, "Connect");
  save.addEventListener("click", async () => {
    const value = input.value.trim();
    if (!value) return;
    save.disabled = true;
    setLifeOsToken(value);
    const out = await talkToLifeOs().catch(() => null);
    save.disabled = false;
    toast(out && out.said ? "Life OS has heard from the course" : "Saved. Life OS did not answer just now");
    drawLifeOs();
  });
  body.replaceChildren(
    h("p", { class: "setting-d" }, "Life OS keeps the rest of your week: deadlines, applications, mail. Paste the token from its Your apps page and the course will tell it where you are, and pick up a lesson you have marked done over there."),
    h("div", { class: "gk-row" }, input, save));
}
drawLifeOs();
addEventListener("atlas:lifeos-token", drawLifeOs);
$("#reset-settings").onclick = () => { reset(); toast("Settings restored"); };
void DEFAULTS;

if (window.CodeMirror) mountConsoles(); else addEventListener("load", () => mountConsoles());
