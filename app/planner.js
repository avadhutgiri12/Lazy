const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { saveFile } = require("./save-file");

const VALID_STEP_STATUSES = new Set(["pending", "in_progress", "done", "blocked"]);
const MAX_STEPS = 12;
const MAX_NUDGES = 2;

function createPlanner({ tasksDir, maxTasks = 50 } = {}) {
  let active = null;
  let nudges = 0;

  function taskPath(id) {
    if (!/^task_[a-z0-9-]+$/i.test(String(id || ""))) {
      throw Error("Invalid task id.");
    }
    return path.join(tasksDir, id + ".json");
  }

  function persist(task) {
    if (!tasksDir || !task) return;
    fs.mkdirSync(tasksDir, { recursive: true });
    task.updatedAt = Date.now();
    saveFile(taskPath(task.id), JSON.stringify(task, null, 2));
    prune();
  }

  function prune() {
    if (!tasksDir || !fs.existsSync(tasksDir)) return;
    const files = fs
      .readdirSync(tasksDir)
      .filter((f) => /^task_[a-z0-9-]+\.json$/i.test(f))
      .map((f) => {
        const full = path.join(tasksDir, f);
        try {
          return { full, mtime: fs.statSync(full).mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of files.slice(maxTasks)) {
      try {
        fs.unlinkSync(stale.full);
      } catch {}
    }
  }

  function startTask(goal) {
    const cleanGoal = String(goal || "").trim().slice(0, 2000);
    if (!cleanGoal) throw Error("Task goal is required.");
    const now = Date.now();
    active = {
      id: "task_" + now.toString(36) + "-" + randomUUID().slice(0, 8),
      goal: cleanGoal,
      status: "active",
      createdAt: now,
      updatedAt: now,
      steps: [],
      notes: [],
      files: [],
      urls: [],
    };
    nudges = 0;
    persist(active);
    return active;
  }

  function planTask({ goal, steps } = {}) {
    if (!Array.isArray(steps) || !steps.length || steps.length > MAX_STEPS) {
      throw Error(`steps must be an array of 1 to ${MAX_STEPS} items.`);
    }
    if (!active || (goal && String(goal).trim())) {
      startTask(goal || active?.goal || "Task");
    }
    active.steps = steps.map((s, idx) => ({
      id: idx + 1,
      title: String(typeof s === "string" ? s : s?.title || `Step ${idx + 1}`).trim().slice(0, 200),
      status: "pending",
      result: "",
    }));
    active.status = "active";
    nudges = 0;
    persist(active);
    return active;
  }

  function updateStep({ id, status, result } = {}) {
    if (!active) throw Error("No active task.");
    if (!VALID_STEP_STATUSES.has(status)) {
      throw Error("Invalid step status: " + status);
    }
    const step = active.steps.find((s) => s.id === Number(id));
    if (!step) throw Error("Step not found: " + id);
    step.status = status;
    if (result !== undefined) step.result = String(result).trim().slice(0, 500);
    const remaining = active.steps.filter(
      (s) => s.status === "pending" || s.status === "in_progress",
    );
    if (remaining.length === 0) {
      active.status = active.steps.some((s) => s.status === "blocked")
        ? "blocked"
        : "done";
    } else {
      active.status = "active";
    }
    persist(active);
    return step;
  }

  function saveNote({ key, text, sourceUrl } = {}) {
    if (!active) startTask("Research task");
    const cleanKey = String(key || "note").trim().slice(0, 80);
    const cleanText = String(text || "").trim().slice(0, 6000);
    if (!cleanText) throw Error("Note text is required.");
    const existing = active.notes.find((n) => n.key === cleanKey);
    if (existing) {
      existing.text = cleanText;
      if (sourceUrl) existing.sourceUrl = String(sourceUrl).slice(0, 2000);
    } else {
      active.notes.push({
        id: active.notes.length + 1,
        key: cleanKey,
        text: cleanText,
        ...(sourceUrl ? { sourceUrl: String(sourceUrl).slice(0, 2000) } : {}),
      });
    }
    persist(active);
    return active.notes[active.notes.length - 1];
  }

  function registerFile({ path: filePath, kind = "file", bytes = 0, sourceUrl } = {}) {
    if (!active) startTask("Workspace task");
    const cleanPath = String(filePath || "").trim();
    if (!cleanPath) throw Error("File path is required.");
    const record = {
      id: active.files.length + 1,
      path: cleanPath,
      kind,
      bytes: Number(bytes) || 0,
      ...(sourceUrl ? { sourceUrl: String(sourceUrl).slice(0, 2000) } : {}),
    };
    active.files.push(record);
    persist(active);
    return record;
  }

  function registerUrl(url) {
    if (!active || !url) return;
    const u = String(url).trim().slice(0, 2000);
    if (u && !active.urls.includes(u) && active.urls.length < 40) {
      active.urls.push(u);
      persist(active);
    }
  }

  function loadTask(id) {
    const file = taskPath(id);
    if (!fs.existsSync(file)) return null;
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      if (data && data.id) {
        active = data;
        nudges = 0;
        return data;
      }
    } catch {}
    return null;
  }

  function listTasks() {
    if (!tasksDir || !fs.existsSync(tasksDir)) return [];
    const list = [];
    for (const f of fs.readdirSync(tasksDir)) {
      if (!/^task_[a-z0-9-]+\.json$/i.test(f)) continue;
      try {
        const data = JSON.parse(fs.readFileSync(path.join(tasksDir, f), "utf8"));
        list.push({
          id: data.id,
          goal: data.goal,
          status: data.status,
          updatedAt: data.updatedAt,
          doneCount: (data.steps || []).filter((s) => s.status === "done").length,
          totalCount: (data.steps || []).length,
          fileCount: (data.files || []).length,
        });
      } catch {}
    }
    return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  function clearActive() {
    active = null;
    nudges = 0;
  }

  function roundLimit() {
    return active && active.steps.length > 0 ? 40 : 20;
  }

  function checkCompletionGate() {
    if (!active || !active.steps.length) return { blocked: false };
    const remaining = active.steps.filter(
      (s) => s.status === "pending" || s.status === "in_progress",
    );
    if (!remaining.length) return { blocked: false };
    if (nudges >= MAX_NUDGES) {
      active.status = "paused";
      persist(active);
      return { blocked: false, remaining };
    }
    nudges++;
    const list = remaining.map((s) => `${s.id}. ${s.title}`).join("; ");
    return {
      blocked: true,
      remaining,
      nudge: `Do not stop yet — the active task still has incomplete steps: ${list}. Complete them now, mark each done or blocked with a reason using update_step, or ask the user clearly if you need their help.`,
    };
  }

  function renderPromptContext() {
    if (!active) return "";
    const lines = [
      "[ACTIVE TASK]",
      `Original goal: ${active.goal}`,
      `Status: ${active.status}`,
    ];
    if (active.steps.length) {
      lines.push("Checklist:");
      for (const s of active.steps) {
        lines.push(`- [${s.status}] ${s.id}. ${s.title}${s.result ? " — " + s.result : ""}`);
      }
    }
    if (active.notes.length) {
      lines.push("Saved notes:");
      for (const n of active.notes.slice(-12)) {
        const snippet = n.text.length > 350 ? n.text.slice(0, 350) + "…" : n.text;
        lines.push(`- ${n.key}: ${snippet}${n.sourceUrl ? ` (${n.sourceUrl})` : ""}`);
      }
    }
    if (active.files.length) {
      lines.push("Workspace files:");
      for (const f of active.files.slice(-20)) {
        lines.push(`- [${f.kind}] ${f.path} (${f.bytes} B)`);
      }
    }
    lines.push("Keep working through all checklist steps before replying with a final answer.");
    return lines.join("\n");
  }

  function view() {
    if (!active) return null;
    const doneCount = active.steps.filter((s) => s.status === "done").length;
    return {
      id: active.id,
      goal: active.goal,
      status: active.status,
      doneCount,
      totalCount: active.steps.length,
      fileCount: active.files.length,
      noteCount: active.notes.length,
      steps: active.steps.map((s) => ({ ...s })),
      files: active.files.slice(-10).map((f) => ({ ...f })),
    };
  }

  return {
    startTask,
    planTask,
    updateStep,
    saveNote,
    registerFile,
    registerUrl,
    getActive: () => active,
    loadTask,
    listTasks,
    clearActive,
    roundLimit,
    checkCompletionGate,
    renderPromptContext,
    view,
  };
}

module.exports = { createPlanner };
