// Google sign-in, entirely in the browser (Google Identity Services, token model), the same way as
// Cadence. There is no server, so there is no refresh token: Google hands out an access token that
// lasts about an hour, and the site asks for a new one when it runs out. Browsers only allow Google's
// small window straight after a tap or click, so a new token is asked for on the learner's next tap.
// The client ID in config.js is public by design. Nothing secret is stored.
import { SITE } from "./site.js?v=461e8854da";

const SCOPES = ["openid", "email", "profile", "https://www.googleapis.com/auth/drive.file"];
const LS = { account: "atlas.g.account", token: "atlas.g.token" };
const GIS = "https://accounts.google.com/gsi/client";

const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
let account = read(LS.account);     // { sub, email, name, picture }
let token = read(LS.token);         // { access, exp }
let error = "";
const subs = new Set();

function save() {
  try {
    if (account) localStorage.setItem(LS.account, JSON.stringify(account)); else localStorage.removeItem(LS.account);
    if (token) localStorage.setItem(LS.token, JSON.stringify(token)); else localStorage.removeItem(LS.token);
  } catch { /* storage blocked */ }
}
function emit() { subs.forEach((f) => f({ account, error })); }

/** Google sign-in is set up for this copy of the course. */
export const googleReady = () => !!SITE.googleClientId;
export const googleAccount = () => account;
export const googleError = () => error;
export const hasToken = () => !!token && token.exp > Date.now() + 30000;
export function onGoogle(fn) { subs.add(fn); return () => subs.delete(fn); }

// Another tab signed in or out: follow it.
addEventListener("storage", (e) => {
  if (e.key === LS.account) { account = read(LS.account); emit(); }
  if (e.key === LS.token) token = read(LS.token);
});

let loading = null;
export function loadGis() {
  if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = GIS;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { loading = null; reject(new Error("Couldn't load Google sign-in. Check your connection.")); };
      document.head.append(s);
    });
  }
  return loading;
}

let pending = null;
/**
 * Ask Google for a token (and, the first time, who the learner is). Call it from a tap or click.
 * Resolves true when there is a token. `prompt: "select_account"` lets the learner pick an account.
 */
export function connect({ prompt } = {}) {
  if (hasToken() && account && !prompt) return Promise.resolve(true);
  if (pending) return pending;
  if (!googleReady()) { error = "Google sign-in isn't set up for this copy of the course."; emit(); return Promise.resolve(false); }
  error = "";
  pending = loadGis().then(() => new Promise((resolve) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: SITE.googleClientId,
      scope: SCOPES.join(" "),
      include_granted_scopes: true,
      callback: async (r) => {
        if (!r.access_token) { error = r.error_description || r.error || "Google sign-in was cancelled."; emit(); resolve(false); return; }
        const granted = (r.scope || "").split(" ");
        if (!granted.includes(SCOPES[3])) {
          error = "Please tick the box that lets Python Atlas keep its own files in your Google Drive. That's where your progress is saved.";
          emit(); resolve(false); return;
        }
        token = { access: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000 };
        const was = account;
        if (!account || prompt === "select_account") {
          try {
            const u = await (await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: "Bearer " + r.access_token } })).json();
            if (!u.sub) throw new Error("no account");
            account = { sub: String(u.sub), email: u.email || "", name: u.name || "", picture: u.picture || "" };
          } catch {
            token = null; error = "Google didn't say which account this is. Please try again."; save(); emit(); resolve(false); return;
          }
        }
        save();
        if (account !== was) emit();
        resolve(true);
      },
      error_callback: (e) => {
        error = e.type === "popup_closed" ? "" : e.type === "popup_failed_to_open"
          ? "Your browser blocked Google's window. Allow pop-ups for this site and try again." : (e.message || "Google sign-in didn't finish.");
        emit(); resolve(false);
      },
    });
    client.requestAccessToken({ prompt: prompt ?? (account ? "" : "consent"), ...(account && account.email ? { login_hint: account.email } : {}) });
  })).catch((e) => { error = e.message; emit(); return false; }).finally(() => { pending = null; });
  return pending;
}

/** Forget the account on this device. */
export function disconnect() {
  account = null; token = null; error = "";
  save(); emit();
}

export class AuthNeeded extends Error { constructor() { super("Google sign-in needs renewing"); } }

/** fetch with the Google token. Throws AuthNeeded when there's no valid token. */
export async function gfetch(url, init = {}, retries = 2) {
  if (!hasToken()) { if (token) { token = null; save(); } throw new AuthNeeded(); }
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + token.access);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) { token = null; save(); throw new AuthNeeded(); }
  if ((res.status === 429 || res.status >= 500 || (res.status === 403 && /rateLimit/i.test(await res.clone().text()))) && retries > 0) {
    await new Promise((r) => setTimeout(r, 1200 * (3 - retries)));
    return gfetch(url, init, retries - 1);
  }
  return res;
}

export async function gjson(url, init = {}) {
  const res = await gfetch(url, init);
  if (!res.ok) throw new Error(`Google Drive said ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
  return res.status === 204 ? undefined : res.json();
}

/** When the token has run out, ask for a new one on the learner's next tap (once). */
let armed = false;
export function resumeOnNextTap(onDone) {
  if (armed || !account || hasToken()) return;
  armed = true;
  loadGis().catch(() => {});
  const handler = () => {
    removeEventListener("pointerup", handler, true);
    armed = false;
    if (navigator.onLine === false || hasToken()) return;
    connect().then((ok) => { if (ok) onDone(); });
  };
  addEventListener("pointerup", handler, true);
}
