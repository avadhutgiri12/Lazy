const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { statSync, realpathSync } = require("node:fs");
const { win32: path } = require("node:path");

const office = (exe) => [
  "Microsoft Office/root/Office16/" + exe,
  "Microsoft Office/Office16/" + exe,
  "Microsoft Office/Office15/" + exe,
];
const chrome = "Google/Chrome/Application/chrome.exe";

const apps = {
  chrome: { label: "Google Chrome", paths: [chrome], user: chrome },
  edge: {
    label: "Microsoft Edge",
    paths: ["Microsoft/Edge/Application/msedge.exe"],
  },
  powerpoint: { label: "PowerPoint", paths: office("POWERPNT.EXE") },
  word: { label: "Word", paths: office("WINWORD.EXE") },
  excel: { label: "Excel", paths: office("EXCEL.EXE") },
  outlook: { label: "Outlook", paths: office("OUTLOOK.EXE") },
  onenote: { label: "OneNote", paths: office("ONENOTE.EXE") },
  access: { label: "Access", paths: office("MSACCESS.EXE") },
  publisher: { label: "Publisher", paths: office("MSPUB.EXE") },
  vscode: {
    label: "VS Code",
    paths: ["Microsoft VS Code/Code.exe"],
    user: "Programs/Microsoft VS Code/Code.exe",
  },
  notepad: { label: "Notepad", sys: "notepad.exe" },
  calculator: { label: "Calculator", sys: "calc.exe" },
  paint: { label: "Paint", sys: "mspaint.exe" },
  taskmgr: { label: "Task Manager", sys: "taskmgr.exe" },
  explorer: { label: "File Explorer", win: "explorer.exe" },
  cmd: { label: "Command Prompt", sys: "cmd.exe" },
  powershell: {
    label: "PowerShell",
    sys: "WindowsPowerShell/v1.0/powershell.exe",
  },
  terminal: {
    label: "Windows Terminal",
    id: "Microsoft.WindowsTerminal_8wekyb3d8bbwe!App",
  },
  photos: {
    label: "Photos",
    id: "Microsoft.Windows.Photos_8wekyb3d8bbwe!App",
  },
  settings: { label: "Settings", uri: "ms-settings:" },
  whatsapp: {
    label: "WhatsApp",
    id: "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App",
  },
  teams: { label: "Teams", id: "MSTeams_8wekyb3d8bbwe!MSTeams" },
  slack: {
    label: "Slack",
    user: "slack/slack.exe",
    id: "com.tinyspeck.slackdesktop_8yrtsj140pw4g!Slack",
  },
  discord: {
    label: "Discord",
    user: "Discord/Update.exe",
    args: ["--processStart", "Discord.exe"],
  },
  spotify: {
    label: "Spotify",
    id: "SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify",
  },
};

const appAliases = Object.freeze({
  ppt: "powerpoint",
  pptx: "powerpoint",
  "power point": "powerpoint",
  "microsoft powerpoint": "powerpoint",
  "ms powerpoint": "powerpoint",
  slides: "powerpoint",
  doc: "word",
  docx: "word",
  "ms word": "word",
  "microsoft word": "word",
  xls: "excel",
  xlsx: "excel",
  spreadsheet: "excel",
  "ms excel": "excel",
  "microsoft excel": "excel",
  "microsoft outlook": "outlook",
  "one note": "onenote",
  "google chrome": "chrome",
  "microsoft edge": "edge",
  "visual studio code": "vscode",
  "vs code": "vscode",
  "file explorer": "explorer",
  files: "explorer",
  calc: "calculator",
  "task manager": "taskmgr",
  "windows terminal": "terminal",
  wt: "terminal",
  "command prompt": "cmd",
  "ms paint": "paint",
  "system settings": "settings",
  "system preferences": "settings",
  browser: "chrome",
});

const windowsApps = Object.freeze(Object.keys(apps));

function isFile(file) {
  try {
    return (
      statSync(file).isFile() &&
      realpathSync.native(file).toLowerCase() === file.toLowerCase()
    );
  } catch {
    return false;
  }
}

let getPackages;
function registered(family) {
  getPackages ??= require("koffi")
    .load("kernel32.dll")
    .func(
      "int GetPackagesByPackageFamily(const char16_t *, void *, void *, void *, void *)",
    );
  const count = Buffer.alloc(4);
  const result = getPackages(family, count, null, Buffer.alloc(4), null);
  return result === 122 && count.readUInt32LE() > 0; // ERROR_INSUFFICIENT_BUFFER
}

function resolveAlias(name) {
  const clean = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\.exe$/i, "")
    .replace(/\s+/g, " ");
  if (windowsApps.includes(clean)) return clean;
  return appAliases[clean] || null;
}

async function openWindowsApp(
  name,
  {
    env = process.env,
    exists = isFile,
    installed = registered,
    run = spawn,
  } = {},
) {
  const key = resolveAlias(name);
  if (!key) throw Error("Unsupported app");
  const app = apps[key];
  const candidates = [];
  const add = (root, relative) => {
    if (root && /^[a-z]:[\\/]/i.test(root) && !root.split(/[\\/]/).includes(".."))
      candidates.push(path.join(root, relative));
  };
  let args = app.args ? [...app.args] : [];
  if (app.uri) {
    add(env.SystemRoot || "C:\\Windows", "explorer.exe");
    args = [app.uri];
  } else if (app.sys) {
    add(path.join(env.SystemRoot || "C:\\Windows", "System32"), app.sys);
  } else if (app.win) {
    add(env.SystemRoot || "C:\\Windows", app.win);
  } else {
    if (app.paths) {
      for (const root of new Set([
        env.ProgramFiles,
        env.ProgramW6432,
        env["ProgramFiles(x86)"],
      ]))
        for (const relative of app.paths) add(root, relative);
    }
    if (app.user) add(env.LOCALAPPDATA, app.user);
  }

  let file = candidates.find(exists);
  if (!file && app.id) {
    try {
      if (installed(app.id.split("!")[0])) {
        add(env.SystemRoot || "C:\\Windows", "explorer.exe");
        file = candidates.find(exists);
        args = ["shell:AppsFolder\\" + app.id];
      }
    } catch {
      throw Error("Could not check whether " + app.label + " is installed.");
    }
  }
  if (!file)
    throw Error(
      app.label + " was not found in a standard Windows installation.",
    );
  try {
    const child = run(file, args, {
      detached: true,
      stdio: "ignore",
      shell: false,
    });
    await once(child, "spawn");
    child.unref();
    if (!app.id && !app.uri) return path.basename(file);
    return app.label;
  } catch {
    throw Error("Could not open " + app.label + ".");
  }
}

function findBrowserExecutable(kind = "chrome", env = process.env, exists = isFile) {
  const key = kind === "edge" ? "edge" : "chrome";
  const app = apps[key];
  const candidates = [];
  for (const root of new Set([
    env.ProgramFiles,
    env.ProgramW6432,
    env["ProgramFiles(x86)"],
  ])) {
    if (root && /^[a-z]:[\\/]/i.test(root)) {
      for (const rel of app.paths || []) candidates.push(path.join(root, rel));
    }
  }
  if (app.user && env.LOCALAPPDATA) {
    candidates.push(path.join(env.LOCALAPPDATA, app.user));
  }
  return candidates.find(exists) || null;
}

module.exports = {
  windowsApps,
  appAliases,
  resolveAlias,
  openWindowsApp,
  findBrowserExecutable,
  isFile,
};
