const { execFile, spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");
const { saveFile } = require("./save-file");
const { isFile, resolveAlias } = require("./windows-apps");

const execFileAsync = promisify(execFile);
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const DESTRUCTIVE_RE = /^(?:format|diskpart|regedit|bcdedit|cipher|vssadmin|sc|netsh|shutdown|restart-computer)(?:\.(?:exe|com|bat|cmd))?$/i;
const SKIP_NAME_RE = /\b(?:uninstall|remove|readme|release notes|documentation|help|manual|website|license)\b/i;

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\.exe$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function asArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

async function runPsJson(script) {
  if (process.platform !== "win32") return [];
  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { timeout: 15000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
    );
    const trimmed = String(stdout || "").trim();
    if (!trimmed) return [];
    return asArray(JSON.parse(trimmed));
  } catch {
    return [];
  }
}

async function loadStartMenu() {
  const script = `
$roots = @($env:ProgramData + "\\Microsoft\\Windows\\Start Menu\\Programs", $env:APPDATA + "\\Microsoft\\Windows\\Start Menu\\Programs")
$sh = New-Object -ComObject WScript.Shell
$out = @()
foreach ($r in $roots) {
  if (Test-Path $r) {
    Get-ChildItem -Path $r -Filter "*.lnk" -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
      try {
        $s = $sh.CreateShortcut($_.FullName)
        if ($s.TargetPath -and $s.TargetPath.ToLower().EndsWith(".exe")) {
          $out += [PSCustomObject]@{ name = $_.BaseName; target = $s.TargetPath; source = "startmenu" }
        }
      } catch {}
    }
  }
}
$out | ConvertTo-Json -Compress -Depth 2
`;
  return runPsJson(script);
}

async function loadStartApps() {
  const script = `Get-StartApps | ForEach-Object { [PSCustomObject]@{ name = $_.Name; appId = $_.AppID; source = "store" } } | ConvertTo-Json -Compress -Depth 2`;
  return runPsJson(script);
}

async function loadRegistry() {
  const script = `
$paths = @("HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*", "HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\*")
$out = @()
Get-ItemProperty -Path $paths -ErrorAction SilentlyContinue | ForEach-Object {
  $exe = $_."(default)"
  if ($exe -and (Test-Path $exe)) {
    $out += [PSCustomObject]@{ name = [System.IO.Path]::GetFileNameWithoutExtension($_.PSChildName); target = $exe.Trim('"'); source = "registry" }
  }
}
$out | ConvertTo-Json -Compress -Depth 2
`;
  return runPsJson(script);
}

function isDestructive(entry) {
  if (!entry) return false;
  const targetBase = entry.target ? path.win32.basename(entry.target) : "";
  const nameToken = normalize(entry.name || "").replace(/\s+/g, "");
  return DESTRUCTIVE_RE.test(targetBase) || DESTRUCTIVE_RE.test(nameToken);
}

function cleanEntries(raw) {
  const seen = new Set();
  const list = [];
  for (const row of raw) {
    if (!row || typeof row.name !== "string") continue;
    const name = row.name.trim();
    if (!name || SKIP_NAME_RE.test(name)) continue;
    const target = typeof row.target === "string" ? row.target.trim() : "";
    const appId = typeof row.appId === "string" ? row.appId.trim() : "";
    if (!target && !appId) continue;
    if (target && SKIP_NAME_RE.test(path.win32.basename(target))) continue;
    const key = normalize(name) + "|" + (target || appId).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({
      name,
      norm: normalize(name),
      ...(target ? { target } : {}),
      ...(appId ? { appId } : {}),
      source: row.source || "unknown",
    });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

function createAppIndex({
  cacheFile,
  loaders = {
    startMenu: loadStartMenu,
    startApps: loadStartApps,
    registry: loadRegistry,
  },
  ttlMs = CACHE_TTL_MS,
} = {}) {
  let entries = [];
  let loadedAt = 0;

  function loadCache() {
    if (!cacheFile || !fs.existsSync(cacheFile)) return false;
    try {
      const data = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      if (Array.isArray(data?.entries) && Number.isFinite(data?.updatedAt)) {
        entries = data.entries;
        loadedAt = data.updatedAt;
        return Date.now() - loadedAt < ttlMs;
      }
    } catch {}
    return false;
  }

  async function refresh() {
    const [sm, sa, rg] = await Promise.all([
      loaders.startMenu?.().catch(() => []) ?? [],
      loaders.startApps?.().catch(() => []) ?? [],
      loaders.registry?.().catch(() => []) ?? [],
    ]);
    entries = cleanEntries([...sm, ...sa, ...rg]);
    loadedAt = Date.now();
    if (cacheFile) {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      saveFile(cacheFile, JSON.stringify({ updatedAt: loadedAt, entries }));
    }
    return entries;
  }

  async function ensureFresh() {
    if (entries.length && Date.now() - loadedAt < ttlMs) return entries;
    if (loadCache()) return entries;
    return refresh();
  }

  function score(entry, queryNorm, tokens) {
    if (entry.norm === queryNorm) return 100;
    const stripped = entry.norm.replace(/\s+\d+(?:\.\d+)*$/, "");
    if (stripped === queryNorm) return 95;
    if (entry.norm.startsWith(queryNorm + " ")) return 85;
    if (entry.norm.startsWith(queryNorm)) return 75;
    if (tokens.length && tokens.every((t) => entry.norm.split(" ").includes(t)))
      return 70;
    if (queryNorm.length >= 3 && entry.norm.includes(queryNorm)) return 55;
    return 0;
  }

  function find(query) {
    const queryNorm = normalize(query);
    if (!queryNorm) return { status: "missing" };
    const tokens = queryNorm.split(" ").filter(Boolean);
    const ranked = [];
    for (const entry of entries) {
      const s = score(entry, queryNorm, tokens);
      if (s > 0) ranked.push({ entry, s });
    }
    if (!ranked.length) return { status: "missing" };
    ranked.sort((a, b) => b.s - a.s || a.entry.name.length - b.entry.name.length);
    const topScore = ranked[0].s;
    const top = ranked.filter((r) => r.s === topScore).map((r) => r.entry);
    if (topScore >= 95 || top.length === 1) {
      return { status: "exact", entry: top[0] };
    }
    // Multiple distinct apps tied (e.g. "adobe" matching Photoshop & Premiere)
    const uniqueTargets = new Set(top.map((e) => (e.target || e.appId).toLowerCase()));
    if (uniqueTargets.size === 1) return { status: "exact", entry: top[0] };
    return { status: "ambiguous", candidates: top.slice(0, 8) };
  }

  async function launch(entry, { env = process.env, exists = isFile, run = spawn } = {}) {
    if (!entry) throw Error("No app specified.");
    if (entry.appId) {
      const explorer = path.win32.join(env.SystemRoot || "C:\\Windows", "explorer.exe");
      const child = run(explorer, ["shell:AppsFolder\\" + entry.appId], {
        detached: true,
        stdio: "ignore",
        shell: false,
      });
      await once(child, "spawn");
      child.unref();
      return entry.name;
    }
    if (!entry.target || !exists(entry.target))
      throw Error(entry.name + " executable was not found.");
    const child = run(entry.target, [], {
      detached: true,
      stdio: "ignore",
      shell: false,
    });
    await once(child, "spawn");
    child.unref();
    return path.win32.basename(entry.target);
  }

  return {
    refresh,
    ensureFresh,
    find,
    launch,
    list: () => entries.slice(),
    isDestructive,
    resolveAlias,
  };
}

module.exports = { createAppIndex, isDestructive, normalize };
