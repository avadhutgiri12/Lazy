const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createPlanner } = require("../app/planner");

test("planner persists goal, checklist, notes, files, and injects prompt context", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-planner-"));
  try {
    const p = createPlanner({ tasksDir: dir });
    const t = p.planTask({
      goal: "Search Google for solar energy, download 2 images, create a docx",
      steps: ["Search Google", "Download images", "Create docx"],
    });
    assert.ok(t.id.startsWith("task_"));
    assert.equal(p.roundLimit(), 40);
    p.updateStep({ id: 1, status: "done", result: "Found 5 results" });
    p.updateStep({ id: 2, status: "in_progress" });
    p.saveNote({ key: "solar_summary", text: "Solar power is clean energy.", sourceUrl: "https://example.com" });
    p.registerFile({ path: "C:\\Users\\test\\Downloads\\Lazy\\sun.jpg", kind: "image", bytes: 42000 });

    const ctx = p.renderPromptContext();
    assert.match(ctx, /Search Google for solar energy/);
    assert.match(ctx, /\[done\] 1\. Search Google/);
    assert.match(ctx, /solar_summary/);
    assert.match(ctx, /sun\.jpg/);

    // Reload in a fresh planner instance
    const p2 = createPlanner({ tasksDir: dir });
    const loaded = p2.loadTask(t.id);
    assert.equal(loaded.notes.length, 1);
    assert.equal(loaded.files.length, 1);
    assert.equal(loaded.steps[0].status, "done");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("completion gate nudges up to 2 times while steps remain incomplete", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-gate-"));
  try {
    const p = createPlanner({ tasksDir: dir });
    assert.equal(p.roundLimit(), 20);
    p.planTask({ goal: "Build report", steps: ["Research", "Write file"] });
    p.updateStep({ id: 1, status: "done" });

    const g1 = p.checkCompletionGate("All set!");
    assert.equal(g1.blocked, true);
    assert.match(g1.nudge, /Write file/);

    const g2 = p.checkCompletionGate("Still talking");
    assert.equal(g2.blocked, true);

    const g3 = p.checkCompletionGate("Third attempt");
    assert.equal(g3.blocked, false); // stops after 2 nudges

    p.planTask({ goal: "Second task", steps: ["Do A"] });
    p.updateStep({ id: 1, status: "done" });
    const gDone = p.checkCompletionGate("Finished A");
    assert.equal(gDone.blocked, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("planner retains at most 50 tasks on disk", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-cap-"));
  try {
    const p = createPlanner({ tasksDir: dir, maxTasks: 50 });
    for (let i = 0; i < 55; i++) {
      p.planTask({ goal: "Goal " + i, steps: ["Step " + i] });
    }
    const listed = p.listTasks();
    assert.equal(listed.length, 50);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
