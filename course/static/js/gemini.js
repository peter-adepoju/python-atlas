// The learner's own Gemini key, for the tutor (the same approach as Cadence). Calls go from the browser
// straight to Google; the key is kept on this device only and never sent anywhere else.
export const AI_STUDIO_URL = "https://aistudio.google.com/apikey";
const BASE = "https://generativelanguage.googleapis.com/v1beta";
const KEY = "atlas.gemini.key";
// Flash-Lite first: Google's free allowance for it is far larger. The "-latest" names follow Google's current models.
const MODELS = ["gemini-flash-lite-latest", "gemini-flash-latest"];

export function geminiKey() { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } }
export function setGeminiKey(k) {
  try { if (k) localStorage.setItem(KEY, k.trim()); else localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  dispatchEvent(new CustomEvent("atlas:gemini-key"));
}

/** Catches paste mistakes only; Google's own check decides. */
const looksLikeKey = (k) => /^[A-Za-z0-9._~+/=:-]{20,512}$/.test(k.trim());

export const KEY_PROBLEM = {
  format: "That doesn't look like a whole key yet. Copy the full key from Google AI Studio (use its Copy button) and paste it here.",
  invalid: "Google didn't accept this key. Copy it again from Google AI Studio and paste it here.",
  not_enabled: "This key's project doesn't have the Gemini API switched on. In Google AI Studio, create the key again and choose to create it in a new project.",
  quota: "This key has used up today's free allowance. It works again tomorrow, or you can use another key.",
  network: "Couldn't reach Google. Check your connection and try again.",
};

/** Ask Google whether the key works. Returns { ok: true } or { ok: false, reason }. */
export async function checkKey(key) {
  const k = key.trim();
  if (!looksLikeKey(k)) return { ok: false, reason: "format" };
  try {
    const res = await fetch(`${BASE}/models?pageSize=1`, { headers: { "x-goog-api-key": k } });
    if (res.ok) return { ok: true };
    const text = await res.text().catch(() => "");
    if (res.status === 429) return { ok: false, reason: "quota" };
    if (/SERVICE_DISABLED|has not been used|is disabled/i.test(text)) return { ok: false, reason: "not_enabled" };
    return { ok: false, reason: "invalid" };
  } catch { return { ok: false, reason: "network" }; }
}

export class TutorError extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}
export const ASK_PROBLEM = {
  nokey: "The tutor needs a Gemini key first.",
  key: "Google didn't accept your Gemini key. Check it in Settings, under \"AI tutor\".",
  quota: "Your Gemini key has reached Google's free limit for today. It resets within a day. Meanwhile, try X-ray and a hand trace; they solve most problems.",
  busy: "Google is limiting how fast your key can ask right now. Wait a minute and try again.",
  network: "Couldn't reach Google. Check your connection and try again.",
  empty: "The tutor didn't get an answer back. Try asking again.",
};

/** Send the conversation to Gemini and return the reply text. Tries the next model when one is unavailable. */
export async function askGemini(system, messages) {
  const key = geminiKey();
  if (!key) throw new TutorError("nokey");
  let last = "busy";
  for (const model of MODELS) {
    let res;
    try {
      res = await fetch(`${BASE}/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
          generationConfig: { temperature: 0.4, maxOutputTokens: 900 },
        }),
      });
    } catch { throw new TutorError("network"); }
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      const text = ((data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [])
        .map((p) => p.text || "").join("");
      if (text) return text;
      last = "empty";
      continue;
    }
    const body = await res.text().catch(() => "");
    if (res.status === 400 && /API_KEY_INVALID|API key not valid/i.test(body)) throw new TutorError("key");
    if (res.status === 401 || res.status === 403) throw new TutorError("key");
    if (res.status === 429) { last = /per.?day|PerDay|limit:\s*0/i.test(body) ? "quota" : "busy"; continue; }
    last = "busy";        // 404 (model retired), 500, 503: try the next model
  }
  throw new TutorError(last);
}
