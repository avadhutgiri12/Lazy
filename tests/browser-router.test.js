const test = require("node:test");
const assert = require("node:assert/strict");
const {
  chooseEngine,
  buildSearchUrl,
  isExecutableDownload,
} = require("../app/browser/index");
const { browserCommand } = require("../app/browser-commands");

test("chooseEngine routes auto/chrome/edge/embedded correctly", () => {
  assert.equal(chooseEngine({ mode: "auto", cdpAlive: true }), "cdp-attach");
  assert.equal(chooseEngine({ mode: "auto", cdpAlive: false }), "embedded");
  assert.equal(chooseEngine({ mode: "auto", requested: "chrome", cdpAlive: false }), "cdp-chrome");
  assert.equal(chooseEngine({ mode: "auto", requested: "edge", cdpAlive: false }), "cdp-edge");
  assert.equal(chooseEngine({ mode: "chrome", cdpAlive: true }), "cdp-attach");
  assert.equal(chooseEngine({ mode: "chrome", cdpAlive: false }), "cdp-chrome");
  assert.equal(chooseEngine({ mode: "edge", cdpAlive: false }), "cdp-edge");
  assert.equal(chooseEngine({ mode: "embedded", cdpAlive: true }), "embedded");
});

test("buildSearchUrl builds encoded HTTPS search URLs", () => {
  assert.equal(
    buildSearchUrl("golden retriever images", "google"),
    "https://www.google.com/search?q=golden%20retriever%20images",
  );
  assert.equal(
    buildSearchUrl("lazy app", "bing"),
    "https://www.bing.com/search?q=lazy%20app",
  );
  assert.equal(
    buildSearchUrl("node test", "duckduckgo"),
    "https://duckduckgo.com/?q=node%20test",
  );
});

test("isExecutableDownload flags all 12 risky Windows executable/script extensions", () => {
  for (const ext of [
    "exe", "msi", "bat", "cmd", "ps1", "vbs",
    "js", "hta", "lnk", "scr", "dll", "reg",
  ]) {
    assert.equal(isExecutableDownload("setup." + ext), true, ext);
    assert.equal(isExecutableDownload("SETUP." + ext.toUpperCase()), true, ext);
  }
  assert.equal(isExecutableDownload("photo.jpg"), false);
  assert.equal(isExecutableDownload("report.pdf"), false);
  assert.equal(isExecutableDownload("deck.pptx"), false);
});

test("browserCommand parses search, open, ref click, ref type, and close", () => {
  assert.deepEqual(browserCommand("search google solar energy"), {
    action: "search",
    query: "solar energy",
    searchEngine: "google",
  });
  assert.deepEqual(browserCommand("search bing in chrome weather"), {
    action: "search",
    query: "weather",
    searchEngine: "bing",
    engine: "chrome",
  });
  assert.deepEqual(browserCommand("browser click e3"), {
    action: "click_ref",
    ref: "e3",
  });
  assert.deepEqual(browserCommand("open browser https://example.com"), {
    action: "open",
    url: "https://example.com/",
  });
  assert.deepEqual(browserCommand("close browser"), { action: "close" });
});

test("REGRESSION: isExecutableDownload strips URL query string and hash", () => {
  assert.equal(isExecutableDownload("https://evil.com/setup.exe?v=1#top"), true);
  assert.equal(isExecutableDownload("https://evil.com/run.ps1?token=abc"), true);
  assert.equal(isExecutableDownload("https://cdn.com/pic.png?w=800"), false);
});

test("REGRESSION: createBrowser exposes cancel()", () => {
  const { createBrowser } = require("../app/browser/index");
  const b = createBrowser();
  assert.equal(typeof b.cancel, "function");
  assert.doesNotThrow(() => b.cancel());
});

test("REGRESSION: browserCommand does not hijack generic search phrases", () => {
  assert.equal(browserCommand("search my emails"), undefined);
  assert.equal(browserCommand("search for the PDF in downloads"), undefined);
  assert.deepEqual(browserCommand("search google for solar energy"), {
    action: "search",
    query: "solar energy",
    searchEngine: "google",
  });
});
