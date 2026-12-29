const test = require("node:test");
const assert = require("node:assert/strict");
const { buildDomFunction } = require("../app/browser/dom-script");

function makeEl(tag, opts = {}) {
  const attrs = opts.attrs || {};
  const rect = opts.rect || { left: 10, top: 20, right: 170, bottom: 50, width: 160, height: 30 };
  const el = {
    tagName: tag.toUpperCase(),
    isConnected: opts.isConnected !== false,
    innerText: opts.text ?? "",
    textContent: opts.text ?? "",
    href: opts.href ?? attrs.href ?? "",
    type: opts.type ?? attrs.type ?? "",
    name: attrs.name ?? "",
    id: attrs.id ?? "",
    value: opts.value ?? "",
    disabled: !!opts.disabled,
    readOnly: !!opts.readOnly,
    naturalWidth: opts.naturalWidth ?? 0,
    naturalHeight: opts.naturalHeight ?? 0,
    currentSrc: opts.currentSrc ?? attrs.src ?? "",
    src: attrs.src ?? "",
    alt: attrs.alt ?? "",
    _clicked: 0,
    _scrolled: 0,
    _children: opts.children || [],
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    hasAttribute: (k) => k in attrs,
    getBoundingClientRect: () => rect,
    scrollIntoView: () => { el._scrolled++; },
    focus: () => {},
    click: () => { el._clicked++; },
    querySelector: (sel) => {
      if (sel === "h3") return el._children.find((c) => c.tagName === "H3") || null;
      return null;
    },
    closest: (sel) => {
      if (sel === "[aria-hidden='true']" || sel === "[aria-hidden=\"true\"]") return opts.ariaHidden ? el : null;
      if (sel === "div.g" && opts.inGoogleG) return opts.inGoogleG;
      if (sel === "li.b_algo" && opts.inBing) return opts.inBing;
      return null;
    },
    matches: (sel) => (opts.matches ? opts.matches(sel) : false),
    dispatchEvent: () => true,
  };
  return el;
}

function makeFakeEnv({ interactive = [], headings = [], images = [], googleLinks = [], bingLinks = [], ddgLinks = [], innerText = "Sample body" } = {}) {
  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    location: { href: "https://www.google.com/search?q=cats" },
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    Event: class Event { constructor(t, o) { this.type = t; this.o = o; } },
    InputEvent: class InputEvent { constructor(t, o) { this.type = t; this.o = o; } },
    KeyboardEvent: class KeyboardEvent { constructor(t, o) { this.type = t; this.o = o; } },
  };
  const doc = {
    title: "cats - Google Search",
    body: { innerText },
    documentElement: { innerText },
    querySelectorAll: (sel) => {
      if (sel.includes("a[href]") && !sel.includes("result-title-a") && !sel.includes("div.g") && !sel.includes("b_algo")) {
        return interactive;
      }
      if (sel === "h1, h2, h3") return headings;
      if (sel === "img") return images;
      if (sel.includes("div.g")) return googleLinks;
      if (sel.includes("li.b_algo")) return bingLinks;
      if (sel.includes("result-title-a")) return ddgLinks;
      return [];
    },
    elementFromPoint: () => null,
  };
  return { window: win, document: doc };
}

function runDomFn(op, args, env) {
  const src = buildDomFunction(op);
  // Execute the serialized function with controlled window/document globals
  const factory = new Function("window", "document", `return (${src});`);
  return factory(env.window, env.document)(...args);
}

test("snapshot generates e1.. refs and excludes password and sensitive inputs", () => {
  const searchBox = makeEl("input", { type: "search", attrs: { name: "q", "aria-label": "Search" } });
  const pwdBox = makeEl("input", { type: "password", attrs: { name: "password" } });
  const otpBox = makeEl("input", { type: "text", attrs: { name: "otp_code", placeholder: "Enter OTP" } });
  const link = makeEl("a", { text: "Wikipedia - Cats", href: "https://en.wikipedia.org/wiki/Cat" });
  const hidden = makeEl("a", { text: "Hidden", href: "https://example.com", ariaHidden: true });
  const env = makeFakeEnv({ interactive: [searchBox, pwdBox, otpBox, link, hidden] });

  const snap = runDomFn("snapshot", [{ maxRefs: 50 }], env);
  assert.ok(typeof snap.snapId === "string" && snap.snapId.length > 0);
  assert.equal(snap.elements.length, 2);
  assert.equal(snap.elements[0].ref, "e1");
  assert.equal(snap.elements[0].role, "input");
  assert.equal(snap.elements[1].ref, "e2");
  assert.equal(snap.elements[1].href, "https://en.wikipedia.org/wiki/Cat");
});

test("locateRef rejects stale snapId with stale_ref", () => {
  const link = makeEl("a", { text: "First Result", href: "https://example.org" });
  const env = makeFakeEnv({ interactive: [link] });
  const snap = runDomFn("snapshot", [{}], env);
  const bad = runDomFn("locateRef", ["wrong-snap-id", snap.elements[0].ref], env);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "stale_ref");

  const good = runDomFn("locateRef", [snap.snapId, snap.elements[0].ref], env);
  assert.equal(good.ok, true);
  assert.equal(good.x, 90);
  assert.equal(good.y, 35);
});

test("searchResults parses Google search links cleanly with refs", () => {
  const h3 = makeEl("h3", { text: "Cats - Wikipedia" });
  const gBlock = { innerText: "Cats - Wikipedia\nThe domestic cat is a small carnivorous mammal." };
  const gLink = makeEl("a", { text: "Cats - Wikipedia", href: "https://en.wikipedia.org/wiki/Cat", children: [h3], inGoogleG: gBlock });
  const env = makeFakeEnv({ googleLinks: [gLink], interactive: [gLink] });
  const res = runDomFn("searchResults", [{}], env);
  assert.equal(res.engine, "google");
  assert.equal(res.results.length, 1);
  assert.equal(res.results[0].ref, "e1");
  assert.equal(res.results[0].title, "Cats - Wikipedia");
  assert.equal(res.results[0].url, "https://en.wikipedia.org/wiki/Cat");
});

test("findImages filters out small tracking pixels", () => {
  const pixel = makeEl("img", { attrs: { src: "https://tracker.example/p.gif", alt: "" }, naturalWidth: 1, naturalHeight: 1 });
  const hero = makeEl("img", { attrs: { src: "https://img.example/cat-photo.jpg", alt: "Cat" }, naturalWidth: 1200, naturalHeight: 800 });
  const env = makeFakeEnv({ images: [pixel, hero] });
  const res = runDomFn("findImages", [{ limit: 10, minSize: 120 }], env);
  assert.equal(res.images.length, 1);
  assert.equal(res.images[0].url, "https://img.example/cat-photo.jpg");
  assert.equal(res.images[0].width, 1200);
});
