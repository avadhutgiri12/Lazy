const test = require("node:test");
const assert = require("node:assert/strict");
const { findUpdate, isNewerTag } = require("../app/updates");

test("isNewerTag compares semver and build numbers correctly", () => {
  assert.equal(isNewerTag("v1.0.1", "1.0.0", 0), true);
  assert.equal(isNewerTag("v1.0.0-build.4", "1.0.0", 2), true);
  assert.equal(isNewerTag("v1.0.0-build.2", "1.0.0", 2), false);
  assert.equal(isNewerTag("v0.9.9", "1.0.0", 0), false);
});

test("findUpdate selects matching Windows x64 Setup or Portable asset and rejects untrusted URLs", () => {
  const releases = [
    {
      tag_name: "v1.0.1",
      draft: true,
      assets: [
        {
          name: "Lazy-Setup-1.0.1.exe",
          state: "uploaded",
          browser_download_url: "https://github.com/avadhutgiri12/Lazy/releases/download/v1.0.1/Lazy-Setup-1.0.1.exe",
        },
      ],
    },
    {
      tag_name: "v1.0.0-build.5",
      draft: false,
      assets: [
        {
          name: "Lazy-Setup-1.0.0.exe",
          state: "uploaded",
          browser_download_url: "https://evil.example.com/Lazy-Setup-1.0.0.exe",
        },
      ],
    },
    {
      tag_name: "v1.0.0-build.3",
      draft: false,
      assets: [
        {
          name: "Lazy-Setup-1.0.0.exe",
          state: "uploaded",
          browser_download_url: "https://github.com/avadhutgiri12/Lazy/releases/download/v1.0.0-build.3/Lazy-Setup-1.0.0.exe",
        },
        {
          name: "Lazy-Portable-1.0.0.exe",
          state: "uploaded",
          browser_download_url: "https://github.com/avadhutgiri12/Lazy/releases/download/v1.0.0-build.3/Lazy-Portable-1.0.0.exe",
        },
      ],
    },
  ];

  const setup = findUpdate(releases, "1.0.0", "win32", "x64", false);
  assert.equal(setup.tag, "v1.0.0-build.3");
  assert.equal(setup.file, "Lazy-Setup-1.0.0.exe");
  assert.equal(setup.portable, false);

  const portable = findUpdate(releases, "1.0.0", "win32", "x64", true);
  assert.equal(portable.tag, "v1.0.0-build.3");
  assert.equal(portable.file, "Lazy-Portable-1.0.0.exe");
  assert.equal(portable.portable, true);
});
