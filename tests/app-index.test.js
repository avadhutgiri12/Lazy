const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { windowsApps, appAliases, openWindowsApp } = require("../app/windows-apps");
const { createAppIndex } = require("../app/app-index");

test("PowerPoint and common aliases exist in Tier-1 Windows apps", () => {
  assert.ok(windowsApps.includes("powerpoint"));
  assert.ok(windowsApps.includes("outlook"));
  assert.ok(windowsApps.includes("onenote"));
  assert.ok(windowsApps.includes("paint"));
  assert.ok(windowsApps.includes("terminal"));
  assert.equal(appAliases["ppt"], "powerpoint");
  assert.equal(appAliases["power point"], "powerpoint");
  assert.equal(appAliases["microsoft powerpoint"], "powerpoint");
  assert.equal(appAliases["slides"], "powerpoint");
});

test("openWindowsApp resolves POWERPNT.EXE for powerpoint", async () => {
  const launched = [];
  const fakeExe = "C:\\Program Files\\Microsoft Office\\root\\Office16\\POWERPNT.EXE";
  const result = await openWindowsApp("powerpoint", {
    env: { ProgramFiles: "C:\\Program Files", SystemRoot: "C:\\Windows" },
    exists: (p) => p.toLowerCase() === fakeExe.toLowerCase(),
    run: (file, args) => {
      launched.push({ file, args });
      const { EventEmitter } = require("node:events");
      const child = new EventEmitter();
      child.unref = () => {};
      process.nextTick(() => child.emit("spawn"));
      return child;
    },
  });
  assert.equal(result, "POWERPNT.EXE");
  assert.equal(launched.length, 1);
  assert.equal(launched[0].file, fakeExe);
});

test("createAppIndex indexes Start Menu, Registry, and Store apps while excluding uninstallers", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-appidx-"));
  const cacheFile = path.join(dir, "app-index.json");
  try {
    const idx = createAppIndex({
      cacheFile,
      loaders: {
        startMenu: async () => [
          { name: "Blender 4.2", target: "C:\\Program Files\\Blender\\blender.exe", source: "startmenu" },
          { name: "Uninstall Blender", target: "C:\\Program Files\\Blender\\uninstall.exe", source: "startmenu" },
        ],
        startApps: async () => [
          { name: "Obsidian", appId: "Obsidian.App_abc!App", source: "store" },
        ],
        registry: async () => [
          { name: "vlc", target: "C:\\Program Files\\VideoLAN\\VLC\\vlc.exe", source: "registry" },
        ],
      },
    });
    const list = await idx.refresh();
    assert.ok(list.some((a) => a.name === "Blender 4.2"));
    assert.ok(!list.some((a) => /uninstall/i.test(a.name)));
    assert.equal(idx.find("blender").status, "exact");
    assert.equal(idx.find("obsidian").status, "exact");
    assert.equal(idx.find("vlc").status, "exact");
    assert.equal(idx.find("nonexistent-xyz-app").status, "missing");
    assert.ok(fs.existsSync(cacheFile));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("createAppIndex returns ambiguous when multiple apps match fuzzy query", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-appidx-amb-"));
  try {
    const idx = createAppIndex({
      cacheFile: path.join(dir, "app-index.json"),
      loaders: {
        startMenu: async () => [
          { name: "Adobe Photoshop 2026", target: "C:\\Adobe\\Photoshop.exe", source: "startmenu" },
          { name: "Adobe Premiere Pro 2026", target: "C:\\Adobe\\Premiere.exe", source: "startmenu" },
        ],
        startApps: async () => [],
        registry: async () => [],
      },
    });
    await idx.refresh();
    const res = idx.find("adobe");
    assert.equal(res.status, "ambiguous");
    assert.equal(res.candidates.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("createAppIndex flags destructive system binaries", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-appidx-dst-"));
  try {
    const idx = createAppIndex({ cacheFile: path.join(dir, "app-index.json"), loaders: { startMenu: async () => [], startApps: async () => [], registry: async () => [] } });
    assert.equal(idx.isDestructive({ name: "Registry Editor", target: "C:\\Windows\\regedit.exe" }), true);
    assert.equal(idx.isDestructive({ name: "DiskPart", target: "C:\\Windows\\System32\\diskpart.exe" }), true);
    assert.equal(idx.isDestructive({ name: "Format", target: "C:\\Windows\\System32\\format.com" }), true);
    assert.equal(idx.isDestructive({ name: "BCDEdit", target: "C:\\Windows\\System32\\bcdedit.exe" }), true);
    assert.equal(idx.isDestructive({ name: "PowerPoint", target: "C:\\Program Files\\Microsoft Office\\root\\Office16\\POWERPNT.EXE" }), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
