// Lazy Workspace & Multi-Step Timeline renderer.
const $ = (id) => document.getElementById(id);

let state = {
  tasks: [],
  activeTask: null,
  appCount: 0,
  browserMode: "auto",
  provider: "chatgpt",
  status: "Ready",
  busy: false,
};
let activeTab = "workspace"; // "workspace" | "timeline" | "notes" | "files"
let taskFilter = "all";
let selectedTaskId = null;
const topOrb = new ThinkingOrb($("top-orb"), {
  state: "breathing",
  size: 22,
  dark: true,
  color: "#c4ff3e",
});
topOrb.start();
const tlOrb = new ThinkingOrb($("tl-orb"), {
  state: "breathing",
  size: 44,
  dark: true,
  color: "#c4ff3e",
});

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "className") node.className = v;
    else if (k.startsWith("on")) node[k] = v;
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function getSelectedTask() {
  if (selectedTaskId) {
    const found = state.tasks.find((t) => t.id === selectedTaskId);
    if (found) return found;
  }
  return state.activeTask || state.tasks[0] || null;
}

function fileInfo(raw) {
  const full = typeof raw === "string" ? raw : raw?.path || raw?.name || "file";
  const name = full.split(/[\\/]/).pop() || full;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1, dot + 6).toUpperCase() : "FILE";
  return { full, name, ext };
}

function setView(tab) {
  if (tab === "settings") {
    wsBridge.openSettings("main");
    return;
  }
  activeTab = tab;
  const isWs = tab === "workspace";
  $("ws-topbar").hidden = !isWs;
  $("view-workspace").hidden = !isWs;
  $("tl-topbar").hidden = isWs;
  $("view-timeline").hidden = isWs;
  if (!isWs) {
    const names = {
      timeline: "Execution Timeline",
      notes: "Research Notes",
      files: "Generated Files",
    };
    $("tl-heading").textContent = names[tab] || "Execution Timeline";
    for (const btn of document.querySelectorAll(".tl-tab")) {
      btn.classList.toggle("on", btn.dataset.tab === tab);
    }
    renderTimeline();
  }
}

function renderTopbar() {
  const current = state.activeTask || state.tasks[0];
  const steps = current?.steps || [];
  const done = steps.filter((s) => s.status === "done").length;
  const modeLabel = {
    auto: "Auto CDP",
    chrome: "Chrome CDP",
    edge: "Edge CDP",
    embedded: "Lazy Browser",
  }[state.browserMode] || "Auto CDP";
  const provLabel = {
    chatgpt: "ChatGPT",
    openai: "OpenAI",
    google: "Gemini Live",
    openrouter: "OpenRouter",
    here: "On this PC",
    ollama: "Ollama",
    studio: "Studio",
    deepseek: "DeepSeek",
  }[state.provider] || state.provider || "AI";
  $("run-label").textContent = state.busy ? "Active Run" : "Ready";
  $("run-provider").textContent = provLabel;
  $("run-chip").textContent = state.busy ? `● ${state.status || "Working"}` : "● Ready";
  $("run-steps").textContent = `${done} / ${steps.length} steps`;
  $("run-engine").textContent = modeLabel;
  topOrb.setState(state.busy ? pickOrbState(state.status || current?.goal) : "breathing");
  topOrb.start();
}

function renderWorkspace() {
  const doneTasks = state.tasks.filter((t) => t.status === "done").length;
  const allFiles = state.tasks.reduce(
    (sum, t) => sum + (Array.isArray(t.files) ? t.files.length : 0),
    0,
  );
  $("stat-apps").textContent = String(state.appCount || 0);
  $("stat-tasks").textContent = String(doneTasks);
  $("stat-docs").textContent = String(allFiles);

  const filtered = state.tasks.filter((t) => {
    if (taskFilter === "active") return t.status !== "done";
    if (taskFilter === "done") return t.status === "done";
    return true;
  });

  const row = $("tasks-row");
  if (!filtered.length) {
    row.replaceChildren(
      el(
        "div",
        { className: "empty-state" },
        el("b", {}, "No tasks yet"),
        "Click “+ New Task” above or press Alt + Shift + Space to ask Lazy to search, download, or build a document.",
      ),
    );
  } else {
    const selected = getSelectedTask();
    row.replaceChildren(
      ...filtered.slice(0, 6).map((t, idx) => {
        const steps = Array.isArray(t.steps) ? t.steps : [];
        const done = steps.filter((s) => s.status === "done").length;
        const isHero = idx === 0 && (t.status !== "done" || taskFilter !== "done");
        const isSel = selected && selected.id === t.id;
        const statusText =
          t.status === "done"
            ? "✓ Completed"
            : t.status === "blocked"
              ? "! Needs attention"
              : "● Running";
        return el(
          "button",
          {
            className:
              "tcard" + (isHero ? " hero" : "") + (isSel ? " selected" : ""),
            type: "button",
            onclick: () => {
              selectedTaskId = t.id;
              renderWorkspace();
            },
            ondblclick: () => {
              selectedTaskId = t.id;
              setView("timeline");
            },
          },
          el(
            "div",
            {},
            el(
              "div",
              { className: "top" },
              el("span", { className: "src" }, `${done}/${steps.length || 1} STEPS`),
              el("span", { className: "go" }, "↗"),
            ),
            el("h3", {}, t.goal || "Untitled task"),
            el(
              "div",
              { className: "sub" },
              `${(t.notes || []).length} notes · ${(t.files || []).length} files`,
            ),
          ),
          el(
            "div",
            { className: "foot" },
            el("span", { className: "status-pill" }, statusText),
            el(
              "span",
              { className: "meta-r" },
              new Date(t.updatedAt || t.createdAt || Date.now()).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              }),
            ),
          ),
        );
      }),
    );
  }

  // Obsidian Summary panel
  const sel = getSelectedTask();
  $("sum-goal").textContent =
    sel?.goal ||
    "Ask Lazy to run any multi-step task and watch your plan, notes, and generated documents appear here.";

  const filesWrap = $("sum-files");
  const files = Array.isArray(sel?.files) ? sel.files.slice(-4) : [];
  if (!files.length) {
    filesWrap.replaceChildren(
      el("span", { className: "dim-empty" }, "Generated .docx, .pptx, and downloads appear here."),
    );
  } else {
    filesWrap.replaceChildren(
      ...files.map((raw, i) => {
        const f = fileInfo(raw);
        return el(
          "button",
          {
            className: "doc-tile" + (i === 0 ? " lime" : ""),
            type: "button",
            title: f.full,
            onclick: () => wsBridge.openFile(f.full),
          },
          el("span", { className: "doc-ext" }, f.ext),
          el("div", {}, el("b", {}, f.name), el("small", {}, "Click to open")),
        );
      }),
    );
  }

  const notesWrap = $("sum-notes");
  const notes = Array.isArray(sel?.notes) ? sel.notes.slice(0, 6) : [];
  if (!notes.length) {
    notesWrap.replaceChildren(
      el("span", { className: "dim-empty" }, "Saved research notes will populate here during tasks."),
    );
  } else {
    notesWrap.replaceChildren(
      ...notes.map((n) =>
        el(
          "div",
          { className: "note-row" },
          el("span", { className: "note-dot" }),
          el("span", {}, `${n.key ? n.key + ": " : ""}${n.text || ""}`),
        ),
      ),
    );
  }
}

function renderTimeline() {
  const task = getSelectedTask();
  const steps = Array.isArray(task?.steps) ? task.steps : [];
  const done = steps.filter((s) => s.status === "done").length;
  $("tl-count").textContent = `${done}/${steps.length}`;
  $("tl-kicker").textContent = task
    ? task.status === "done"
      ? "COMPLETED"
      : task.status === "blocked"
        ? "BLOCKED"
        : "ACTIVE TASK"
    : "READY";
  $("tl-goal").textContent = task?.goal || "No task selected yet";
  $("tl-stat-steps").textContent = `${done} / ${steps.length}`;
  $("tl-stat-browser").textContent =
    {
      auto: "Auto",
      chrome: "Chrome",
      edge: "Edge",
      embedded: "Built-in",
    }[state.browserMode] || "Auto";
  $("tl-stat-files").textContent = String((task?.files || []).length);
  $("tl-stat-notes").textContent = String((task?.notes || []).length);
  const activeStep = steps.find((s) => s.status === "in_progress");
  tlOrb.setState(
    task?.status === "done"
      ? "breathing"
      : pickOrbState(activeStep?.title || task?.goal || "ready"),
  );
  tlOrb.start();

  const canvas = $("tl-canvas");
  if (activeTab === "notes") {
    const notes = task?.notes || [];
    canvas.replaceChildren(
      notes.length
        ? el(
            "div",
            { className: "tl-axis" },
            ...notes.map((n, i) =>
              el(
                "div",
                { className: "tl-card" },
                el(
                  "div",
                  { className: "tl-card-head" },
                  el("b", {}, n.key || `Note ${i + 1}`),
                  el("span", { className: "tl-badge done" }, "SAVED"),
                ),
                el("p", {}, n.text || ""),
              ),
            ),
          )
        : el("div", { className: "empty-state" }, el("b", {}, "No notes yet"), "Research facts saved by Lazy appear here."),
    );
  } else if (activeTab === "files") {
    const files = task?.files || [];
    canvas.replaceChildren(
      files.length
        ? el(
            "div",
            { className: "tl-axis" },
            ...files.map((raw) => {
              const f = fileInfo(raw);
              return el(
                "button",
                {
                  className: "tl-card",
                  type: "button",
                  onclick: () => wsBridge.openFile(f.full),
                },
                el(
                  "div",
                  { className: "tl-card-head" },
                  el("b", {}, f.name),
                  el("span", { className: "tl-badge done" }, f.ext),
                ),
                el("p", {}, f.full),
              );
            }),
          )
        : el("div", { className: "empty-state" }, el("b", {}, "No files saved yet"), "Generated documents and downloaded assets appear here."),
    );
  } else {
    canvas.replaceChildren(
      steps.length
        ? el(
            "div",
            { className: "tl-axis" },
            ...steps.map((s, idx) =>
              el(
                "div",
                { className: "tl-phase" },
                el(
                  "span",
                  {
                    className:
                      "tl-node" +
                      (s.status === "pending"
                        ? " pending"
                        : s.status === "blocked"
                          ? " blocked"
                          : ""),
                  },
                  String(idx + 1),
                ),
                el(
                  "div",
                  {
                    className:
                      "tl-card" + (s.status === "in_progress" ? " active" : ""),
                  },
                  el(
                    "div",
                    { className: "tl-card-head" },
                    el("b", {}, s.title),
                    el(
                      "span",
                      { className: "tl-badge " + (s.status || "pending") },
                      String(s.status || "pending").replace("_", " "),
                    ),
                  ),
                  el("p", {}, s.result || "Waiting to execute."),
                ),
              ),
            ),
          )
        : el("div", { className: "empty-state" }, el("b", {}, "No execution steps yet"), "Run a multi-step command to inspect Lazy's live timeline."),
    );
  }

  const dock = $("tl-dock");
  if (!steps.length) {
    dock.replaceChildren(
      el("span", { className: "tl-dock-step active" }, "Ready for next task"),
    );
  } else {
    dock.replaceChildren(
      ...steps.slice(0, 6).map((s, idx) =>
        el(
          "span",
          {
            className:
              "tl-dock-step" +
              (s.status === "done"
                ? " done"
                : s.status === "in_progress"
                  ? " active"
                  : ""),
          },
          `0${idx + 1} ${s.title}`,
        ),
      ),
    );
  }
}

function renderAll() {
  renderTopbar();
  renderWorkspace();
  if (activeTab !== "workspace") renderTimeline();
}

// Event wiring
$("btn-jump-timeline").onclick = () => setView("timeline");
$("btn-sum-timeline").onclick = () => setView("timeline");
$("btn-back-ws").onclick = () => setView("workspace");
$("btn-open-settings").onclick = () => wsBridge.openSettings("main");
$("btn-min-ws").onclick = () => wsBridge.minimize();
$("btn-close-ws").onclick = () => wsBridge.close();
$("btn-tl-close").onclick = () => wsBridge.close();

$("btn-new-task").onclick = () => {
  $("quick-cmd").hidden = false;
  $("quick-input").focus();
};
$("quick-cancel").onclick = () => {
  $("quick-cmd").hidden = true;
  $("quick-input").value = "";
};
$("quick-cmd").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("quick-input").value.trim();
  if (!text) return;
  $("quick-input").value = "";
  $("quick-cmd").hidden = true;
  await wsBridge.runCommand(text);
};

for (const card of document.querySelectorAll(".app-card")) {
  card.onclick = () => wsBridge.launchApp(card.dataset.app);
}
for (const btn of document.querySelectorAll("#task-filters .chip")) {
  btn.onclick = () => {
    taskFilter = btn.dataset.filter;
    for (const c of document.querySelectorAll("#task-filters .chip")) {
      c.classList.toggle("on", c === btn);
    }
    renderWorkspace();
  };
}
for (const tab of document.querySelectorAll(".tl-tab")) {
  tab.onclick = () => setView(tab.dataset.tab);
}

wsBridge.onUpdate((next) => {
  if (next.openTab) setView(next.openTab);
  state = { ...state, ...next };
  renderAll();
});

wsBridge
  .getState()
  .then((initial) => {
    if (initial) {
      if (initial.openTab) setView(initial.openTab);
      state = { ...state, ...initial };
    }
    renderAll();
  })
  .catch(() => renderAll());
