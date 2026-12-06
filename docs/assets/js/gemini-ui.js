// The form for adding a Gemini key (in the tutor panel and on the settings page).
import { h } from "./site.js?v=461e8854da";
import { AI_STUDIO_URL, KEY_PROBLEM, checkKey, setGeminiKey } from "./gemini.js?v=461e8854da";
export { geminiKey, setGeminiKey, askGemini, TutorError, ASK_PROBLEM } from "./gemini.js?v=461e8854da";

export function keyForm({ compact = false, onSaved } = {}) {
  const input = h("input", { type: "password", class: "w-input gk-input", autocomplete: "off", spellcheck: "false",
    placeholder: "Paste your key here", "aria-label": "Your Gemini key" });
  const btn = h("button", { type: "submit", class: "btn btn-check" }, "Save key");
  const msg = h("p", { class: "gk-msg", role: "status", "aria-live": "polite", hidden: true });
  const form = h("form", { class: "gk-form" + (compact ? " is-compact" : "") },
    h("ol", { class: "gk-steps" },
      h("li", {}, "Open ", h("a", { href: AI_STUDIO_URL, target: "_blank", rel: "noopener" }, "Google AI Studio"), " and sign in with a Google account."),
      h("li", {}, "Press ", h("strong", {}, "Create API key"), ", then copy the key."),
      h("li", {}, "Paste it here and press ", h("strong", {}, "Save key"), ".")),
    h("div", { class: "gk-row" }, input, btn),
    msg,
    h("p", { class: "gk-note" }, "Your key stays on this device. Questions go straight from your browser to Google; Python Atlas never sees them."));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const key = input.value.trim();
    btn.disabled = true; btn.textContent = "Checking…";
    const r = await checkKey(key);
    btn.disabled = false; btn.textContent = "Save key";
    msg.hidden = false;
    if (!r.ok) { msg.className = "gk-msg is-error"; msg.textContent = KEY_PROBLEM[r.reason]; input.focus(); return; }
    setGeminiKey(key);
    input.value = "";
    msg.className = "gk-msg is-ok";
    msg.textContent = "Key saved. The tutor is ready.";
    if (onSaved) onSaved();
  });
  return form;
}
