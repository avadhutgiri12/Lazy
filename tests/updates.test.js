const test = require("node:test");
const assert = require("node:assert/strict");
const { findUpdate, isNewerTag } = require("../app/updates");

test("isNewerTag compares strict clean semver tags and rejects same, older, and -build.X tags", () => {
  assert.equal(isNewerTag("v1.0.3", "1.0.2"), true);
  assert.equal(isNewerTag("v1.1.0", "1.0.2"), true);
  assert.equal(isNewerTag("v2.0.0", "1.0.2"), true);
  assert.equal(isNewerTag("v1.0.2", "1.0.2"), false);
  assert.equal(isNewerTag("v1.0.1", "1.0.2"), false);
  assert.equal(isNewerTag("v1.0.2-build.10", "1.0.2"), false);
  assert.equal(isNewerTag("v1.0.3-build.1", "1.0.2"), false);
});

test("findUpdate ignores same version and -build.X tags, selects newer Setup/Portable, and rejects untrusted URLs", () => {
  const releases = [
    {
      tag_name: "v1.0.2",
      draft: false,
      prerelease: false,
      assets: [
        {
          name: "Lazy-Setup-1.0.2.exe",
          state: "uploaded",
          browser_download_url: "https://github.com/avadhutgiri12/Lazy/releases/download/v1.0.2/Lazy-Setup-1.0.2.exe",
        },
      ],
    },
    {
      tag_name: "v1.0.2-build.12",
      draft: false,
      prerelease: false,
      assets: [
        {
          name: "Lazy-Setup-1.0.2.exe",
          state: "uploaded",
          browser_download_url: "https://github.com/avadhutgiri12/Lazy/releases/download/v1.0.2-build.12/Lazy-Setup-1.0.2.exe",
        },
      ],
    },
  ];

  // No update popup when only same version or -build.X tags exist
  assert.equal(findUpdate(releases, "1.0.2", "win32", "x64", false), null);

  // Add an untrusted newer release (must be rejected) and a real v1.0.3 release
  releases.push(
    {
      tag_name: "v1.0.4",
      draft: false,
      prerelease: false,
      assets: [
        {
          name: "Lazy-Setup-1.0.4.exe",
          state: "uploaded",
          browser_download_url: "https://evil.example.com/Lazy-Setup-1.0.4.exe",
        },
      ],
    },
    {
      tag_name: "v1.0.3",
      draft: false,
      prerelease: false,
      assets: [
        {
          name: "Lazy-Setup-1.0.3.exe",
          state: "uploaded",
          browser_download_url: "https://github.com/avadhutgiri12/Lazy/releases/download/v1.0.3/Lazy-Setup-1.0.3.exe",
        },
        {
          name: "Lazy-Portable-1.0.3.exe",
          state: "uploaded",
          browser_download_url: "https://github.com/avadhutgiri12/Lazy/releases/download/v1.0.3/Lazy-Portable-1.0.3.exe",
        },
      ],
    },
  );

  const setup = findUpdate(releases, "1.0.2", "win32", "x64", false);
  assert.equal(setup.tag, "v1.0.3");
  assert.equal(setup.displayVersion, "1.0.3");
  assert.equal(setup.file, "Lazy-Setup-1.0.3.exe");
  assert.equal(setup.portable, false);

  const portable = findUpdate(releases, "1.0.2", "win32", "x64", true);
  assert.equal(portable.tag, "v1.0.3");
  assert.equal(portable.displayVersion, "1.0.3");
  assert.equal(portable.file, "Lazy-Portable-1.0.3.exe");
  assert.equal(portable.portable, true);
});
