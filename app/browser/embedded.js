const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { buildDomFunction } = require("./dom-script");

function isAllowedEmbeddedUrl(raw) {
  try {
    const u = new URL(String(raw || ""));
    if (u.username || u.password) return false;
    if (u.protocol === "https:") return true;
    if (u.protocol === "http:") {
      const h = u.hostname.toLowerCase();
      return (
        h === "localhost" ||
        h === "127.0.0.1" ||
        h === "[::1]" ||
        /^10\./.test(h) ||
        /^192\.168\./.test(h) ||
        /^172\.(?:1[6-9]|2\d|3[01])\./.test(h)
      );
    }
    return false;
  } catch {
    return false;
  }
}

function uniquePath(dir, name) {
  const safe = String(name || "download")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .trim() || "download";
  const ext = path.extname(safe);
  const stem = safe.slice(0, safe.length - ext.length) || "download";
  let candidate = path.join(dir, safe);
  let i = 1;
  while (fs.existsSync(candidate) && i < 1000) {
    candidate = path.join(dir, `${stem}-${i++}${ext}`);
  }
  return candidate;
}

class EmbeddedBrowser {
  constructor({ BrowserWindow, session: electronSession, downloadDir, persist = false, onDownload = () => {}, isExecutable = () => false }) {
    this.BrowserWindow = BrowserWindow;
    this.electronSession = electronSession;
    this.downloadDir = downloadDir;
    this.persist = persist;
    this.onDownload = onDownload;
    this.isExecutable = isExecutable;
    this.win = null;
    this.lastSnapId = null;
    this.worldId = null;
    this.downloads = [];
    this.kind = "embedded";
  }

  ensureWindow() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const partition = this.persist ? "persist:lazy-browser" : "browser-" + randomUUID();
    const ses = this.electronSession.fromPartition(partition, { cache: this.persist });
    ses.setPermissionCheckHandler(() => false);
    ses.setPermissionRequestHandler((_, __, cb) => cb(false));
    ses.setDevicePermissionHandler(() => false);
    ses.setDisplayMediaRequestHandler((_, cb) => cb(null));
    ses.on("will-download", (event, item) => {
      const name = item.getFilename();
      if (this.isExecutable(name)) {
        // Block silent executable downloads from embedded window; user can download explicitly with approval.
        event.preventDefault();
        this.onDownload({ filename: name, url: item.getURL(), state: "blocked_executable" });
        return;
      }
      fs.mkdirSync(this.downloadDir, { recursive: true });
      const target = uniquePath(this.downloadDir, name);
      item.setSavePath(target);
      const record = {
        filename: path.basename(target),
        path: target,
        url: item.getURL(),
        totalBytes: item.getTotalBytes(),
        state: "inProgress",
      };
      this.downloads.push(record);
      this.onDownload(record);
      item.once("done", (_, state) => {
        record.state = state;
        record.receivedBytes = item.getReceivedBytes();
        this.onDownload(record);
      });
    });

    const win = new this.BrowserWindow({
      width: 1180,
      height: 820,
      title: "Lazy Browser",
      autoHideMenuBar: true,
      webPreferences: {
        session: ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        webviewTag: false,
        devTools: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: false,
      },
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedEmbeddedUrl(url)) {
        win.loadURL(url).catch(() => {});
      }
      return { action: "deny" };
    });
    win.webContents.on("will-navigate", (event, url) => {
      if (url !== "about:blank" && !isAllowedEmbeddedUrl(url)) {
        event.preventDefault();
      }
    });
    win.webContents.on("did-navigate", () => {
      this.worldId = null;
      this.lastSnapId = null;
    });
    win.once("closed", () => {
      this.win = null;
      this.worldId = null;
      this.lastSnapId = null;
      if (!this.persist) {
        ses.clearStorageData().catch(() => {});
        ses.closeAllConnections?.().catch(() => {});
      }
    });
    this.win = win;
    return win;
  }

  async _withCdp(fn) {
    const win = this.ensureWindow();
    const wc = win.webContents;
    const dbg = wc.debugger;
    if (!dbg.isAttached()) {
      dbg.attach("1.3");
      this.worldId = null;
    }
    if (!this.worldId) {
      const { frameTree } = await dbg.sendCommand("Page.getFrameTree");
      const { executionContextId } = await dbg.sendCommand("Page.createIsolatedWorld", {
        frameId: frameTree.frame.id,
        worldName: "Lazy controls",
      });
      this.worldId = executionContextId;
    }
    return fn(dbg, this.worldId);
  }

  async _callDom(op, args = []) {
    return this._withCdp(async (dbg, worldId) => {
      const { result, exceptionDetails } = await dbg.sendCommand("Runtime.callFunctionOn", {
        executionContextId: worldId,
        functionDeclaration: buildDomFunction(op),
        arguments: args.map((value) => ({ value })),
        returnByValue: true,
      });
      if (exceptionDetails) throw Error(exceptionDetails.text || "DOM error");
      return result?.value;
    });
  }

  async navigate(url) {
    if (!isAllowedEmbeddedUrl(url)) {
      throw Error("Lazy Browser only opens HTTPS websites (or local dev URLs).");
    }
    const win = this.ensureWindow();
    win.show();
    await win.loadURL(url);
    await new Promise((r) => setTimeout(r, 400));
  }

  async snapshot(options = {}) {
    const snap = await this._callDom("snapshot", [options]);
    if (snap?.snapId) this.lastSnapId = snap.snapId;
    return snap;
  }

  async searchResults(options = {}) {
    const res = await this._callDom("searchResults", [options]);
    if (res?.snapId) this.lastSnapId = res.snapId;
    return res;
  }

  async locateRef(snapId, ref) {
    return this._callDom("locateRef", [snapId || this.lastSnapId, ref]);
  }

  async clickRef(snapId, ref) {
    const sid = snapId || this.lastSnapId;
    return this._withCdp(async (dbg, worldId) => {
      const { result: locRes } = await dbg.sendCommand("Runtime.callFunctionOn", {
        executionContextId: worldId,
        functionDeclaration: buildDomFunction("locateRef"),
        arguments: [{ value: sid }, { value: ref }],
        returnByValue: true,
      });
      const loc = locRes?.value;
      if (!loc?.ok) return loc || { ok: false, error: "stale_ref" };
      if (loc.covered) {
        const { result: clk } = await dbg.sendCommand("Runtime.callFunctionOn", {
          executionContextId: worldId,
          functionDeclaration: buildDomFunction("clickRef"),
          arguments: [{ value: sid }, { value: ref }],
          returnByValue: true,
        });
        return clk?.value || { ok: false };
      }
      await dbg.sendCommand("Input.dispatchMouseEvent", { type: "mouseMoved", x: loc.x, y: loc.y });
      await dbg.sendCommand("Input.dispatchMouseEvent", { type: "mousePressed", x: loc.x, y: loc.y, button: "left", clickCount: 1 });
      await dbg.sendCommand("Input.dispatchMouseEvent", { type: "mouseReleased", x: loc.x, y: loc.y, button: "left", clickCount: 1 });
      await new Promise((r) => setTimeout(r, 600));
      return { ok: true, x: loc.x, y: loc.y, text: loc.text, href: loc.href };
    });
  }

  async typeRef(snapId, ref, text, submit = false) {
    const sid = snapId || this.lastSnapId;
    const res = await this._callDom("typeRef", [sid, ref, text, false]);
    if (res?.ok && submit) {
      await this._withCdp(async (dbg) => {
        await dbg.sendCommand("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
        await dbg.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      });
      await new Promise((r) => setTimeout(r, 900));
    }
    return res;
  }

  async extractContent(maxChars = 8000) {
    return this._callDom("extractContent", [maxChars]);
  }

  async findImages(limit = 10) {
    return this._callDom("findImages", [{ limit }]);
  }

  async screenshotCrop(rect) {
    if (!this.win || this.win.isDestroyed()) return null;
    const wc = this.win.webContents;
    const area = rect && rect.width > 0 && rect.height > 0
      ? {
          x: Math.max(0, Math.round(rect.x - 40)),
          y: Math.max(0, Math.round(rect.y - 40)),
          width: Math.max(40, Math.round(rect.width + 80)),
          height: Math.min(240, Math.max(40, Math.round(rect.height + 80))),
        }
      : undefined;
    const img = await wc.capturePage(area);
    return img.toDataURL();
  }

  getDownloads() {
    return this.downloads.slice();
  }

  async close() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }
}

module.exports = { EmbeddedBrowser, isAllowedEmbeddedUrl };
