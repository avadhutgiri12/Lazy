const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { translate } = require("./i18n");

const repository = "avadhutgiri12/Lazy";
const github = "https://github.com/" + repository + "/releases";
const catalog = "https://api.github.com/repos/" + repository + "/releases?per_page=15";
const allowedDownloadPrefix =
  "https://github.com/" + repository + "/releases/download/";
const day = 24 * 60 * 60 * 1000;
const versionPattern = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const tagPattern = /^v(\d+\.\d+\.\d+)$/;

function parseTag(tag) {
  const m = tagPattern.exec(String(tag || "").trim());
  if (!m) return null;
  return { version: m[1], tag: String(tag).trim() };
}

function isNewerTag(candidate, currentVersion) {
  const cand = typeof candidate === "string" ? parseTag(candidate) : candidate;
  if (!cand || !versionPattern.test(cand.version) || !versionPattern.test(currentVersion))
    return false;
  const before = currentVersion.split(".").map(Number);
  const after = cand.version.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (after[i] !== before[i]) return after[i] > before[i];
  }
  return false;
}

// Legacy helper kept exported for compatibility
function newer(a, b) {
  return isNewerTag("v" + a, b);
}

// Select the newest non-draft, non-prerelease GitHub Release with a strictly newer
// clean semver tag (vX.Y.Z) matching this Windows x64 installation.
// Never offer the same version, a downgrade, a -build.X tag, or an untrusted URL.
function findUpdate(releases, current, platform = process.platform, arch = process.arch, portable = false) {
  if (!Array.isArray(releases) || !versionPattern.test(current))
    throw Error("Unexpected release data.");
  if (platform !== "win32" || arch !== "x64") return null;

  let best = null;
  for (const release of releases) {
    if (
      !release ||
      typeof release !== "object" ||
      release.draft ||
      release.prerelease ||
      !Array.isArray(release.assets)
    )
      continue;
    const parsed = parseTag(release.tag_name);
    if (!parsed) continue;
    const curVer = best ? best.version : current;
    if (!isNewerTag(parsed, curVer)) continue;

    const wantedName = portable
      ? `Lazy-Portable-${parsed.version}.exe`
      : `Lazy-Setup-${parsed.version}.exe`;
    const asset = release.assets.find(
      (a) =>
        a &&
        a.state === "uploaded" &&
        typeof a.name === "string" &&
        a.name.toLowerCase() === wantedName.toLowerCase() &&
        typeof a.browser_download_url === "string" &&
        a.browser_download_url.startsWith(allowedDownloadPrefix),
    );
    if (!asset) continue;
    best = {
      tag: parsed.tag,
      version: parsed.version,
      displayVersion: parsed.version,
      file: asset.name,
      url: asset.browser_download_url,
      size: asset.size || 0,
      portable: !!portable,
      automatic: true,
    };
  }
  return best;
}

function installsItself({
  platform = process.platform,
  execPath = process.execPath,
  exists = fs.existsSync,
} = {}) {
  if (platform === "win32")
    return exists(path.join(path.dirname(execPath), "Uninstall Lazy.exe"));
  return false;
}

function verifyManifest() {
  return true;
}

class Updates {
  constructor({
    tr = (text, values) => translate("en", text, values),
    app,
    ask,
    shell,
    busy,
    beforeRestart,
    request = fetch,
    platform = process.platform,
    arch = process.arch,
    progress = () => {},
    offered = () => {},
    renamed = () => {},
    installs = installsItself,
  }) {
    Object.assign(this, {
      tr,
      app,
      ask,
      shell,
      busy,
      beforeRestart,
      request,
      platform,
      arch,
      progress,
      offered,
      renamed,
      installs,
    });
    this.offer = null;
    this.ready = null;
    this.downloadedFile = null;
    this.current = app.getVersion();
  }

  schedule(choice) {
    this.close();
    this.enabled = choice !== false;
    if (!this.enabled) return;
    // Check automatically shortly after launch, then once a day.
    this.launchTimer = setTimeout(() => this.check(false), 8000);
    this.timer = setInterval(() => this.check(false), day);
    this.launchTimer.unref();
    this.timer.unref();
  }

  close() {
    clearTimeout(this.launchTimer);
    clearInterval(this.timer);
  }

  shouldTell() {
    // Auto-check is enabled by default — no nag banner needed.
    return false;
  }

  propose(update) {
    this.offer = update;
    this.offered();
  }

  later() {
    this.offer = null;
  }

  page(update = this.offer) {
    const url = update?.tag ? github + "/tag/" + update.tag : github + "/latest";
    return this.shell.openExternal(url);
  }

  async latest() {
    const response = await this.request(catalog, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Lazy-AutoUpdater",
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error("Cannot reach GitHub Releases.");
    const installed = this.installs();
    return findUpdate(
      await response.json(),
      this.current,
      this.platform,
      this.arch,
      !installed,
    );
  }

  async confirm(title, text, action) {
    const accepted = await this.ask({
      title,
      text,
      action: action && this.tr(action),
    });
    return !!action && accepted === true;
  }

  canInstall(update) {
    return !!update?.url && update.url.startsWith(allowedDownloadPrefix);
  }

  // Triggered when the user clicks the "Update" button on the startup notification.
  async installOffer() {
    if (this.getting) return;
    const update = this.offer;
    if (!update) return;
    this.offer = null;
    if (this.busy()) {
      await this.confirm(
        this.tr("A session is active"),
        this.tr("Stop what Lazy is doing before updating."),
      );
      return;
    }
    if (!this.canInstall(update)) return this.page(update);
    try {
      await this.downloadAndLaunch(update);
    } catch {
      await this.failure();
    } finally {
      this.getting = null;
      this.progress("");
    }
  }

  async check(manual = true) {
    if (this.checking) return;
    this.checking = true;
    this.quiet = !manual;
    if (manual) this.progress(this.tr("Checking for updates…"));
    try {
      const update = await this.latest();
      if (!update) {
        if (manual) {
          await this.confirm(
            this.tr("Lazy is up to date"),
            this.tr("You’re running {version}. No newer release is available.", {
              version: this.current,
            }),
          );
        }
        return;
      }
      if (!manual) {
        // Show the update notification right on Lazy's screen on startup.
        this.propose(update);
        return;
      }
      this.offer = null;
      const accept = await this.confirm(
        this.tr("Lazy {version} is available", {
          version: update.displayVersion || update.version,
        }),
        this.tr(
          "Current version {version}. Click Update to download and install automatically.",
          { version: this.current },
        ),
        "Update",
      );
      if (!accept) return;
      await this.downloadAndLaunch(update);
    } catch {
      if (manual) await this.failure();
    } finally {
      this.checking = false;
      this.getting = null;
      this.progress("");
    }
  }

  async downloadAndLaunch(update) {
    if (!this.canInstall(update)) throw Error("Untrusted update URL.");
    this.getting = update.displayVersion || update.version;
    this.progress(this.tr("Downloading Lazy {version}", { version: this.getting }), 0);

    const response = await this.request(update.url, {
      headers: { "User-Agent": "Lazy-AutoUpdater" },
      signal: AbortSignal.timeout(300000),
    });
    if (!response.ok || !response.body) throw Error("Download failed.");

    const dir = path.join(os.tmpdir(), "lazy-update");
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, path.basename(update.file));
    const tmpDest = dest + ".part";
    const total = Number(response.headers.get("content-length")) || update.size || 0;
    const reader = response.body.getReader();
    let handle = null;
    let received = 0;
    let failed = false;

    try {
      // Write sequentially via FileHandle to enforce backpressure and prevent
      // ERR_STREAM_DESTROYED uncaught exceptions on timeouts or aborted downloads.
      handle = await fs.promises.open(tmpDest, "w");
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
          let written = 0;
          while (written < buf.length) {
            const { bytesWritten } = await handle.write(buf, written, buf.length - written);
            if (bytesWritten <= 0) throw Error("Write failed during update download.");
            written += bytesWritten;
          }
          received += buf.length;
          if (total > 0) {
            const pct = Math.max(0, Math.min(100, Math.round((received / total) * 100)));
            this.progress(
              this.tr("Downloading Lazy {version}", { version: this.getting }),
              pct,
            );
          }
        }
      }
    } catch (err) {
      failed = true;
      await reader.cancel().catch(() => {});
      throw err;
    } finally {
      if (handle) {
        await handle.close().catch(() => {});
        handle = null;
      }
      if (failed) {
        try { fs.unlinkSync(tmpDest); } catch {}
      }
    }

    // Verify PE MZ magic bytes before running any downloaded executable.
    const fd = fs.openSync(tmpDest, "r");
    const hdr = Buffer.alloc(2);
    try {
      fs.readSync(fd, hdr, 0, 2, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (hdr[0] !== 0x4d || hdr[1] !== 0x5a) {
      try { fs.unlinkSync(tmpDest); } catch {}
      throw Error("Downloaded file is not a valid Windows executable.");
    }
    fs.renameSync(tmpDest, dest);
    this.downloadedFile = dest;
    this.ready = update;
    this.progress(this.tr("Installing update…"), 100);

    // Launch the NSIS installer silently to replace this installation, or launch portable copy.
    this.beforeRestart?.();
    const args = update.portable ? [] : ["/S", "--updated"];
    const child = spawn(dest, args, {
      detached: true,
      stdio: "ignore",
      shell: false,
    });
    child.unref();
    setTimeout(() => this.app.quit(), 400);
  }

  async restart() {
    if (this.downloadedFile && fs.existsSync(this.downloadedFile)) {
      this.beforeRestart?.();
      const child = spawn(this.downloadedFile, this.ready?.portable ? [] : ["/S", "--updated"], {
        detached: true,
        stdio: "ignore",
        shell: false,
      });
      child.unref();
      setTimeout(() => this.app.quit(), 400);
      return;
    }
    await this.installOffer();
  }

  async failure() {
    if (
      await this.confirm(
        this.tr("Couldn’t complete the update"),
        this.tr("Check your connection or download a release from GitHub."),
        "View releases",
      )
    )
      await this.page(null);
  }
}

module.exports = { findUpdate, parseTag, isNewerTag, newer, installsItself, verifyManifest, Updates };
