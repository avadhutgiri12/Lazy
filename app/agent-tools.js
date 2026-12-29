const { isExecutableDownload } = require("./browser");
const { isDestructive } = require("./app-index");
const { learningCommand } = require("./workflow-learning");

const EXTRA_TOOL_NAMES = new Set(["browser", "planner", "workspace"]);

const browserToolSchema = {
  name: "browser",
  description:
    "Control real Chrome/Edge via DevTools/CDP or Lazy's upgraded built-in browser with exact DOM element refs (never guess link coordinates!). Use 'search' for Google/Bing/DuckDuckGo, then 'click_ref' with the returned ref (e.g. e1), 'extract_content' for research text, and 'find_images' to collect real image URLs.",
  inputSchema: {
    type: "object",
    properties: {
      action: {
        type: "string",
        enum: [
          "open",
          "search",
          "snapshot",
          "click_ref",
          "type_ref",
          "extract_content",
          "find_images",
          "close",
        ],
      },
      url: { type: "string" },
      query: { type: "string" },
      searchEngine: { type: "string", enum: ["google", "bing", "duckduckgo"] },
      engine: { type: "string", enum: ["auto", "chrome", "edge", "embedded"] },
      snapId: { type: "string" },
      ref: { type: "string" },
      text: { type: "string" },
      submit: { type: "boolean" },
      limit: { type: "number" },
      maxChars: { type: "number" },
      effect: {
        type: "string",
        enum: ["none", "pay", "delete", "run", "send", "move", "agree"],
      },
    },
    required: ["action"],
  },
};

const plannerToolSchema = {
  name: "planner",
  description:
    "Track multi-step user requests so you never lose context or stop early. For compound requests (e.g. search, download, research, create a document), call plan_task first, update_step as each step completes, and save_note to carry researched facts and source URLs across steps.",
  inputSchema: {
    type: "object",
    properties: {
      action: {
        type: "string",
        enum: ["plan_task", "update_step", "save_note", "get_task"],
      },
      goal: { type: "string" },
      steps: { type: "array", items: { type: "string" } },
      id: { type: "number" },
      status: { type: "string", enum: ["pending", "in_progress", "done", "blocked"] },
      result: { type: "string" },
      key: { type: "string" },
      text: { type: "string" },
      sourceUrl: { type: "string" },
    },
    required: ["action"],
  },
};

const workspaceToolSchema = {
  name: "workspace",
  description:
    "Download verified web files/images into Downloads\\Lazy, list task workspace files, create new Word (.docx), PowerPoint (.pptx), Markdown (.md), or HTML (.html) documents with embedded images, or edit/append to existing .docx/.pptx/.md/.html files.",
  inputSchema: {
    type: "object",
    properties: {
      action: {
        type: "string",
        enum: [
          "download_file",
          "list_workspace_files",
          "create_document",
          "edit_document",
        ],
      },
      url: { type: "string" },
      filename: { type: "string" },
      format: { type: "string", enum: ["docx", "pptx", "md", "html"] },
      title: { type: "string" },
      subtitle: { type: "string" },
      sections: { type: "array" },
      overwrite: { type: "boolean" },
      openAfter: { type: "boolean" },
      path: { type: "string" },
      operation: {
        type: "string",
        enum: ["append_section", "append_slide", "append_text", "replace_text"],
      },
      content: {},
      outputPath: { type: "string" },
    },
    required: ["action"],
  },
};

function toolDeclarations({ isLocal2B = false } = {}) {
  if (isLocal2B) return [];
  return [browserToolSchema, plannerToolSchema, workspaceToolSchema];
}

function asOpenAITools(client) {
  return toolDeclarations({ isLocal2B: !!client?.isLocal2B }).map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.inputSchema,
    },
  }));
}

function asResponsesTools(client) {
  return toolDeclarations({ isLocal2B: !!client?.isLocal2B }).map((t) => ({
    type: "function",
    name: t.name,
    description: t.description,
    parameters: t.inputSchema,
  }));
}

function asGeminiDeclarations(client) {
  return toolDeclarations({ isLocal2B: !!client?.isLocal2B }).map((t) => ({
    name: t.name,
    description: t.description,
    parametersJsonSchema: t.inputSchema,
  }));
}

function mustAlwaysReview(kind, meta = {}) {
  if (kind === "download_file") {
    return isExecutableDownload(meta.filename || "") || isExecutableDownload(meta.url || "");
  }
  if (kind === "create_document" || kind === "edit_document") {
    return !!(meta.overwrite && meta.exists);
  }
  if (kind === "open_app") {
    return !!(meta.destructive || (meta.entry && isDestructive(meta.entry)));
  }
  return false;
}

function allowVoiceCommand(text) {
  if (typeof text !== "string" || !text.trim()) return false;
  // Workflow learning/management stays typed-only for safety; everything else
  // (dynamic app launching like "open powerpoint", browser search, multi-step tasks) is allowed.
  if (learningCommand(text)) return false;
  return true;
}

async function maybeApprove(ctx, { kind, title, details, hand = true, picture = null, meta = {} }) {
  const forced = mustAlwaysReview(kind, meta);
  const needs = forced || ctx.reviewMode === "all" || (ctx.reviewMode !== "never" && meta.risky);
  if (!needs) return true;
  if (typeof ctx.approve !== "function") return false;
  return await ctx.approve({
    title,
    details,
    hand,
    picture,
    forced,
    yes: "Allow",
    no: "Cancel",
  });
}

async function dispatchTool(name, args = {}, ctx = {}) {
  const { browser, planner, workspace } = ctx;

  if (name === "planner") {
    if (!planner) throw Error("Task planner is unavailable.");
    const { action } = args;
    if (action === "plan_task") {
      const task = planner.planTask({ goal: args.goal, steps: args.steps });
      ctx.onTaskChange?.(planner.view?.());
      return { ok: true, id: task.id, steps: task.steps };
    }
    if (action === "update_step") {
      const step = planner.updateStep({
        id: args.id,
        status: args.status,
        result: args.result,
      });
      ctx.onTaskChange?.(planner.view?.());
      return { ok: true, step };
    }
    if (action === "save_note") {
      const note = planner.saveNote({
        key: args.key,
        text: args.text,
        sourceUrl: args.sourceUrl,
      });
      ctx.onTaskChange?.(planner.view?.());
      return { ok: true, note };
    }
    if (action === "get_task") {
      return { ok: true, task: planner.getActive() };
    }
    throw Error("Unknown planner action: " + action);
  }

  if (name === "browser") {
    if (!browser) throw Error("Browser controller is unavailable.");
    const { action } = args;
    if (action === "open") {
      const res = await browser.open(args.url, { engine: args.engine });
      planner?.registerUrl?.(args.url);
      return res;
    }
    if (action === "search") {
      const res = await browser.search(args.query, {
        engine: args.engine,
        searchEngine: args.searchEngine || "google",
      });
      planner?.registerUrl?.(res.url);
      return res;
    }
    if (action === "snapshot") {
      return browser.snapshot({ maxRefs: args.limit || 120 });
    }
    if (action === "click_ref") {
      const risky = args.effect && args.effect !== "none";
      if (risky) {
        let loc = null;
        let crop = null;
        try {
          loc = await browser.locateRef(args.snapId, args.ref);
          if (loc?.ok) crop = await browser.screenshotCrop(loc.rect);
        } catch {}
        const ok = await maybeApprove(ctx, {
          kind: "browser_click",
          title: `Click “${loc?.text || args.ref}”?`,
          details: loc?.href || `Risk: ${args.effect}`,
          hand: ["pay", "delete", "run"].includes(args.effect),
          picture: crop,
          meta: { risky: true },
        });
        if (!ok) return { cancelled: true, reason: "User cancelled click." };
      }
      const res = await browser.clickRef(args.snapId, args.ref);
      if (res?.href) planner?.registerUrl?.(res.href);
      return res;
    }
    if (action === "type_ref") {
      const risky = args.submit && args.effect && args.effect !== "none";
      if (risky) {
        const ok = await maybeApprove(ctx, {
          kind: "browser_type",
          title: "Submit text in browser?",
          details: String(args.text || ""),
          hand: ["pay", "delete", "run"].includes(args.effect),
          meta: { risky: true },
        });
        if (!ok) return { cancelled: true, reason: "User cancelled typing." };
      }
      return browser.typeRef(args.snapId, args.ref, args.text, !!args.submit);
    }
    if (action === "extract_content") {
      return browser.extractContent(args.maxChars || 8000);
    }
    if (action === "find_images") {
      return browser.findImages(args.limit || 10);
    }
    if (action === "close") {
      await browser.close();
      return { ok: true };
    }
    throw Error("Unknown browser action: " + action);
  }

  if (name === "workspace") {
    if (!workspace) throw Error("Workspace tools are unavailable.");
    const { action } = args;
    if (action === "download_file") {
      const exe = isExecutableDownload(args.filename || args.url || "");
      const ok = await maybeApprove(ctx, {
        kind: "download_file",
        title: exe ? "Download executable file?" : "Download file?",
        details: `${args.filename || "(auto name)"}\n${args.url}`,
        hand: exe,
        meta: { filename: args.filename, url: args.url, risky: exe },
      });
      if (!ok) return { cancelled: true, reason: "User cancelled download." };
      const res = await workspace.downloadFile({
        url: args.url,
        filename: args.filename,
      });
      planner?.registerFile?.({
        path: res.path,
        kind: res.kind,
        bytes: res.bytes,
        sourceUrl: args.url,
      });
      ctx.onTaskChange?.(planner?.view?.());
      return res;
    }
    if (action === "list_workspace_files") {
      return workspace.listWorkspaceFiles(planner?.getActive?.());
    }
    if (action === "create_document") {
      const fs = require("node:fs");
      const os = require("node:os");
      const path = require("node:path");
      const { sanitizeFilename } = require("./workspace-tools");
      const fmt = String(args.format || "docx").toLowerCase().replace(/^\./, "");
      const targetCheck = path.join(
        os.homedir(),
        "Documents",
        "Lazy",
        sanitizeFilename(args.filename || "document", "." + fmt),
      );
      const exists = fs.existsSync(targetCheck);
      if (args.overwrite && exists) {
        const ok = await maybeApprove(ctx, {
          kind: "create_document",
          title: "Overwrite existing document?",
          details: targetCheck,
          hand: true,
          meta: { overwrite: true, exists: true },
        });
        if (!ok) return { cancelled: true, reason: "User cancelled overwrite." };
      }
      const res = await workspace.createDocument({
        format: args.format,
        filename: args.filename,
        title: args.title,
        subtitle: args.subtitle,
        sections: args.sections || [],
        overwrite: !!args.overwrite,
      });
      planner?.registerFile?.({
        path: res.path,
        kind: "doc",
        bytes: res.bytes,
      });
      ctx.onTaskChange?.(planner?.view?.());
      if (args.openAfter && ctx.openPath) {
        await ctx.openPath(res.path).catch(() => {});
      }
      return res;
    }
    if (action === "edit_document") {
      const ok = await maybeApprove(ctx, {
        kind: "edit_document",
        title: "Edit existing document?",
        details: `${args.operation || "edit"}: ${args.path}`,
        hand: true,
        meta: { overwrite: true, exists: true },
      });
      if (!ok) return { cancelled: true, reason: "User cancelled edit." };
      const res = await workspace.editDocument({
        path: args.path,
        operation: args.operation,
        content: args.content,
        outputPath: args.outputPath,
      });
      planner?.registerFile?.({
        path: res.path,
        kind: "doc",
        bytes: res.bytes,
      });
      ctx.onTaskChange?.(planner?.view?.());
      if (args.openAfter && ctx.openPath) {
        await ctx.openPath(res.path).catch(() => {});
      }
      return res;
    }
    throw Error("Unknown workspace action: " + action);
  }

  throw Error("Unknown tool: " + name);
}

module.exports = {
  EXTRA_TOOL_NAMES,
  toolDeclarations,
  asOpenAITools,
  asResponsesTools,
  asGeminiDeclarations,
  mustAlwaysReview,
  allowVoiceCommand,
  dispatchTool,
};
