const test = require("node:test");
const assert = require("node:assert/strict");
const { setOption } = require("../app/options");

test("setOption validates browserMode, cdpPort, and embeddedPersist", () => {
  let cfg = {};
  cfg = setOption(cfg, "browserMode", "chrome");
  assert.equal(cfg.browserMode, "chrome");
  cfg = setOption(cfg, "browserMode", "edge");
  assert.equal(cfg.browserMode, "edge");
  cfg = setOption(cfg, "browserMode", "embedded");
  assert.equal(cfg.browserMode, "embedded");
  cfg = setOption(cfg, "browserMode", "auto");
  assert.equal(cfg.browserMode, "auto");
  assert.throws(() => setOption(cfg, "browserMode", "safari"));

  cfg = setOption(cfg, "cdpPort", 9222);
  assert.equal(cfg.cdpPort, 9222);
  assert.throws(() => setOption(cfg, "cdpPort", 80));
  assert.throws(() => setOption(cfg, "cdpPort", 70000));

  cfg = setOption(cfg, "embeddedPersist", true);
  assert.equal(cfg.embeddedPersist, true);
  assert.throws(() => setOption(cfg, "embeddedPersist", "yes"));
});
