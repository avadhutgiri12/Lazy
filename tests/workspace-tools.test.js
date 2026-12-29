const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const JSZip = require("jszip");
const {
  sanitizeFilename,
  isSafeDownloadUrl,
  downloadFile,
  createDocument,
  editDocument,
} = require("../app/workspace-tools");

// Minimal valid 1x1 blue PNG
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("sanitizeFilename strips traversal and reserved Windows chars", () => {
  assert.equal(sanitizeFilename("..\\..\\evil:name?.docx", ".docx"), "evil_name_.docx");
  assert.equal(sanitizeFilename("   ", ".md"), "document.md");
  assert.equal(sanitizeFilename("report", ".pptx"), "report.pptx");
});

test("isSafeDownloadUrl blocks SSRF/local/file URLs and credentials", () => {
  assert.equal(isSafeDownloadUrl("https://example.com/pic.png"), true);
  assert.equal(isSafeDownloadUrl("http://127.0.0.1/secret"), false);
  assert.equal(isSafeDownloadUrl("http://localhost:8080/api"), false);
  assert.equal(isSafeDownloadUrl("http://192.168.1.1/router"), false);
  assert.equal(isSafeDownloadUrl("http://10.0.0.1/internal"), false);
  assert.equal(isSafeDownloadUrl("file:///C:/Windows/win.ini"), false);
  assert.equal(isSafeDownloadUrl("https://user:pass@example.com/a"), false);
});

test("downloadFile saves safe content and flags executable extensions", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-dl-"));
  try {
    const res = await downloadFile({
      url: "https://cdn.example.com/cat.png",
      folder: dir,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        headers: { get: (k) => (k.toLowerCase() === "content-type" ? "image/png" : null) },
        arrayBuffer: async () => PNG_1X1.buffer.slice(PNG_1X1.byteOffset, PNG_1X1.byteOffset + PNG_1X1.byteLength),
      }),
    });
    assert.ok(fs.existsSync(res.path));
    assert.equal(res.executable, false);
    assert.equal(res.kind, "image");
    assert.equal(res.bytes, PNG_1X1.length);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("createDocument and editDocument create valid docx with image and append section with backup", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-docx-"));
  const imgPath = path.join(dir, "sample.png");
  fs.writeFileSync(imgPath, PNG_1X1);
  try {
    const created = await createDocument({
      format: "docx",
      filename: "research-report",
      title: "Solar Energy Research",
      subtitle: "Compiled by Lazy",
      folder: dir,
      sections: [
        {
          heading: "Overview",
          paragraphs: ["Solar energy is renewable."],
          bullets: ["Low operating cost", "Clean power"],
          imagePaths: [imgPath],
        },
      ],
    });
    assert.ok(created.path.endsWith(".docx"));
    assert.ok(created.bytes > 0);
    const zip = await JSZip.loadAsync(fs.readFileSync(created.path));
    const docXml = await zip.file("word/document.xml").async("string");
    assert.match(docXml, /Solar Energy Research/);
    assert.ok(Object.keys(zip.files).some((k) => k.startsWith("word/media/")));

    const edited = await editDocument({
      path: created.path,
      operation: "append_section",
      content: { heading: "Conclusion", paragraphs: ["Adoption is growing rapidly."] },
    });
    assert.ok(edited.backedUp && fs.existsSync(edited.backedUp));
    const zip2 = await JSZip.loadAsync(fs.readFileSync(edited.path));
    const docXml2 = await zip2.file("word/document.xml").async("string");
    assert.match(docXml2, /Conclusion/);
    assert.match(docXml2, /Adoption is growing rapidly/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("createDocument and editDocument create valid pptx with image and append slide", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-pptx-"));
  const imgPath = path.join(dir, "slide-img.png");
  fs.writeFileSync(imgPath, PNG_1X1);
  try {
    const created = await createDocument({
      format: "pptx",
      filename: "solar-deck",
      title: "Solar Deck",
      folder: dir,
      sections: [
        {
          heading: "Key Points",
          bullets: ["Point one", "Point two"],
          imagePaths: [imgPath],
        },
      ],
    });
    assert.ok(created.path.endsWith(".pptx"));
    const zip = await JSZip.loadAsync(fs.readFileSync(created.path));
    assert.ok(Object.keys(zip.files).some((k) => k.startsWith("ppt/slides/slide1.xml")));
    assert.ok(Object.keys(zip.files).some((k) => k.startsWith("ppt/media/")));

    const edited = await editDocument({
      path: created.path,
      operation: "append_slide",
      content: { heading: "Next Steps", bullets: ["Install panels"] },
    });
    assert.ok(edited.backedUp && fs.existsSync(edited.backedUp));
    const zip2 = await JSZip.loadAsync(fs.readFileSync(edited.path));
    const slideFiles = Object.keys(zip2.files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k));
    assert.ok(slideFiles.length >= 2);
    const lastSlide = await zip2.file(slideFiles.sort().at(-1)).async("string");
    assert.match(lastSlide, /Next Steps/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("createDocument writes md and html and falls back cleanly on EBUSY lock", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-lock-"));
  try {
    const md = await createDocument({
      format: "md",
      filename: "notes",
      title: "My Notes",
      folder: dir,
      sections: [{ heading: "Summary", paragraphs: ["Hello world"] }],
    });
    assert.match(fs.readFileSync(md.path, "utf8"), /# My Notes/);

    const html = await createDocument({
      format: "html",
      filename: "page",
      title: "My Page",
      folder: dir,
      sections: [{ heading: "Intro", paragraphs: ["Hi"] }],
    });
    assert.match(fs.readFileSync(html.path, "utf8"), /<h1>My Page<\/h1>/);

    // Simulate EBUSY lock on editDocument
    const origWrite = fs.writeFileSync;
    let first = true;
    const lockedRes = await editDocument({
      path: md.path,
      operation: "append_text",
      content: "\nAppended line",
      writeImpl: (target, data) => {
        if (first && target === md.path) {
          first = false;
          const err = new Error("EBUSY");
          err.code = "EBUSY";
          throw err;
        }
        return origWrite(target, data);
      },
    });
    assert.notEqual(lockedRes.path, md.path);
    assert.ok(fs.existsSync(lockedRes.path));
    assert.match(fs.readFileSync(lockedRes.path, "utf8"), /Appended line/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("REGRESSION: downloadFile blocks SSRF redirect to loopback", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lazy-ssrf-"));
  try {
    await assert.rejects(
      downloadFile({
        url: "https://public.example.com/redir",
        folder: dir,
        fetchImpl: async () => ({
          ok: false,
          status: 302,
          headers: { get: (k) => (k.toLowerCase() === "location" ? "http://127.0.0.1:9222/json" : null) },
          arrayBuffer: async () => new ArrayBuffer(0),
        }),
      }),
      /blocked/i,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
