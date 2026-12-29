const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const WebSocket = require("ws");
const { buildDomFunction } = require("./dom-script");
const { findBrowserExecutable } = require("../windows-apps");

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

function getJson(url, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return reject(Error("HTTP " + res.statusCode));
      }
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on("timeout", () => req.destroy(Error("timeout")));
    req.on("error", reject);
  });
}

async function probeCdp(port = 9222, timeoutMs = 700) {
  try {
    const info = await getJson(`http://127.0.0.1:${port}/json/version`, timeoutMs);
    return info?.webSocketDebuggerUrl ? info : null;
  } catch {
    return null;
  }
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.sessionId = null;
    this.worldId = null;
    this.child = null;
    this.downloads = new Map();
    this.lastSnapId = null;
    this.kind = "cdp";
  }

  async connect(timeoutMs = 10000) {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl, {
        perMessageDeflate: false,
        handshakeTimeout: timeoutMs,
      });
      this.ws = ws;
      ws.once("open", resolve);
      ws.once("error", reject);
      ws.on("message", (buf) => this._onMessage(buf));
      ws.on("close", () => this._rejectAll(Error("CDP disconnected")));
    });
  }

  _rejectAll(err) {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  _onMessage(buf) {
    let msg;
    try {
      msg = JSON.parse(buf.toString("utf8"));
    } catch {
      return;
    }
    if (msg.id && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p.reject(Error(msg.error.message || "CDP error"));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method && this.listeners.has(msg.method)) {
      for (const fn of this.listeners.get(msg.method)) {
        try {
          fn(msg.params, msg.sessionId);
        } catch {}
      }
    }
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }

  send(method, params = {}, { sessionId = this.sessionId, timeoutMs = 15000 } = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(Error("CDP socket is not open."));
    }
    const id = ++this.seq;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(Error(`CDP timeout: ${method}`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify(payload));
    });
  }

  async attachNewTab(url = "about:blank", downloadDir = null) {
    const { targetId } = await this.send(
      "Target.createTarget",
      { url },
      { sessionId: null },
    );
    const { sessionId } = await this.send(
      "Target.attachToTarget",
      { targetId, flatten: true },
      { sessionId: null },
    );
    this.sessionId = sessionId;
    this.targetId = targetId;
    await this.send("Page.enable");
    await this.send("Runtime.enable");
    if (downloadDir) {
      fs.mkdirSync(downloadDir, { recursive: true });
      await this.send(
        "Browser.setDownloadBehavior",
        { behavior: "allow", downloadPath: downloadDir, eventsEnabled: true },
        { sessionId: null },
      ).catch(() => {});
      this.on("Browser.downloadWillBegin", (p) => {
        if (p?.guid) {
          this.downloads.set(p.guid, {
            guid: p.guid,
            url: p.url,
            suggestedFilename: p.suggestedFilename,
            path: path.join(downloadDir, p.suggestedFilename || p.guid),
            state: "inProgress",
          });
        }
      });
      this.on("Browser.downloadProgress", (p) => {
        const d = this.downloads.get(p?.guid);
        if (d) {
          d.state = p.state;
          d.receivedBytes = p.receivedBytes;
          d.totalBytes = p.totalBytes;
        }
      });
    }
    await this.ensureIsolatedWorld();
  }

  async ensureIsolatedWorld() {
    const { frameTree } = await this.send("Page.getFrameTree");
    const frameId = frameTree?.frame?.id;
    const { executionContextId } = await this.send("Page.createIsolatedWorld", {
      frameId,
      worldName: "Lazy controls",
      grantUniveralAccess: false,
    });
    this.worldId = executionContextId;
    return executionContextId;
  }

  async callDom(op, args = []) {
    if (!this.worldId) await this.ensureIsolatedWorld();
    const { result, exceptionDetails } = await this.send("Runtime.callFunctionOn", {
      executionContextId: this.worldId,
      functionDeclaration: buildDomFunction(op),
      arguments: args.map((value) => ({ value })),
      returnByValue: true,
      awaitPromise: false,
    });
    if (exceptionDetails) {
      throw Error(exceptionDetails.text || "DOM script error");
    }
    return result?.value;
  }

  async waitForSettle(maxWaitMs = 12000) {
    const start = Date.now();
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        off();
        clearTimeout(timer);
        resolve();
      };
      const off = this.on("Page.loadEventFired", finish);
      const timer = setTimeout(finish, Math.max(500, maxWaitMs - (Date.now() - start)));
    });
    await new Promise((r) => setTimeout(r, 450));
    await this.ensureIsolatedWorld();
  }

  async navigate(url) {
    this.lastSnapId = null;
    await this.send("Page.navigate", { url });
    await this.waitForSettle();
  }

  async snapshot(options = {}) {
    const snap = await this.callDom("snapshot", [options]);
    if (snap?.snapId) this.lastSnapId = snap.snapId;
    return snap;
  }

  async searchResults(options = {}) {
    const res = await this.callDom("searchResults", [options]);
    if (res?.snapId) this.lastSnapId = res.snapId;
    return res;
  }

  async locateRef(snapId, ref) {
    return this.callDom("locateRef", [snapId || this.lastSnapId, ref]);
  }

  async clickRef(snapId, ref) {
    const sid = snapId || this.lastSnapId;
    const loc = await this.callDom("locateRef", [sid, ref]);
    if (!loc?.ok) return loc || { ok: false, error: "stale_ref" };
    if (loc.covered) {
      const clicked = await this.callDom("clickRef", [sid, ref]);
      await new Promise((r) => setTimeout(r, 600));
      await this.ensureIsolatedWorld().catch(() => {});
      return clicked;
    }
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: loc.x,
      y: loc.y,
    });
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: loc.x,
      y: loc.y,
      button: "left",
      clickCount: 1,
    });
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: loc.x,
      y: loc.y,
      button: "left",
      clickCount: 1,
    });
    await new Promise((r) => setTimeout(r, 600));
    await this.ensureIsolatedWorld().catch(() => {});
    return { ok: true, x: loc.x, y: loc.y, text: loc.text, href: loc.href };
  }

  async typeRef(snapId, ref, text, submit = false) {
    const sid = snapId || this.lastSnapId;
    const res = await this.callDom("typeRef", [sid, ref, text, false]);
    if (res?.ok && submit) {
      await this.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await this.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await this.waitForSettle(8000);
    }
    return res;
  }

  async extractContent(maxChars = 8000) {
    return this.callDom("extractContent", [maxChars]);
  }

  async findImages(limit = 10) {
    return this.callDom("findImages", [{ limit }]);
  }

  async screenshotCrop(rect) {
    const params = { format: "png" };
    if (rect && rect.width > 0 && rect.height > 0) {
      const pad = 40;
      params.clip = {
        x: Math.max(0, rect.x - pad),
        y: Math.max(0, rect.y - pad),
        width: rect.width + pad * 2,
        height: Math.min(260, rect.height + pad * 2),
        scale: 1,
      };
    }
    const { data } = await this.send("Page.captureScreenshot", params);
    return data ? "data:image/png;base64," + data : null;
  }

  getDownloads() {
    return Array.from(this.downloads.values());
  }

  async close() {
    try {
      this.ws?.close();
    } catch {}
    this.ws = null;
    this.sessionId = null;
    this.worldId = null;
  }
}

async function attachCdpBrowser({ port = 9222, url = "about:blank", downloadDir } = {}) {
  const info = await probeCdp(port);
  if (!info) throw Error(`No debuggable browser found on 127.0.0.1:${port}.`);
  const session = new CdpSession(info.webSocketDebuggerUrl);
  session.kind = "cdp-attach";
  await session.connect();
  await session.attachNewTab(url, downloadDir);
  return session;
}

async function launchManagedCdpBrowser({
  browser = "chrome",
  profileDir,
  url = "about:blank",
  downloadDir,
} = {}) {
  const exe = findBrowserExecutable(browser);
  if (!exe) {
    throw Error(
      (browser === "edge" ? "Microsoft Edge" : "Google Chrome") +
        " was not found on this PC.",
    );
  }
  const port = await freePort();
  fs.mkdirSync(profileDir, { recursive: true });
  const child = spawn(
    exe,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--new-window",
      "about:blank",
    ],
    { detached: true, stdio: "ignore", shell: false },
  );
  child.unref();

  let info = null;
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline && !info) {
    info = await probeCdp(port, 600);
    if (!info) await new Promise((r) => setTimeout(r, 250));
  }
  if (!info) throw Error(`Could not connect to managed ${browser} window.`);
  const session = new CdpSession(info.webSocketDebuggerUrl);
  session.kind = browser === "edge" ? "cdp-edge" : "cdp-chrome";
  session.child = child;
  session.managedProfile = profileDir;
  await session.connect();
  await session.attachNewTab(url, downloadDir);
  return session;
}

module.exports = {
  CdpSession,
  probeCdp,
  attachCdpBrowser,
  launchManagedCdpBrowser,
};
