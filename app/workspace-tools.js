const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const JSZip = require("jszip");
const {
  Document,
  Packer,
  Paragraph,
  HeadingLevel,
  TextRun,
  ImageRun,
  Table,
  TableRow,
  TableCell,
} = require("docx");
const PptxGenJS = require("pptxgenjs");
const { isExecutableDownload } = require("./browser");

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

function xmlEscape(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function htmlEscape(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sanitizeFilename(name, fallbackExt = "") {
  const cleaned = String(name || "")
    .replace(/^.*[/\\]/, "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 120);
  if (!cleaned) return "document" + fallbackExt;
  if (fallbackExt && !cleaned.toLowerCase().endsWith(fallbackExt.toLowerCase())) {
    return cleaned + fallbackExt;
  }
  return cleaned;
}

function isSafeDownloadUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    if (u.username || u.password) return false;
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      h === "localhost" ||
      h === "127.0.0.1" ||
      h === "::1" ||
      h === "0.0.0.0" ||
      h.endsWith(".local") ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(?:1[6-9]|2\d|3[01])\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^f[cd][0-9a-f]{2}:/i.test(h) ||
      /^fe80:/i.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function uniquePath(dir, filename) {
  const ext = path.extname(filename);
  const stem = filename.slice(0, filename.length - ext.length) || "file";
  let candidate = path.join(dir, filename);
  let i = 1;
  while (fs.existsSync(candidate) && i < 1000) {
    candidate = path.join(dir, `${stem}-${i++}${ext}`);
  }
  return candidate;
}

function safeWrite(targetPath, data, writeImpl = fs.writeFileSync) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  try {
    writeImpl(targetPath, data);
    return targetPath;
  } catch (err) {
    if (err && (err.code === "EBUSY" || err.code === "EPERM" || err.code === "EACCES")) {
      const alt = uniquePath(path.dirname(targetPath), sanitizeFilename(path.basename(targetPath)));
      writeImpl(alt, data);
      return alt;
    }
    throw err;
  }
}

function detectImageType(buf, ext) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length >= 6 && buf.slice(0, 3).toString() === "GIF") return "gif";
  if (buf.length >= 12 && buf.slice(8, 12).toString() === "WEBP") return "webp";
  if (ext === ".png") return "png";
  if (ext === ".jpg" || ext === ".jpeg") return "jpg";
  return null;
}

function mimeExt(mime) {
  const m = String(mime || "").split(";")[0].trim().toLowerCase();
  return (
    {
      "image/png": ".png",
      "image/jpeg": ".jpg",
      "image/gif": ".gif",
      "image/webp": ".webp",
      "application/pdf": ".pdf",
      "text/plain": ".txt",
      "text/csv": ".csv",
      "application/json": ".json",
    }[m] || ""
  );
}

async function downloadFile({
  url,
  filename,
  folder = path.join(os.homedir(), "Downloads", "Lazy"),
  maxBytes = MAX_DOWNLOAD_BYTES,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!isSafeDownloadUrl(url)) {
    throw Error("Download URL is blocked (must be public HTTP/HTTPS without credentials).");
  }
  let currentUrl = url;
  let res;
  for (let hop = 0; hop <= 5; hop++) {
    res = await fetchImpl(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw Error(`Download redirect missing Location (${res.status}).`);
      const nextUrl = new URL(loc, currentUrl).toString();
      if (!isSafeDownloadUrl(nextUrl)) {
        throw Error("Download redirect URL is blocked.");
      }
      currentUrl = nextUrl;
      continue;
    }
    break;
  }
  if (!res.ok) throw Error(`Download failed with HTTP ${res.status}.`);
  const mime = String(res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const ab = await res.arrayBuffer();
  if (ab.byteLength > maxBytes) {
    throw Error(`File exceeds ${Math.round(maxBytes / 1024 / 1024)} MB limit.`);
  }
  const buf = Buffer.from(ab);
  let rawName = filename;
  if (!rawName) {
    const urlName = path.basename(new URL(url).pathname);
    rawName = urlName && urlName !== "/" ? decodeURIComponent(urlName) : "download";
  }
  const extFromName = path.extname(rawName);
  const ext = extFromName || mimeExt(mime);
  const safeName = sanitizeFilename(extFromName ? rawName : rawName + ext);
  const executable = isExecutableDownload(safeName);
  const isImage = mime.startsWith("image/") || IMAGE_EXTS.has(path.extname(safeName).toLowerCase());

  fs.mkdirSync(folder, { recursive: true });
  const target = uniquePath(folder, safeName);
  fs.writeFileSync(target, buf);
  return {
    path: target,
    bytes: buf.length,
    mime: mime || "application/octet-stream",
    executable,
    kind: isImage ? "image" : executable ? "executable" : "file",
  };
}

function listDirFiles(dir, limit = 15) {
  if (!dir || !fs.existsSync(dir)) return [];
  try {
    return fs
      .readdirSync(dir)
      .map((name) => {
        const full = path.join(dir, name);
        try {
          const st = fs.statSync(full);
          if (!st.isFile()) return null;
          return { path: full, name, bytes: st.size, mtime: st.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, limit);
  } catch {
    return [];
  }
}

function listWorkspaceFiles(task) {
  return {
    taskFiles: (task?.files || []).slice(-30),
    recentDownloads: listDirFiles(path.join(os.homedir(), "Downloads", "Lazy")),
    recentDocs: listDirFiles(path.join(os.homedir(), "Documents", "Lazy")),
  };
}

async function buildDocx({ title, subtitle, sections = [] }) {
  const children = [];
  if (title) {
    children.push(
      new Paragraph({
        text: String(title),
        heading: HeadingLevel.TITLE,
        spacing: { after: 160 },
      }),
    );
  }
  if (subtitle) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: String(subtitle), italics: true, color: "4A5568" })],
        spacing: { after: 280 },
      }),
    );
  }
  for (const sec of sections) {
    if (sec.heading) {
      children.push(
        new Paragraph({
          text: String(sec.heading),
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 240, after: 120 },
        }),
      );
    }
    for (const p of sec.paragraphs || []) {
      children.push(new Paragraph({ text: String(p), spacing: { after: 120 } }));
    }
    for (const b of sec.bullets || []) {
      children.push(
        new Paragraph({
          text: String(b),
          bullet: { level: 0 },
          spacing: { after: 60 },
        }),
      );
    }
    if (Array.isArray(sec.table) && sec.table.length) {
      children.push(
        new Table({
          rows: sec.table.map(
            (row) =>
              new TableRow({
                children: (Array.isArray(row) ? row : [row]).map(
                  (cell) =>
                    new TableCell({
                      children: [new Paragraph({ text: String(cell ?? "") })],
                    }),
                ),
              }),
          ),
        }),
      );
    }
    for (const imgPath of sec.imagePaths || []) {
      if (!imgPath || !fs.existsSync(imgPath)) continue;
      const buf = fs.readFileSync(imgPath);
      const imgType = detectImageType(buf, path.extname(imgPath).toLowerCase());
      if (!imgType || imgType === "webp") continue;
      children.push(
        new Paragraph({
          children: [
            new ImageRun({
              type: imgType,
              data: buf,
              transformation: { width: 480, height: 270 },
            }),
          ],
          spacing: { before: 120, after: 160 },
        }),
      );
    }
  }
  const doc = new Document({ sections: [{ properties: {}, children }] });
  return Packer.toBuffer(doc);
}

async function buildPptx({ title, subtitle, sections = [] }) {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "Lazy";
  pptx.title = String(title || "Presentation");

  const cover = pptx.addSlide();
  cover.background = { color: "101C3A" };
  cover.addText(String(title || "Presentation"), {
    x: 0.7,
    y: 2.3,
    w: 11.8,
    h: 1.2,
    fontSize: 38,
    bold: true,
    color: "FFFFFF",
  });
  if (subtitle) {
    cover.addText(String(subtitle), {
      x: 0.7,
      y: 3.6,
      w: 11.8,
      h: 0.7,
      fontSize: 20,
      color: "66D7FF",
    });
  }

  for (const sec of sections) {
    const slide = pptx.addSlide();
    slide.addText(String(sec.heading || title || "Slide"), {
      x: 0.6,
      y: 0.4,
      w: 12.0,
      h: 0.7,
      fontSize: 26,
      bold: true,
      color: "0A2350",
    });
    const hasImg = (sec.imagePaths || []).some((p) => p && fs.existsSync(p));
    const textW = hasImg ? 6.8 : 12.0;
    const lines = [
      ...(sec.paragraphs || []).map((t) => ({ text: String(t), options: { breakLine: true } })),
      ...(sec.bullets || []).map((b) => ({
        text: String(b),
        options: { bullet: true, breakLine: true },
      })),
    ];
    if (lines.length) {
      slide.addText(lines, {
        x: 0.6,
        y: 1.3,
        w: textW,
        h: 5.4,
        fontSize: 16,
        color: "1A2A4D",
        valign: "top",
      });
    }
    const firstImg = (sec.imagePaths || []).find((p) => p && fs.existsSync(p));
    if (firstImg) {
      slide.addImage({ path: firstImg, x: 7.7, y: 1.4, w: 4.9, h: 3.6 });
    }
  }
  const out = await pptx.write({ outputType: "nodebuffer" });
  return Buffer.from(out);
}

function buildMarkdown({ title, subtitle, sections = [] }) {
  const lines = [];
  if (title) lines.push(`# ${title}`, "");
  if (subtitle) lines.push(`*${subtitle}*`, "");
  for (const sec of sections) {
    if (sec.heading) lines.push(`## ${sec.heading}`, "");
    for (const p of sec.paragraphs || []) lines.push(String(p), "");
    for (const b of sec.bullets || []) lines.push(`- ${b}`);
    if ((sec.bullets || []).length) lines.push("");
    for (const imgPath of sec.imagePaths || []) {
      lines.push(`![Image](${imgPath})`, "");
    }
  }
  return Buffer.from(lines.join("\n"), "utf8");
}

function buildHtml({ title, subtitle, sections = [] }) {
  const parts = [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${htmlEscape(title)}</title>`,
    `<style>body{font-family:Segoe UI,system-ui,sans-serif;max-width:860px;margin:40px auto;padding:0 20px;line-height:1.55;color:#1a2a4d}h1{color:#0a2350}img{max-width:100%;border-radius:8px;margin:12px 0}</style></head><body>`,
  ];
  if (title) parts.push(`<h1>${htmlEscape(title)}</h1>`);
  if (subtitle) parts.push(`<p><em>${htmlEscape(subtitle)}</em></p>`);
  for (const sec of sections) {
    if (sec.heading) parts.push(`<h2>${htmlEscape(sec.heading)}</h2>`);
    for (const p of sec.paragraphs || []) parts.push(`<p>${htmlEscape(p)}</p>`);
    if ((sec.bullets || []).length) {
      parts.push("<ul>" + sec.bullets.map((b) => `<li>${htmlEscape(b)}</li>`).join("") + "</ul>");
    }
    for (const imgPath of sec.imagePaths || []) {
      parts.push(`<img src="${htmlEscape(imgPath)}" alt="">`);
    }
  }
  parts.push("</body></html>");
  return Buffer.from(parts.join("\n"), "utf8");
}

async function createDocument({
  format = "docx",
  filename = "document",
  title = "Document",
  subtitle = "",
  sections = [],
  folder = path.join(os.homedir(), "Documents", "Lazy"),
  overwrite = false,
  writeImpl = fs.writeFileSync,
} = {}) {
  const fmt = String(format).toLowerCase().replace(/^\./, "");
  if (!["docx", "pptx", "md", "html"].includes(fmt)) {
    throw Error("Unsupported format. Use docx, pptx, md, or html.");
  }
  const safeName = sanitizeFilename(filename, "." + fmt);
  fs.mkdirSync(folder, { recursive: true });
  const target = overwrite ? path.join(folder, safeName) : uniquePath(folder, safeName);

  let buf;
  if (fmt === "docx") buf = await buildDocx({ title, subtitle, sections });
  else if (fmt === "pptx") buf = await buildPptx({ title, subtitle, sections });
  else if (fmt === "md") buf = buildMarkdown({ title, subtitle, sections });
  else buf = buildHtml({ title, subtitle, sections });

  const written = safeWrite(target, buf, writeImpl);
  return { path: written, bytes: buf.length, format: fmt };
}

function makeDocxParagraphXml(text, isHeading = false) {
  const pPr = isHeading ? `<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>` : "";
  return `<w:p>${pPr}<w:r><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`;
}

async function appendDocxSection(zip, content) {
  const docFile = zip.file("word/document.xml");
  if (!docFile) throw Error("Invalid .docx file (missing word/document.xml).");
  let xml = await docFile.async("string");
  const pieces = [];
  if (typeof content === "string") {
    pieces.push(makeDocxParagraphXml(content));
  } else {
    if (content?.heading) pieces.push(makeDocxParagraphXml(content.heading, true));
    for (const p of content?.paragraphs || []) pieces.push(makeDocxParagraphXml(p));
    for (const b of content?.bullets || []) pieces.push(makeDocxParagraphXml("• " + b));
  }
  const insert = pieces.join("");
  if (xml.includes("<w:sectPr")) {
    xml = xml.replace(/<w:sectPr\b/, insert + "<w:sectPr");
  } else {
    xml = xml.replace(/<\/w:body>/, insert + "</w:body>");
  }
  zip.file("word/document.xml", xml);
}

async function appendPptxSlide(zip, content) {
  const slideNums = Object.keys(zip.files)
    .map((k) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(k))
    .filter(Boolean)
    .map((m) => Number(m[1]));
  const nextNum = slideNums.length ? Math.max(...slideNums) + 1 : 1;
  const heading = typeof content === "string" ? content : String(content?.heading || "New Slide");
  const bullets = typeof content === "string" ? [] : [
    ...(content?.paragraphs || []),
    ...(content?.bullets || []).map((b) => "• " + b),
  ];

  const bodyRuns = bullets
    .map(
      (line) =>
        `<a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>${xmlEscape(line)}</a:t></a:r></a:p>`,
    )
    .join("");

  const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="548640" y="365760"/><a:ext cx="10972800" cy="640080"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2800" b="1"/><a:t>${xmlEscape(heading)}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="548640" y="1188720"/><a:ext cx="10972800" cy="4800000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/>${bodyRuns || '<a:p/>'}</p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;

  zip.file(`ppt/slides/slide${nextNum}.xml`, slideXml);
  const ctFile = zip.file("[Content_Types].xml");
  if (ctFile) {
    let ct = await ctFile.async("string");
    const override = `<Override PartName="/ppt/slides/slide${nextNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`;
    if (!ct.includes(`/ppt/slides/slide${nextNum}.xml`)) {
      ct = ct.replace("</Types>", override + "</Types>");
      zip.file("[Content_Types].xml", ct);
    }
  }
  const relsFile = zip.file("ppt/_rels/presentation.xml.rels");
  const presFile = zip.file("ppt/presentation.xml");
  if (relsFile && presFile) {
    let rels = await relsFile.async("string");
    const rIds = [...rels.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]));
    const nextRId = `rId${rIds.length ? Math.max(...rIds) + 1 : 1}`;
    rels = rels.replace(
      "</Relationships>",
      `<Relationship Id="${nextRId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${nextNum}.xml"/></Relationships>`,
    );
    zip.file("ppt/_rels/presentation.xml.rels", rels);

    let pres = await presFile.async("string");
    const sIds = [...pres.matchAll(/<p:sldId id="(\d+)"/g)].map((m) => Number(m[1]));
    const nextSId = sIds.length ? Math.max(...sIds) + 1 : 256;
    pres = pres.replace(
      "</p:sldIdLst>",
      `<p:sldId id="${nextSId}" r:id="${nextRId}"/></p:sldIdLst>`,
    );
    zip.file("ppt/presentation.xml", pres);
  }
}

async function editDocument({
  path: filePath,
  operation,
  content,
  outputPath,
  writeImpl = fs.writeFileSync,
} = {}) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw Error("Document not found.");
  }
  const ext = path.extname(filePath).toLowerCase();
  const target = outputPath || filePath;
  let backedUp = null;
  if (!outputPath) {
    backedUp = filePath + ".bak";
    try {
      fs.copyFileSync(filePath, backedUp);
    } catch {
      backedUp = null;
    }
  }

  if (ext === ".md" || ext === ".html" || ext === ".txt") {
    let text = fs.readFileSync(filePath, "utf8");
    if (operation === "append_text" || operation === "append_section") {
      const add =
        typeof content === "string"
          ? content
          : [content?.heading ? (ext === ".html" ? `<h2>${htmlEscape(content.heading)}</h2>` : `\n## ${content.heading}`) : "", ...(content?.paragraphs || []), ...(content?.bullets || []).map((b) => `- ${b}`)]
              .filter(Boolean)
              .join("\n");
      text = ext === ".html" && text.includes("</body>")
        ? text.replace("</body>", `${add}\n</body>`)
        : text + "\n" + add;
    } else if (operation === "replace_text" && content?.find) {
      text = text.replaceAll(String(content.find), String(content.replace ?? ""));
    } else {
      throw Error("Unsupported edit operation for " + ext);
    }
    const buf = Buffer.from(text, "utf8");
    const written = safeWrite(target, buf, writeImpl);
    return { path: written, bytes: buf.length, backedUp };
  }

  if (ext === ".docx") {
    const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
    if (operation === "append_section" || operation === "append_text") {
      await appendDocxSection(zip, content);
    } else if (operation === "replace_text" && content?.find) {
      const docFile = zip.file("word/document.xml");
      const xml = await docFile.async("string");
      zip.file("word/document.xml", xml.replaceAll(xmlEscape(content.find), xmlEscape(content.replace ?? "")));
    } else {
      throw Error("Unsupported edit operation for .docx");
    }
    const out = await zip.generateAsync({ type: "nodebuffer" });
    const written = safeWrite(target, out, writeImpl);
    return { path: written, bytes: out.length, backedUp };
  }

  if (ext === ".pptx") {
    const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
    if (operation === "append_slide" || operation === "append_section") {
      await appendPptxSlide(zip, content);
    } else {
      throw Error("Unsupported edit operation for .pptx");
    }
    const out = await zip.generateAsync({ type: "nodebuffer" });
    const written = safeWrite(target, out, writeImpl);
    return { path: written, bytes: out.length, backedUp };
  }

  throw Error("Unsupported document extension: " + ext);
}

module.exports = {
  sanitizeFilename,
  isSafeDownloadUrl,
  downloadFile,
  listWorkspaceFiles,
  createDocument,
  editDocument,
};
