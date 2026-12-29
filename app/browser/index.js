const os = require("node:os");
const path = require("node:path");
const { probeCdp, attachCdpBrowser, launchManagedCdpBrowser } = require("./cdp");
const { EmbeddedBrowser, isAllowedEmbeddedUrl } = require("./embedded");

const EXECUTABLE_EXTENSIONS = new Set([
  ".exe", ".msi", ".bat", ".cmd", ".ps1", ".vbs",
  ".js", ".hta", ".lnk", ".scr", ".dll", ".reg",
]);

function isExecutableDownload(filename) {
  let raw = String(filename || "").trim();
  if (/^https?:\/\//i.test(raw)) {
    try { raw = new URL(raw).pathname; } catch {}
  } else {
    raw = raw.split(/[?#]/)[0];
  }
  const ext = path.extname(raw).toLowerCase();
  return EXECUTABLE_EXTENSIONS.has(ext);
}

function browserURL(raw) {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\s\\\x00-\x1f]/.test(trimmed)) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function buildSearchUrl(query, engine = "google") {
  const q = encodeURIComponent(String(query || "").trim());
  const e = String(engine || "google").toLowerCase();
  if (e === "bing") return `https://www.bing.com/search?q=${q}`;
  if (e === "duckduckgo" || e === "ddg") return `https://duckduckgo.com/?q=${q}`;
  return `https://www.google.com/search?q=${q}`;
}

function chooseEngine({ mode = "auto", requested = "", cdpAlive = false } = {}) {
  const req = String(requested || "").toLowerCase();
  if (req === "embedded" || req === "lazy") return "embedded";
  if (req === "chrome") return cdpAlive ? "cdp-attach" : "cdp-chrome";
  if (req === "edge") return cdpAlive ? "cdp-attach" : "cdp-edge";
  if (mode === "embedded") return "embedded";
  if (mode === "chrome") return cdpAlive ? "cdp-attach" : "cdp-chrome";
  if (mode === "edge") return cdpAlive ? "cdp-attach" : "cdp-edge";
  // auto
  return cdpAlive ? "cdp-attach" : "embedded";
}

function createBrowser({
  BrowserWindow,
  session,
  userDataDir,
  getConfig = () => ({}),
  onDownload = () => {},
} = {}) {
  let active = null;
  let embedded = null;

  const downloadDir = () => path.join(os.homedir(), "Downloads", "Lazy");

  async function selectEngine(requested = "") {
    const cfg = getConfig() || {};
    const mode = cfg.browserMode || "auto";
    const port = Number(cfg.cdpPort) || 9222;
    const cdpAlive = mode !== "embedded" && requested !== "embedded" ? !!(await probeCdp(port)) : false;
    const target = chooseEngine({ mode, requested, cdpAlive });

    if (target === "embedded") {
      if (embedded && embedded.persist !== !!cfg.embeddedPersist) {
        await embedded.close().catch(() => {});
        embedded = null;
      }
      if (!embedded) {
        embedded = new EmbeddedBrowser({
          BrowserWindow,
          session,
          downloadDir: downloadDir(),
          persist: !!cfg.embeddedPersist,
          onDownload,
          isExecutable: isExecutableDownload,
        });
      }
      active = embedded;
      return active;
    }

    if (active && active.kind === target) {
      const dead = active.ws && active.ws.readyState > 1;
      if (!dead) return active;
      active = null;
    }

    if (target === "cdp-attach") {
      active = await attachCdpBrowser({ port, downloadDir: downloadDir() });
      return active;
    }

    const browser = target === "cdp-edge" ? "edge" : "chrome";
    const profileDir = path.join(userDataDir || os.tmpdir(), `browser-profile-${browser}`);
    active = await launchManagedCdpBrowser({
      browser,
      profileDir,
      downloadDir: downloadDir(),
    });
    return active;
  }

  async function ensureActive() {
    if (active) {
      const dead = active.ws && active.ws.readyState > 1;
      if (!dead) return active;
      active = null;
    }
    return selectEngine("");
  }

  async function open(url, { engine = "" } = {}) {
    const b = await selectEngine(engine);
    if (b.kind === "embedded" && !isAllowedEmbeddedUrl(url)) {
      throw Error("Lazy Browser only opens HTTPS websites (or local dev URLs).");
    }
    if (!/^https?:\/\//i.test(url)) {
      throw Error("URL must start with https:// (or http://).");
    }
    await b.navigate(url);
    return { engine: b.kind, url, ...(await b.snapshot({ maxRefs: 80 })) };
  }

  async function search(query, { engine = "", searchEngine = "google" } = {}) {
    const url = buildSearchUrl(query, searchEngine);
    const b = await selectEngine(engine);
    await b.navigate(url);
    const res = await b.searchResults({ limit: 10 });
    return { engine: b.kind, query, searchEngine, ...res };
  }

  async function snapshot(options = {}) {
    const b = await ensureActive();
    return { engine: b.kind, ...(await b.snapshot(options)) };
  }

  async function locateRef(snapId, ref) {
    const b = await ensureActive();
    return b.locateRef(snapId, ref);
  }

  async function clickRef(snapId, ref) {
    const b = await ensureActive();
    return b.clickRef(snapId, ref);
  }

  async function typeRef(snapId, ref, text, submit = false) {
    const b = await ensureActive();
    return b.typeRef(snapId, ref, text, submit);
  }

  async function extractContent(maxChars = 8000) {
    const b = await ensureActive();
    return b.extractContent(maxChars);
  }

  async function findImages(limit = 10) {
    const b = await ensureActive();
    return b.findImages(limit);
  }

  async function screenshotCrop(rect) {
    const b = await ensureActive();
    return b.screenshotCrop(rect);
  }

  function cancel() {
    // Abort any pending wait safely without closing the user's open browser window.
    if (active && typeof active.cancel === "function") active.cancel();
  }

  async function close() {
    if (active) {
      await active.close().catch(() => {});
      active = null;
    }
    if (embedded) {
      await embedded.close().catch(() => {});
      embedded = null;
    }
  }

  function status() {
    return {
      activeEngine: active?.kind || null,
      downloads: active?.getDownloads?.() || [],
      downloadDir: downloadDir(),
    };
  }

  // Backward compatibility helpers expected by main.js
  const run = async (cmd) => {
    if (cmd.action === "open") return open(cmd.url, { engine: cmd.engine });
    if (cmd.action === "search") return search(cmd.query, { engine: cmd.engine, searchEngine: cmd.searchEngine });
    if (cmd.action === "close") return close();
    if (cmd.action === "click_ref") return clickRef(cmd.snapId, cmd.ref);
    if (cmd.action === "type_ref") return typeRef(cmd.snapId, cmd.ref, cmd.text, cmd.submit);
    if (cmd.action === "snapshot") return snapshot();
    throw Error("Unsupported browser command.");
  };

  return {
    open,
    search,
    snapshot,
    locateRef,
    clickRef,
    typeRef,
    extractContent,
    findImages,
    screenshotCrop,
    close,
    cancel,
    status,
    run,
    get active() {
      return !!active;
    },
  };
}

module.exports = {
  createBrowser,
  chooseEngine,
  buildSearchUrl,
  isExecutableDownload,
  browserURL,
  EXECUTABLE_EXTENSIONS,
};
