// Shared isolated-world DOM scripts for both real Chrome/Edge CDP and
// Lazy's upgraded built-in Electron browser.
// All functions are pure and passed via Runtime.callFunctionOn with JSON args.

function snapshotFn(options) {
  const opts = options || {};
  const maxRefs = Math.min(200, Math.max(10, Number(opts.maxRefs) || 150));
  const sensitiveRe = /pass(word|code)?|pin\b|card|\bcc-|cvv|cvc|secret|token|one[-_ ]?time|\botp\b|verification/i;

  function isVisible(el) {
    if (!el || el.isConnected === false) return false;
    if (el.disabled) return false;
    if (el.closest && el.closest("[aria-hidden='true']")) return false;
    const st = window.getComputedStyle(el);
    if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 3 && r.height >= 3 && r.bottom >= 0 && r.right >= 0 && r.top <= (window.innerHeight || 10000) + 1200;
  }

  function isSensitive(el) {
    const tag = (el.tagName || "").toLowerCase();
    if (tag !== "input" && tag !== "textarea") return false;
    const t = String(el.type || "").toLowerCase();
    if (t === "password" || t === "hidden") return true;
    const ac = String(el.getAttribute && el.getAttribute("autocomplete") || "").toLowerCase();
    if (ac && ac !== "on" && ac !== "off" && /password|cc-|one-time|email|tel/.test(ac)) return true;
    const hint = [
      el.name || "",
      el.id || "",
      (el.getAttribute && el.getAttribute("placeholder")) || "",
      (el.getAttribute && el.getAttribute("aria-label")) || "",
    ].join(" ");
    return sensitiveRe.test(hint);
  }

  function labelOf(el) {
    const aria = el.getAttribute && el.getAttribute("aria-label");
    if (aria && aria.trim()) return aria.trim().slice(0, 120);
    const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    if (txt) return txt.slice(0, 120);
    const ph = el.getAttribute && el.getAttribute("placeholder");
    if (ph && ph.trim()) return ph.trim().slice(0, 120);
    const title = el.getAttribute && el.getAttribute("title");
    return title ? title.trim().slice(0, 120) : "";
  }

  function roleOf(el) {
    const r = el.getAttribute && el.getAttribute("role");
    if (r) return r.toLowerCase();
    const tag = (el.tagName || "").toLowerCase();
    if (tag === "a") return "link";
    if (tag === "textarea") return "input";
    if (tag === "input") {
      const t = String(el.type || "").toLowerCase();
      if (t === "button" || t === "submit" || t === "reset") return "button";
      if (t === "checkbox" || t === "radio") return t;
      return "input";
    }
    return tag;
  }

  const snapId = "s_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
  const refs = new Map();
  const elements = [];
  const selector = "a[href], button, input, textarea, select, [role='button'], [role='link'], [role='tab'], [role='menuitem'], [role='checkbox'], [role='radio']";
  const nodes = document.querySelectorAll(selector);
  for (let i = 0; i < nodes.length && elements.length < maxRefs; i++) {
    const el = nodes[i];
    if (!isVisible(el) || isSensitive(el)) continue;
    const role = roleOf(el);
    const text = labelOf(el);
    const href = role === "link" ? String(el.href || (el.getAttribute && el.getAttribute("href")) || "") : "";
    if (!text && role !== "input" && role !== "select") continue;
    const ref = "e" + (elements.length + 1);
    const r = el.getBoundingClientRect();
    refs.set(ref, el);
    elements.push({
      ref,
      role,
      text,
      ...(href ? { href } : {}),
      ...(role === "input" ? { type: String(el.type || "text").toLowerCase() } : {}),
      rect: {
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
      },
    });
  }
  window.__lazyDomState = { snapId, refs };
  return {
    snapId,
    url: String(window.location && window.location.href || ""),
    title: String(document.title || ""),
    elements,
  };
}

function searchResultsFn(options) {
  const opts = options || {};
  const limit = Math.min(20, Math.max(1, Number(opts.limit) || 10));
  const url = String(window.location && window.location.href || "");
  let engine = "generic";
  let anchors = [];
  if (/google\./i.test(url)) {
    engine = "google";
    anchors = Array.from(document.querySelectorAll("div.g a[href], #search a[href]")).filter(
      (a) => a.querySelector && a.querySelector("h3") && /^https?:\/\//i.test(a.href || ""),
    );
  } else if (/bing\.com/i.test(url)) {
    engine = "bing";
    anchors = Array.from(document.querySelectorAll("li.b_algo h2 a[href]"));
  } else if (/duckduckgo\.com/i.test(url)) {
    engine = "duckduckgo";
    anchors = Array.from(document.querySelectorAll("a[data-testid='result-title-a']"));
  }
  if (!anchors.length) {
    anchors = Array.from(document.querySelectorAll("a[href]")).filter((a) => {
      const h = String(a.href || "");
      const t = (a.innerText || a.textContent || "").trim();
      return /^https?:\/\//i.test(h) && t.length >= 6;
    });
  }

  const snapId = "s_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
  const refs = new Map();
  const seen = new Set();
  const results = [];
  for (let i = 0; i < anchors.length && results.length < limit; i++) {
    const a = anchors[i];
    const href = String(a.href || "");
    if (!href || seen.has(href)) continue;
    seen.add(href);
    const h3 = a.querySelector && a.querySelector("h3");
    const title = ((h3 && (h3.innerText || h3.textContent)) || a.innerText || a.textContent || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 140);
    if (!title) continue;
    const block =
      (a.closest && (a.closest("div.g") || a.closest("li.b_algo"))) || null;
    const snippet = block
      ? String(block.innerText || "").replace(/\s+/g, " ").trim().slice(0, 260)
      : "";
    const ref = "e" + (results.length + 1);
    refs.set(ref, a);
    const r = a.getBoundingClientRect();
    results.push({
      ref,
      rank: results.length + 1,
      title,
      url: href,
      snippet,
      rect: {
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
      },
    });
  }
  window.__lazyDomState = { snapId, refs };
  return { snapId, engine, url, title: String(document.title || ""), results };
}

function locateRefFn(snapId, ref) {
  const st = window.__lazyDomState;
  if (!st || st.snapId !== snapId || !st.refs || !st.refs.has(ref)) {
    return { ok: false, error: "stale_ref" };
  }
  const el = st.refs.get(ref);
  if (!el || el.isConnected === false) return { ok: false, error: "stale_ref" };
  if (el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "instant" });
  const target = (el.querySelector && el.querySelector("h3")) || el;
  const r = target.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return { ok: false, error: "hidden" };
  const x = Math.round(r.left + r.width / 2);
  const y = Math.round(r.top + r.height / 2);
  const hit = document.elementFromPoint ? document.elementFromPoint(x, y) : null;
  const covered = !!(hit && hit !== el && hit !== target && (!el.contains || !el.contains(hit)));
  return {
    ok: true,
    x,
    y,
    covered,
    text: String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120),
    href: String(el.href || ""),
    rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
  };
}

function clickRefFn(snapId, ref) {
  const st = window.__lazyDomState;
  if (!st || st.snapId !== snapId || !st.refs || !st.refs.has(ref)) {
    return { ok: false, error: "stale_ref" };
  }
  const el = st.refs.get(ref);
  if (!el || el.isConnected === false) return { ok: false, error: "stale_ref" };
  if (el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "instant" });
  if (typeof el.click === "function") el.click();
  return { ok: true, href: String(el.href || ""), text: String(el.innerText || el.textContent || "").trim().slice(0, 120) };
}

function typeRefFn(snapId, ref, text, submit) {
  const st = window.__lazyDomState;
  if (!st || st.snapId !== snapId || !st.refs || !st.refs.has(ref)) {
    return { ok: false, error: "stale_ref" };
  }
  const el = st.refs.get(ref);
  if (!el || el.isConnected === false || el.disabled || el.readOnly) {
    return { ok: false, error: "stale_ref" };
  }
  if (el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "instant" });
  if (el.focus) el.focus();
  const proto = Object.getPrototypeOf(el);
  const desc = proto && Object.getOwnPropertyDescriptor(proto, "value");
  if (desc && desc.set) desc.set.call(el, String(text));
  else el.value = String(text);
  el.dispatchEvent(new window.InputEvent("input", { bubbles: true, inputType: "insertReplacementText" }));
  el.dispatchEvent(new window.Event("change", { bubbles: true }));
  if (submit) {
    el.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    el.dispatchEvent(new window.KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
  }
  return { ok: true, typed: String(text).length, submitted: !!submit };
}

function extractContentFn(maxChars) {
  const cap = Math.min(24000, Math.max(500, Number(maxChars) || 8000));
  const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
    .map((h) => String(h.innerText || h.textContent || "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 40);
  const body = (document.body && document.body.innerText) || (document.documentElement && document.documentElement.innerText) || "";
  const text = String(body).replace(/\n{3,}/g, "\n\n").trim().slice(0, cap);
  return {
    title: String(document.title || ""),
    url: String(window.location && window.location.href || ""),
    headings,
    text,
  };
}

function findImagesFn(options) {
  const opts = options || {};
  const limit = Math.min(30, Math.max(1, Number(opts.limit) || 10));
  const minSize = Number(opts.minSize) || 120;
  const seen = new Set();
  const imgs = Array.from(document.querySelectorAll("img"))
    .map((img) => ({
      url: String(img.currentSrc || img.src || ""),
      alt: String(img.alt || "").trim().slice(0, 140),
      width: Number(img.naturalWidth || 0),
      height: Number(img.naturalHeight || 0),
    }))
    .filter((i) => {
      if (!/^https?:\/\//i.test(i.url) || seen.has(i.url)) return false;
      if (i.width < minSize || i.height < minSize) return false;
      seen.add(i.url);
      return true;
    })
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .slice(0, limit);
  return { images: imgs };
}

const OPS = {
  snapshot: snapshotFn,
  searchResults: searchResultsFn,
  locateRef: locateRefFn,
  clickRef: clickRefFn,
  typeRef: typeRefFn,
  extractContent: extractContentFn,
  findImages: findImagesFn,
};

function buildDomFunction(op) {
  const fn = OPS[op];
  if (!fn) throw Error("Unknown DOM op: " + op);
  return fn.toString();
}

module.exports = { buildDomFunction, DOM_OPS: Object.freeze(Object.keys(OPS)) };
