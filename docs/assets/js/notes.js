// Lesson notes: a page-like editor with Python code blocks and LaTeX maths, saved with your progress
// (on this device, and in your account when signed in), and exported as a PDF to download or to keep in
// Google Drive. Images are kept apart from the note (see note-images.js); the note holds their ids.
//
// The editor is Quill (BSD-3-Clause), maths is KaTeX (MIT), code colours are highlight.js (BSD-3-Clause),
// and the PDF is drawn with html2canvas and jsPDF (both MIT). They are loaded only when notes are opened.
import { SITE, h, $, $$, toast } from "./site.js?v=437304b0e2";
import { progress, onSync } from "./progress.js?v=437304b0e2";
import { shrink, storeImage, imageUrl, uploadPending } from "./note-images.js?v=437304b0e2";

const VENDOR = () => SITE.root + "assets/vendor/notes/";
const noteKey = (id) => "note:" + id;
const fileKey = (id) => "notefile:" + id;
const cfg = window.COURSE_CONFIG || {};
export const DRIVE = !!cfg.googleClientId;

// ------------------------------------------------------------ loading the libraries

const loaded = new Map();
function asset(url, kind) {
  if (!loaded.has(url)) {
    loaded.set(url, new Promise((resolve, reject) => {
      const el = kind === "css" ? h("link", { rel: "stylesheet", href: url }) : h("script", { src: url });
      el.onload = resolve;
      el.onerror = () => { loaded.delete(url); reject(new Error("Couldn't load " + url)); };
      document.head.append(el);
    }));
  }
  return loaded.get(url);
}
const v = (f) => VENDOR() + f + "?v=" + SITE.version;

let ready = null;
export function loadEditor() {
  if (!ready) {
    ready = Promise.all([asset(v("katex/katex.min.css"), "css"), asset(v("quill.core.css"), "css"),
      asset(v("katex/katex.min.js")), asset(v("highlight.min.js"))])
      .then(() => asset(v("quill.min.js")))
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}
const loadPdf = () => Promise.all([asset(v("jspdf.umd.min.js")), asset(v("html2canvas.min.js"))]);

// ------------------------------------------------------------ the editor

const FORMATS = ["bold", "italic", "underline", "strike", "link", "code", "header", "list", "blockquote",
  "code-block", "code-token", "formula", "align", "indent", "highlight", "note-image"];

// Images: an <img class="nb-img" data-id> whose picture comes from note-images.js. The size is
// "" (as it is, up to the page width), "small", "medium" or "full".
const IMAGE_SIZES = [["small", "Small"], ["medium", "Medium"], ["", "Original"], ["full", "Full width"]];
const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
function showImage(node, id) {
  node.src = BLANK;
  node.classList.add("is-loading");
  node._ready = imageUrl(id).then((url) => {
    node.classList.remove("is-loading");
    if (url) node.src = url;
    else { node.classList.add("is-missing"); node.title = "This image isn't on this device. Sign in to see images from your other devices."; }
  }).catch(() => { node.classList.remove("is-loading"); node.classList.add("is-missing"); });
}
let imageReady = false;
function registerImage(Quill) {
  if (imageReady) return;
  const { EmbedBlot } = Quill.import("parchment");
  class NoteImage extends EmbedBlot {
    static create(value) {
      const node = super.create(value);
      node.setAttribute("data-id", value.id);
      node.setAttribute("alt", value.alt || "Image");
      node.setAttribute("draggable", "false");
      if (value.size) node.setAttribute("data-size", value.size);
      // The real size reserves the space while the picture loads, so the note doesn't jump.
      if (value.w && value.h) { node.setAttribute("width", value.w); node.setAttribute("height", value.h); }
      showImage(node, value.id);
      return node;
    }
    static value(node) {
      return { id: node.getAttribute("data-id"), alt: node.getAttribute("alt") || "", size: node.getAttribute("data-size") || "",
        w: +node.getAttribute("width") || 0, h: +node.getAttribute("height") || 0 };
    }
  }
  NoteImage.blotName = "note-image";
  NoteImage.tagName = "IMG";
  NoteImage.className = "nb-img";
  Quill.register(NoteImage, true);
  imageReady = true;
}
const hasImages = (ops) => (ops || []).some((o) => o.insert && o.insert["note-image"]);

// Highlighter colours. A highlight is stored as a class (hl-yellow), so pasted text can't bring its own backgrounds.
const HIGHLIGHTS = [["yellow", "Yellow"], ["green", "Green"], ["blue", "Blue"], ["pink", "Pink"], ["orange", "Orange"]];
let highlightReady = false;
function registerHighlight(Quill) {
  if (highlightReady) return;
  const P = Quill.import("parchment");
  Quill.register(new P.ClassAttributor("highlight", "hl", { scope: P.Scope.INLINE, whitelist: HIGHLIGHTS.map(([k]) => k) }), true);
  highlightReady = true;
}
const lastHighlight = () => { try { const c = localStorage.getItem("atlas.notes.hl"); if (HIGHLIGHTS.some(([k]) => k === c)) return c; } catch { /* storage blocked */ } return "yellow"; };

const ICONS = {
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  bullet: '<circle cx="5" cy="6" r="1.3"/><circle cx="5" cy="12" r="1.3"/><circle cx="5" cy="18" r="1.3"/><path d="M10 6h10M10 12h10M10 18h10"/>',
  ordered: '<path d="M4 4h1.5v5M4 9h3M4 14.5c0-1 .8-1.5 1.6-1.5s1.4.6 1.4 1.3c0 1.3-3 2.2-3 3.7h3"/><path d="M11 6h9M11 12h9M11 18h9"/>',
  check: '<rect x="3.5" y="4" width="6" height="6" rx="1"/><path d="M4.8 7l1.4 1.4L8.6 5.6"/><rect x="3.5" y="14" width="6" height="6" rx="1"/><path d="M13 7h8M13 17h8"/>',
  quote: '<path d="M5 7h5v5c0 3-2 5-5 5M14 7h5v5c0 3-2 5-5 5"/>',
  code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4"/>',
  block: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 10l-2 2 2 2M12 14h5"/>',
  clear: '<path d="M6 5h12M12 5l-3 14M4 20l16-16"/>',
  left: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
  center: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
  right: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
  justify: '<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M4 18l5.5-5 4 3.5L16 14l4 4"/>',
  highlight: '<path d="M14.5 4.5l5 5L11 18H6v-5z"/><path d="M12 7l5 5"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" class="ico">${ICONS[name]}</svg>`;

/** A small popover with one text field: for links and for maths, with a live preview of the maths. */
function ask(anchor, { label, value = "", placeholder = "", maths = false }) {
  return new Promise((resolve) => {
    $$(".nb-ask").forEach((x) => x.remove());
    const input = h(maths ? "textarea" : "input", { class: "nb-ask-in", rows: maths ? 2 : null, placeholder, spellcheck: "false", "aria-label": label });
    input.value = value;
    const preview = maths ? h("div", { class: "nb-ask-preview", "aria-live": "polite" }) : null;
    const done = (val) => { box.remove(); resolve(val); };
    const box = h("div", { class: "nb-ask", role: "dialog", "aria-label": label },
      h("label", { class: "nb-ask-label" }, label), input, preview,
      h("div", { class: "nb-ask-actions" },
        h("button", { type: "button", class: "btn btn-quiet btn-sm", onclick: () => done(null) }, "Cancel"),
        h("button", { type: "button", class: "btn btn-check btn-sm", onclick: () => done(input.value.trim()) }, value ? "Update" : "Insert")));
    const draw = () => {
      if (!preview) return;
      try { window.katex.render(input.value || "\\text{Type LaTeX, such as } x^2", preview, { throwOnError: true, displayMode: true }); preview.classList.remove("is-bad"); }
      catch (e) { preview.textContent = e.message.replace(/^KaTeX parse error: /, ""); preview.classList.add("is-bad"); }
    };
    input.addEventListener("input", draw);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); done(null); }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); done(input.value.trim()); }
    });
    document.body.append(box);
    const r = anchor.getBoundingClientRect();
    box.style.top = Math.min(window.innerHeight - box.offsetHeight - 8, r.bottom + 6) + "px";
    box.style.left = Math.max(8, Math.min(window.innerWidth - box.offsetWidth - 8, r.left)) + "px";
    draw();
    input.focus();
    input.select();
  });
}

/**
 * Put a note editor into `host`. Options: id (the day id), title, where ("Week 29, Day 2"),
 * compact (the narrower panel on a lesson). Returns { quill, pdf(), drive(), destroy() }.
 */
export async function noteEditor(host, { id, title, where, compact = false }) {
  host.replaceChildren(h("p", { class: "nb-loading" }, "Opening your notes…"));
  await loadEditor();
  const Quill = window.Quill;
  registerHighlight(Quill);
  registerImage(Quill);
  const bar = h("div", { class: "nb-toolbar", role: "toolbar", "aria-label": "Formatting" });
  const editorEl = h("div", { class: "nb-editor" });
  const head = h("header", { class: "nb-sheet-head" }, h("p", { class: "nb-sheet-where" }, where), h("h2", { class: "nb-sheet-title" }, title));
  const sheet = h("div", { class: "nb-sheet" + (compact ? " is-compact" : "") }, head, editorEl);
  const status = h("span", { class: "nb-status", "aria-live": "polite" });
  host.replaceChildren(bar, h("div", { class: "nb-canvas" }, sheet));

  const quill = new Quill(editorEl, {
    formats: FORMATS,
    placeholder: "Write your notes or a summary of this lesson.\n\nType ``` and Enter for Python, $x^2$ for maths, # for a heading, - for a list.",
    modules: {
      syntax: { hljs: window.hljs, languages: [{ key: "python", label: "Python" }, { key: "plain", label: "Plain text" }], interval: 400 },
      history: { delay: 800, maxStack: 200, userOnly: true },
      clipboard: {},
      // Pasted or dropped picture files come here (Quill's own handler would put the whole file in the note).
      uploader: { mimetypes: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp"], handler: (range, files) => insertImages(files, range) },
    },
  });
  const syntax = quill.getModule("syntax");
  // Quill merges a language list into its own by position, so set ours outright: Python, or plain text.
  syntax.options.languages = [{ key: "python", label: "Python" }, { key: "plain", label: "Plain text" }];
  syntax.languages = { python: true, plain: true };

  // --- toolbar
  const btn = (name, label, fn, html) => {
    const b = h("button", { type: "button", class: "nb-tool", title: label, "aria-label": label, "data-tool": name, html: html || icon(name) });
    b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the selection in the editor
    b.addEventListener("click", fn);
    return b;
  };
  const toggle = (fmt, val = true) => () => {
    const cur = quill.getFormat();
    quill.format(fmt, cur[fmt] === val ? false : val, "user");
    refresh();
  };
  const style = h("select", { class: "nb-style", "aria-label": "Text style" },
    h("option", { value: "" }, "Normal text"), h("option", { value: "1" }, "Heading 1"),
    h("option", { value: "2" }, "Heading 2"), h("option", { value: "3" }, "Heading 3"));
  style.addEventListener("change", () => { quill.focus(); quill.format("header", style.value ? +style.value : false, "user"); });
  const sep = () => h("span", { class: "nb-sep", "aria-hidden": "true" });
  // Highlighter: the button uses the last colour (or removes a highlight); the arrow beside it picks a colour.
  let hlColour = lastHighlight();
  const highlight = (colour) => {
    const r = quill.getSelection(true);
    if (!r) return;
    const cur = quill.getFormat(r).highlight;
    const val = colour === undefined ? (cur ? false : hlColour) : colour;
    if (val) { hlColour = val; try { localStorage.setItem("atlas.notes.hl", val); } catch { /* storage blocked */ } }
    if (r.length) quill.formatText(r.index, r.length, "highlight", val, "user");
    else quill.format("highlight", val, "user");
    refresh();
  };
  const hlButton = btn("highlight", "Highlight (Ctrl+Shift+H)", () => highlight(),
    icon("highlight") + '<span class="nb-hl-bar" aria-hidden="true"></span>');
  const hlPick = btn("hlpick", "Highlight colour", () => pickHighlight(), '<span class="nb-caret" aria-hidden="true">▾</span>');
  hlPick.classList.add("nb-tool-narrow");
  hlPick.setAttribute("aria-haspopup", "true");
  function pickHighlight() {
    const open = $(".nb-hl-menu");
    if (open) { open.remove(); return; }
    const done = (colour) => { menu.remove(); document.removeEventListener("mousedown", away, true); if (colour !== null) highlight(colour); quill.focus(); };
    const swatch = ([key, name]) => {
      const b = h("button", { type: "button", class: `nb-hl-swatch hl-${key}`, title: name, "aria-label": name + " highlight", onclick: () => done(key) });
      b.addEventListener("mousedown", (e) => e.preventDefault());
      return b;
    };
    const none = h("button", { type: "button", class: "nb-hl-none", onclick: () => done(false) }, "No highlight");
    none.addEventListener("mousedown", (e) => e.preventDefault());
    const menu = h("div", { class: "nb-hl-menu", role: "menu", "aria-label": "Highlight colour" }, ...HIGHLIGHTS.map(swatch), none);
    menu.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); done(null); } });
    const away = (e) => { if (!menu.contains(e.target) && e.target !== hlPick && !hlPick.contains(e.target)) done(null); };
    document.addEventListener("mousedown", away, true);
    document.body.append(menu);
    const r = hlButton.getBoundingClientRect();
    menu.style.top = r.bottom + 6 + "px";
    menu.style.left = Math.max(8, Math.min(window.innerWidth - menu.offsetWidth - 8, r.left)) + "px";
  }
  // Images: from the toolbar's file picker, or pasted or dropped (through the uploader module above).
  const picker = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, "aria-hidden": "true" });
  picker.addEventListener("change", () => insertImages(picker.files));
  async function insertImages(files, range) {
    const list = [...(files || [])].filter((f) => /^image\//.test(f.type));
    if (!list.length) return;
    let at = (range || quill.getSelection(true) || { index: quill.getLength() - 1 }).index;
    status.textContent = "Adding the image…";
    for (const file of list) {
      try {
        const { blob, width, height } = await shrink(file);
        const id = await storeImage(blob);
        const alt = file.name && !/^image\.\w+$/i.test(file.name) ? file.name.replace(/\.\w+$/, "") : "Image";
        quill.insertEmbed(at, "note-image", { id, alt, w: width, h: height }, "user");
        at += 1;
        quill.setSelection(at, 0, "user");
      } catch {
        toast(`Couldn't add ${file.name || "that image"}. Try a PNG or JPEG.`, "error");
      }
    }
  }
  // Click an image for its sizes, or to take it out.
  function imageMenu(node) {
    $$(".nb-img-menu").forEach((x) => x.remove());
    const blot = Quill.find(node);
    if (!blot) return;
    const index = quill.getIndex(blot);
    quill.setSelection(index, 1, "silent");
    node.classList.add("is-picked");
    const value = blot.constructor.value(node);
    const done = (change) => {
      menu.remove();
      node.classList.remove("is-picked");
      document.removeEventListener("mousedown", away, true);
      if (change === "delete") quill.deleteText(index, 1, "user");
      else if (change !== null && change !== value.size) {
        quill.deleteText(index, 1, "user");
        quill.insertEmbed(index, "note-image", { ...value, size: change }, "user");
      }
      quill.setSelection(index + (change === "delete" ? 0 : 1), 0, "user");
    };
    const item = (label, val, extra = "") => {
      const b = h("button", { type: "button", class: "nb-img-opt" + extra + (val === value.size ? " is-on" : ""), onclick: () => done(val) }, label);
      b.addEventListener("mousedown", (e) => e.preventDefault());
      return b;
    };
    const menu = h("div", { class: "nb-hl-menu nb-img-menu", role: "menu", "aria-label": "Image" },
      ...IMAGE_SIZES.map(([val, label]) => item(label, val)), item("Remove", "delete", " is-danger"));
    menu.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); done(null); } });
    const away = (e) => { if (!menu.contains(e.target) && e.target !== node) done(null); };
    document.addEventListener("mousedown", away, true);
    document.body.append(menu);
    const r = node.getBoundingClientRect();
    menu.style.top = Math.max(8, Math.min(window.innerHeight - menu.offsetHeight - 8, r.top + 8)) + "px";
    menu.style.left = Math.max(8, Math.min(window.innerWidth - menu.offsetWidth - 8, r.left + 8)) + "px";
  }
  editorEl.addEventListener("click", (e) => {
    const node = e.target.closest("img.nb-img");
    if (node && editorEl.contains(node)) imageMenu(node);
  });
  // Alignment: one button showing the current alignment, with a menu of the four.
  const ALIGNS = [["left", "Left", false], ["center", "Centre", "center"], ["right", "Right", "right"], ["justify", "Justified", "justify"]];
  const alignBtn = btn("align", "Alignment", () => pickAlign(), icon("left") + '<span class="nb-caret" aria-hidden="true">▾</span>');
  alignBtn.classList.add("nb-tool-wide");
  alignBtn.setAttribute("aria-haspopup", "true");
  function pickAlign() {
    const open = $(".nb-align-menu");
    if (open) { open.remove(); return; }
    const cur = quill.getFormat().align || false;
    const done = (val) => {
      menu.remove();
      document.removeEventListener("mousedown", away, true);
      if (val !== null) { quill.focus(); quill.format("align", val, "user"); refresh(); } else quill.focus();
    };
    const item = ([key, name, val]) => {
      const b = h("button", { type: "button", class: "nb-tool" + (cur === val ? " is-on" : ""), title: name, "aria-label": "Align " + name.toLowerCase(),
        role: "menuitemradio", "aria-checked": String(cur === val), html: icon(key), onclick: () => done(val) });
      b.addEventListener("mousedown", (e) => e.preventDefault());
      return b;
    };
    const menu = h("div", { class: "nb-hl-menu nb-align-menu", role: "menu", "aria-label": "Alignment" }, ...ALIGNS.map(item));
    menu.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); done(null); } });
    const away = (e) => { if (!menu.contains(e.target) && !alignBtn.contains(e.target)) done(null); };
    document.addEventListener("mousedown", away, true);
    document.body.append(menu);
    const r = alignBtn.getBoundingClientRect();
    menu.style.top = r.bottom + 6 + "px";
    menu.style.left = Math.max(8, Math.min(window.innerWidth - menu.offsetWidth - 8, r.left)) + "px";
  }
  bar.append(
    btn("undo", "Undo (Ctrl+Z)", () => quill.history.undo()), btn("redo", "Redo (Ctrl+Y)", () => quill.history.redo()), sep(),
    style, sep(),
    btn("bold", "Bold (Ctrl+B)", toggle("bold"), "<b>B</b>"), btn("italic", "Italic (Ctrl+I)", toggle("italic"), "<i>I</i>"),
    btn("underline", "Underline (Ctrl+U)", toggle("underline"), "<u>U</u>"), btn("strike", "Strikethrough", toggle("strike"), "<s>S</s>"),
    btn("link", "Link", () => addLink()),
    hlButton, hlPick, sep(),
    btn("bullet", "Bulleted list", toggle("list", "bullet")), btn("ordered", "Numbered list", toggle("list", "ordered")),
    btn("check", "Checklist", () => { const l = quill.getFormat().list; quill.format("list", l === "checked" || l === "unchecked" ? false : "unchecked", "user"); refresh(); }),
    btn("quote", "Quote", toggle("blockquote")), alignBtn, sep(),
    btn("code", "Inline code", toggle("code")), btn("block", "Python code block", () => { const on = quill.getFormat()["code-block"]; quill.format("code-block", on ? false : "python", "user"); refresh(); }),
    btn("formula", "Maths (LaTeX)", () => addFormula(), '<span class="nb-fx">∑</span>'),
    btn("image", "Insert an image (or paste or drop one)", () => { picker.value = ""; picker.click(); }), picker, sep(),
    btn("clear", "Clear formatting", () => { const r = quill.getSelection(true); if (r) quill.removeFormat(r.index, Math.max(1, r.length), "user"); refresh(); }),
    h("span", { class: "nb-grow" }), status);

  function refresh() {
    const f = quill.getSelection() ? quill.getFormat() : {};
    for (const b of $$(".nb-tool", bar)) {
      const t = b.dataset.tool;
      const on = t === "bullet" ? f.list === "bullet" : t === "ordered" ? f.list === "ordered"
        : t === "check" ? f.list === "checked" || f.list === "unchecked" : t === "block" ? !!f["code-block"]
          : t === "quote" ? !!f.blockquote : ["bold", "italic", "underline", "strike", "code", "link", "highlight"].includes(t) ? !!f[t] : false;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-pressed", String(on));
    }
    style.value = f.header ? String(f.header) : "";
    hlButton.dataset.colour = typeof f.highlight === "string" ? f.highlight : hlColour;
    const a = (ALIGNS.find(([, , val]) => val === (f.align || false)) || ALIGNS[0])[0];
    if (alignBtn.dataset.align !== a) { alignBtn.dataset.align = a; alignBtn.innerHTML = icon(a) + '<span class="nb-caret" aria-hidden="true">▾</span>'; }
  }
  quill.on("selection-change", refresh);
  // Pasted web pages carry their own alignment (the lesson's line numbers are right-aligned): drop it, but keep a note's own.
  const ALIGN_OF = { center: "center", right: "right", end: "right", justify: "justify" };
  quill.clipboard.addMatcher(Node.ELEMENT_NODE, (node, delta) => {
    const pasted = node.style && ALIGN_OF[node.style.textAlign];
    if (!pasted || /\bql-align-/.test(node.className)) return delta;
    for (const op of delta.ops) {
      if (op.attributes && op.attributes.align === pasted) {
        delete op.attributes.align;
        if (!Object.keys(op.attributes).length) delete op.attributes;
      }
    }
    return delta;
  });
  quill.on("text-change", () => { if (quill.hasFocus()) refresh(); });

  async function addLink() {
    const r = quill.getSelection(true);
    const url = await ask($('[data-tool="link"]', bar), { label: "Link address", value: quill.getFormat().link || "", placeholder: "https://…" });
    if (url === null) return quill.focus();
    quill.focus();
    if (!r.length && url) quill.insertText(r.index, url, { link: url }, "user");
    else quill.formatText(r.index, r.length, "link", url ? (/^[a-z]+:/i.test(url) ? url : "https://" + url) : false, "user");
  }
  async function addFormula(existing) {
    const r = existing ? null : quill.getSelection(true);
    const anchor = existing ? existing.node : $('[data-tool="formula"]', bar);
    const start = r && r.length ? quill.getText(r.index, r.length) : "";
    const tex = await ask(anchor, { label: "Maths in LaTeX", value: existing ? existing.value : start, placeholder: "\\frac{n(n+1)}{2}", maths: true });
    quill.focus();
    if (tex === null) return;
    if (existing) {
      const at = quill.getIndex(existing.blot);
      quill.deleteText(at, 1, "user");
      if (tex) quill.insertEmbed(at, "formula", tex, "user");
      quill.setSelection(at + (tex ? 1 : 0), 0, "user");
    } else if (tex) {
      if (r.length) quill.deleteText(r.index, r.length, "user");
      quill.insertEmbed(r.index, "formula", tex, "user");
      quill.setSelection(r.index + 1, 0, "user");
    }
  }
  // Click a formula to change it.
  editorEl.addEventListener("click", (e) => {
    const node = e.target.closest(".ql-formula");
    if (!node || !editorEl.contains(node)) return;
    const blot = Quill.find(node);
    if (blot) addFormula({ node, blot, value: node.dataset.value || "" });
  });

  // --- keys: Python-friendly code blocks
  const kb = quill.keyboard;
  const first = (key, binding, handler) => {
    kb.addBinding({ key, ...binding }, handler);
    const list = kb.bindings[key];
    if (list && list.length) list.unshift(list.pop()); // before Quill's own bindings
  };
  kb.addBinding({ key: "H", shortKey: true, shiftKey: true }, () => { highlight(); return false; });
  const lineText = (index) => {
    const [line, offset] = quill.getLine(index);
    const start = index - offset;
    return { line, offset, start, text: quill.getText(start, line.length() - 1) };
  };
  first("Tab", { format: ["code-block"], shiftKey: false }, (range) => {
    if (range.length) {
      for (const line of quill.getLines(range.index, range.length)) quill.insertText(quill.getIndex(line), "    ", "user");
      return false;
    }
    quill.insertText(range.index, "    ", "user");
    quill.setSelection(range.index + 4, 0, "silent");
    return false;
  });
  first("Tab", { format: ["code-block"], shiftKey: true }, (range) => {
    const lines = range.length ? quill.getLines(range.index, range.length) : [quill.getLine(range.index)[0]];
    for (const line of lines) {
      const at = quill.getIndex(line);
      const n = (quill.getText(at, 4).match(/^ {1,4}/) || [""])[0].length;
      if (n) quill.deleteText(at, n, "user");
    }
    return false;
  });
  first("Enter", { format: ["code-block"], shiftKey: false }, (range) => {
    const { text, offset } = lineText(range.index);
    const before = text.slice(0, offset);
    const [line] = quill.getLine(range.index);
    // Enter on an empty last line leaves the code block.
    if (!text.trim() && !line.next?.domNode?.classList?.contains("ql-code-block")) {
      if (text.length) quill.deleteText(range.index - offset, text.length, "user");
      quill.formatLine(range.index - offset, 1, "code-block", false, "user");
      return false;
    }
    let indent = (before.match(/^ */) || [""])[0];
    if (/:\s*$/.test(before)) indent += "    ";
    if (range.length) quill.deleteText(range.index, range.length, "user");
    quill.insertText(range.index, "\n" + indent, "user");
    quill.setSelection(range.index + 1 + indent.length, 0, "silent");
    return false;
  });

  // --- typing shortcuts: ``` for code, # for headings, > for quotes, $…$ for maths, `…` for code
  quill.on("text-change", (delta, _old, source) => {
    if (source !== "user") return;
    const ins = delta.ops.find((o) => typeof o.insert === "string");
    if (!ins) return;
    const sel = quill.getSelection();
    if (!sel) return;
    const { text, offset, start } = lineText(sel.index);
    const before = text.slice(0, offset);
    const f = quill.getFormat(sel.index);
    if (f["code-block"]) return;
    if (ins.insert === "\n") {
      // After Enter, Quill reports the change before it moves the cursor: work from where the newline went.
      const pos = delta.ops[0] && delta.ops[0].retain ? delta.ops[0].retain : 0;
      const [prev, prevOffset] = quill.getLine(pos);
      if (!prev) return;
      const prevStart = pos - prevOffset;
      const prevText = quill.getText(prevStart, prev.length() - 1);
      if (prevText === "```") {
        quill.deleteText(prevStart, 4, "user");
        quill.formatLine(prevStart, 1, "code-block", "python", "user");
        quill.setSelection(prevStart, 0, "silent");
        return;
      }
      // A new line after centred maths starts on the left again.
      const prevOps = quill.getContents(prevStart, prev.length()).ops;
      if (quill.getFormat(pos + 1).align === "center" && prevOps.some((o) => o.insert && o.insert.formula)
        && !prevOps.some((o) => typeof o.insert === "string" && o.insert.trim())) {
        quill.formatLine(pos + 1, 1, "align", false, "user");
      }
      return;
    }
    if (ins.insert === " ") {
      const m = before.match(/^(#{1,3}|>) $/);
      if (m) {
        quill.deleteText(start, m[0].length, "user");
        quill.formatLine(start, 1, m[1] === ">" ? { blockquote: true } : { header: m[1].length }, "user");
        return;
      }
    }
    if (ins.insert === "$") {
      const m = before.match(/(\$\$?)([^$\n]*[^\s$])\1$/);
      const waitForDouble = m && m[1] === "$" && before.slice(0, -m[0].length).endsWith("$");
      if (m && !waitForDouble && (m[1] === "$$" || !/^\s/.test(m[2]))) {
        const at = start + offset - m[0].length;
        quill.deleteText(at, m[0].length, "user");
        const alone = m[1] === "$$" && !before.slice(0, -m[0].length).trim() && !text.slice(offset).trim();
        quill.insertEmbed(at, "formula", (m[1] === "$$" ? "\\displaystyle " : "") + m[2].trim(), "user");
        if (alone) quill.formatLine(at, 1, "align", "center", "user");
        quill.setSelection(at + 1, 0, "silent");
      }
    } else if (ins.insert === "`") {
      const m = before.match(/`([^`\n]+)`$/);
      if (m && !/^``/.test(before.slice(-m[0].length - 1))) {
        const at = start + offset - m[0].length;
        quill.deleteText(at, m[0].length, "user");
        quill.insertText(at, m[1], { code: true }, "user");
        quill.insertText(at + m[1].length, " ", { code: false }, "user");
        quill.setSelection(at + m[1].length + 1, 0, "silent");
      }
    }
  });

  // --- saving
  const saved = progress.get(noteKey(id));
  if (saved && saved.ops) quill.setContents({ ops: saved.ops }, "silent");
  // Images added while signed out or offline go to the account now.
  const ids = ((saved && saved.ops) || []).map((o) => o.insert && o.insert["note-image"] && o.insert["note-image"].id).filter(Boolean);
  if (ids.length) uploadPending(ids).catch(() => {});
  quill.history.clear();
  let lastSaved = JSON.stringify((saved && saved.ops) || []);
  let timer = null;
  let syncState = "";
  const showSaved = () => {
    status.textContent = !progress.user() ? "Saved on this device" : syncState === "synced" ? "Saved to your account"
      : syncState === "error" || syncState === "offline" ? "Saved on this device" : "Saving…";
  };
  const save = () => {
    clearTimeout(timer);
    timer = null;
    showSaved();
    const ops = quill.getContents().ops;
    const json = JSON.stringify(ops);
    if (json === lastSaved) return;
    lastSaved = json;
    const words = (quill.getText().match(/\S+/g) || []).length;
    progress.set(noteKey(id), { ops, words, at: Date.now(), title, where });
  };
  quill.on("text-change", (_d, _o, source) => {
    if (source === "silent") return;
    status.textContent = "Saving…";
    clearTimeout(timer);
    timer = setTimeout(save, 700);
  });
  const offSync = onSync((s) => { syncState = s.status; if (!timer) showSaved(); });
  // A change made elsewhere (another tab, or the account) shows up here if you aren't typing.
  const offSub = progress.subscribe((key) => {
    if (key !== noteKey(id) && key !== "*") return;
    const v2 = progress.get(noteKey(id));
    const json = JSON.stringify((v2 && v2.ops) || []);
    if (json === lastSaved || quill.hasFocus()) return;
    lastSaved = json;
    quill.setContents({ ops: (v2 && v2.ops) || [] }, "silent");
  });
  const flush = () => save();
  addEventListener("pagehide", flush);
  refresh();

  return {
    quill,
    save,
    isEmpty: () => !quill.getText().trim() && !quill.getContents().ops.some((o) => o.insert && o.insert.formula) && !hasImages(quill.getContents().ops),
    pdf: async () => {
      save();
      syntax.highlight(null, true);
      await Promise.all($$("img.nb-img", editorEl).map((img) => img._ready || null));
      await Promise.all($$("img.nb-img", editorEl).map((img) => (img.decode ? img.decode().catch(() => {}) : null)));
      return notePdf(sheet, { title, where });
    },
    destroy() { save(); offSync(); offSub(); removeEventListener("pagehide", flush); host.replaceChildren(); },
  };
}

// ------------------------------------------------------------ PDF

const PAGE_W = 794, PAGE_H = 1123, MARGIN = 64; // A4 at 96 px per inch, margins about 17 mm

/** Draw the note (as shown on the page) into an A4 PDF, breaking pages between lines. Returns a Blob. */
async function notePdf(sheet, { title, where }) {
  await loadPdf();
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const clone = sheet.cloneNode(true);
  clone.className = "nb-sheet nb-print";
  $$("select.ql-ui, .ql-clipboard, .ql-tooltip", clone).forEach((x) => x.remove());
  const ed = $(".ql-editor", clone);
  if (ed) { ed.classList.remove("ql-blank"); ed.removeAttribute("contenteditable"); }
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  $(".nb-sheet-where", clone).textContent = `${where} · ${date}`;
  const holder = h("div", { class: "nb-print-holder", "aria-hidden": "true" }, clone);
  document.body.append(holder);
  try {
    const top = clone.getBoundingClientRect().top;
    // Places where a page may end: below a heading or paragraph, a list item, a line of code.
    const units = [];
    const add = (el) => { const r = el.getBoundingClientRect(); if (r.height) units.push([r.top - top, r.bottom - top]); };
    add($(".nb-sheet-head", clone));
    for (const el of (ed ? [...ed.children] : [])) {
      if (el.matches(".ql-code-block-container, ol, ul")) [...el.children].forEach(add);
      else add(el);
    }
    units.sort((a, b) => a[0] - b[0]);
    const total = Math.ceil(clone.getBoundingClientRect().height);
    const room = PAGE_H - 2 * MARGIN;
    const pages = [];
    let y = 0;
    for (const [a, b] of units) {
      if (b - y <= room) continue;
      if (a > y) { pages.push([y, a]); y = a; }
      while (b - y > room) { pages.push([y, y + room]); y += room; }
    }
    pages.push([y, Math.max(y + 1, total)]);

    const scale = 2;
    const canvas = await window.html2canvas(clone, { scale, backgroundColor: "#ffffff", logging: false, useCORS: true,
      windowWidth: PAGE_W, width: PAGE_W });
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
    const pt = 0.75; // CSS px to points
    pages.forEach(([a, b], i) => {
      if (i) pdf.addPage();
      const slice = document.createElement("canvas");
      slice.width = canvas.width;
      slice.height = Math.ceil((b - a) * scale);
      const ctx = slice.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, -Math.floor(a * scale));
      pdf.addImage(slice.toDataURL("image/png"), "PNG", 0, MARGIN * pt, PAGE_W * pt, (b - a) * pt, undefined, "FAST");
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8);
      pdf.setTextColor(120);
      pdf.text(`${title}`, MARGIN * pt, (PAGE_H - MARGIN / 2) * pt);
      pdf.text(`${i + 1} of ${pages.length}`, (PAGE_W - MARGIN) * pt, (PAGE_H - MARGIN / 2) * pt, { align: "right" });
    });
    pdf.setProperties({ title: `${where}: ${title}`, subject: "Notes", creator: SITE.name });
    return pdf.output("blob");
  } finally {
    holder.remove();
  }
}

export function pdfName(where, title) {
  return `${where} - ${title}`.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() + ".pdf";
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ------------------------------------------------------------ Google Drive

// Only the files this site creates are visible to it (the drive.file permission): it can't see anything
// else in your Drive.
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const FOLDER = "Python Atlas notes";
const GSI = "https://accounts.google.com/gsi/client";
let token = null; // { value, expires }

function getToken() {
  if (token && token.expires > Date.now() + 60000) return Promise.resolve(token.value);
  const ask = () => new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: cfg.googleClientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error) return reject(new Error(r.error_description || r.error));
        token = { value: r.access_token, expires: Date.now() + (r.expires_in || 3600) * 1000 };
        resolve(token.value);
      },
      error_callback: (e) => reject(new Error(e.type === "popup_closed" ? "The Google window was closed." : e.message || e.type)),
    });
    client.requestAccessToken({ prompt: "" });
  });
  // The Google window must open straight from the click, so the script is loaded in advance (see exportButtons).
  if (window.google && window.google.accounts && window.google.accounts.oauth2) return ask();
  return asset(GSI).then(ask);
}

async function api(path, opts = {}, t) {
  const res = await fetch("https://www.googleapis.com/" + path, { ...opts, headers: { Authorization: "Bearer " + t, ...(opts.headers || {}) } });
  if (res.status === 401) token = null;
  return res;
}

async function folderId(t) {
  const known = localStorage.getItem("atlas.notes.folder");
  if (known) {
    const r = await api(`drive/v3/files/${known}?fields=id,trashed`, {}, t);
    if (r.ok && !(await r.json()).trashed) return known;
  }
  const q = encodeURIComponent(`name='${FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
  const found = await (await api(`drive/v3/files?q=${q}&fields=files(id)&spaces=drive`, {}, t)).json();
  let id = found.files && found.files[0] && found.files[0].id;
  if (!id) {
    const r = await api("drive/v3/files?fields=id", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: FOLDER, mimeType: "application/vnd.google-apps.folder" }) }, t);
    if (!r.ok) throw new Error("Couldn't create the folder in Google Drive.");
    id = (await r.json()).id;
  }
  localStorage.setItem("atlas.notes.folder", id);
  return id;
}

/** Ask for Drive access straight away (it opens a Google window, so call it from a click). */
export function driveSignIn() { return getToken(); }

/** Put the PDF in "Python Atlas notes" in the learner's Drive, replacing the earlier copy. Returns its link. */
export async function saveToDrive(id, blob, name) {
  const t = await getToken();
  const known = progress.get(fileKey(id));
  if (known && known.id) {
    const r = await api(`upload/drive/v3/files/${known.id}?uploadType=media&fields=id,webViewLink,trashed`,
      { method: "PATCH", headers: { "Content-Type": "application/pdf" }, body: blob }, t);
    if (r.ok) {
      const f = await r.json();
      if (!f.trashed) {
        await api(`drive/v3/files/${known.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }, t);
        progress.set(fileKey(id), { id: f.id, link: f.webViewLink, at: Date.now() });
        return f.webViewLink;
      }
    }
  }
  const folder = await folderId(t);
  const boundary = "atlas" + Math.random().toString(36).slice(2);
  const meta = JSON.stringify({ name, mimeType: "application/pdf", parents: [folder] });
  const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,
    blob, `\r\n--${boundary}--`]);
  const r = await api("upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink",
    { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body }, t);
  if (!r.ok) throw new Error("Google Drive didn't accept the file (" + r.status + ").");
  const f = await r.json();
  progress.set(fileKey(id), { id: f.id, link: f.webViewLink, at: Date.now() });
  return f.webViewLink;
}

// ------------------------------------------------------------ actions shared by the panel and the notebook

/** The "Download PDF" and "Save to Google Drive" buttons for an open editor. */
export function exportButtons(getEditor, { id, title, where }) {
  const name = pdfName(where, title);
  const pdfBtn = h("button", { type: "button", class: "btn btn-quiet btn-sm" }, "Download PDF");
  pdfBtn.addEventListener("click", async () => {
    const ed = getEditor();
    if (!ed) return;
    if (ed.isEmpty()) { toast("Write something first: this note is empty."); return; }
    pdfBtn.disabled = true; pdfBtn.textContent = "Making the PDF…";
    try { downloadBlob(await ed.pdf(), name); }
    catch (e) { toast("Couldn't make the PDF: " + e.message, "error"); }
    finally { pdfBtn.disabled = false; pdfBtn.textContent = "Download PDF"; }
  });
  const out = [pdfBtn];
  if (DRIVE) {
    asset(GSI).catch(() => {});
    const driveBtn = h("button", { type: "button", class: "btn btn-quiet btn-sm" }, "Save to Google Drive");
    driveBtn.addEventListener("click", async () => {
      const ed = getEditor();
      if (!ed) return;
      if (ed.isEmpty()) { toast("Write something first: this note is empty."); return; }
      driveBtn.disabled = true; driveBtn.textContent = "Saving to Drive…";
      try {
        const signing = driveSignIn(); // first, while this still counts as a click
        const blob = await ed.pdf();
        await signing;
        const link = await saveToDrive(id, blob, name);
        toast(`Saved to Google Drive, in "${FOLDER}".`, "ok");
        if (link) driveBtn.dataset.link = link;
      } catch (e) {
        toast("Couldn't save to Google Drive: " + e.message, "error");
      } finally { driveBtn.disabled = false; driveBtn.textContent = "Save to Google Drive"; }
    });
    out.push(driveBtn);
  }
  return out;
}

/** Every note with something in it, newest first: [{ id, title, where, words, at }]. */
export function allNotes() {
  return progress.all("note:").map(([k, v]) => ({ id: k.slice(5), ...(v || {}) }))
    .filter((n) => n.words || (n.ops || []).some((o) => o.insert && o.insert.formula) || hasImages(n.ops))
    .sort((a, b) => (b.at || 0) - (a.at || 0));
}
