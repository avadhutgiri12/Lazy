const test = require("node:test");
const assert = require("node:assert/strict");
const {
  toolDeclarations,
  mustAlwaysReview,
  dispatchTool,
  allowVoiceCommand,
} = require("../app/agent-tools");

test("toolDeclarations adds browser, planner, and workspace tools for cloud/Codex only", () => {
  const cloud = toolDeclarations({ isLocal2B: false });
  const names = cloud.map((t) => t.name);
  assert.ok(names.includes("browser"));
  assert.ok(names.includes("planner"));
  assert.ok(names.includes("workspace"));

  const local2B = toolDeclarations({ isLocal2B: true });
  assert.equal(local2B.length, 0);
});

test("mustAlwaysReview blocks reviewMode: never for exe downloads, overwrites, and destructive apps", () => {
  assert.equal(mustAlwaysReview("download_file", { filename: "setup.exe" }), true);
  assert.equal(mustAlwaysReview("download_file", { filename: "script.ps1" }), true);
  assert.equal(mustAlwaysReview("download_file", { filename: "photo.jpg" }), false);
  assert.equal(mustAlwaysReview("create_document", { overwrite: true, exists: true }), true);
  assert.equal(mustAlwaysReview("create_document", { overwrite: false, exists: false }), false);
  assert.equal(mustAlwaysReview("open_app", { destructive: true }), true);
  assert.equal(mustAlwaysReview("open_app", { destructive: false }), false);
});

test("allowVoiceCommand routes open powerpoint, search, and multi-step requests while keeping workflow management typed-only", () => {
  assert.equal(allowVoiceCommand("open powerpoint"), true);
  assert.equal(allowVoiceCommand("search google for solar panels"), true);
  assert.equal(allowVoiceCommand("search on google and create a document with images"), true);
  assert.equal(allowVoiceCommand("learn workflow morning"), false);
  assert.equal(allowVoiceCommand("review workflow"), false);
  assert.equal(allowVoiceCommand("cancel workflow"), false);
});

test("dispatchTool routes planner, browser, and workspace calls cleanly with guard enforcement", async () => {
  const called = [];
  let approvalAsked = false;
  const ctx = {
    reviewMode: "never",
    approve: async (proposal) => {
      approvalAsked = true;
      return proposal.title.includes("executable") ? false : true;
    },
    planner: {
      planTask: (a) => { called.push(["plan", a]); return { id: "task_1", steps: a.steps }; },
      updateStep: (a) => { called.push(["step", a]); return { ok: true }; },
      saveNote: (a) => { called.push(["note", a]); return { ok: true }; },
      registerFile: () => {},
      registerUrl: () => {},
      getActive: () => null,
    },
    browser: {
      search: async (q, o) => { called.push(["search", q, o]); return { results: [] }; },
    },
    workspace: {
      downloadFile: async (a) => { called.push(["dl", a]); return { path: "x", bytes: 1, kind: "file" }; },
      listWorkspaceFiles: () => ({ taskFiles: [], recentDownloads: [], recentDocs: [] }),
      createDocument: async (a) => { called.push(["create", a]); return { path: "y.docx", bytes: 10 }; },
      editDocument: async (a) => { called.push(["edit", a]); return { path: "y.docx", bytes: 12 }; },
    },
  };

  await dispatchTool("planner", { action: "plan_task", goal: "g", steps: ["s1"] }, ctx);
  assert.equal(called[0][0], "plan");

  await dispatchTool("browser", { action: "search", query: "cats" }, ctx);
  assert.equal(called[1][0], "search");

  const blocked = await dispatchTool(
    "workspace",
    { action: "download_file", url: "https://example.com/bad.exe", filename: "bad.exe" },
    ctx,
  );
  assert.equal(approvalAsked, true);
  assert.equal(blocked.cancelled, true);
});

test("REGRESSION: mustAlwaysReview catches executable URL with query string and dotted filename overwrite", () => {
  assert.equal(
    mustAlwaysReview("download_file", { url: "https://evil.com/setup.exe?v=1" }),
    true,
  );
  const { sanitizeFilename } = require("../app/workspace-tools");
  assert.equal(sanitizeFilename("report.v1.0", ".docx"), "report.v1.0.docx");
  assert.equal(
    mustAlwaysReview("create_document", { overwrite: true, exists: true }),
    true,
  );
});

test("REGRESSION: edit_document requests physical-only approval (hand: true)", async () => {
  let seenProposal = null;
  const ctx = {
    reviewMode: "never",
    approve: async (p) => { seenProposal = p; return false; },
    workspace: { editDocument: async () => { throw Error("should not run"); } },
  };
  const res = await dispatchTool(
    "workspace",
    { action: "edit_document", path: "C:\\tmp\\report.docx", operation: "append_text", content: "hi" },
    ctx,
  );
  assert.equal(res.cancelled, true);
  assert.equal(seenProposal.hand, true);
});
