const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const readline = require("node:readline");

const helperPath = path.join(
  __dirname,
  "..",
  "resources",
  "controls",
  "lazy-controls.exe",
);

function startHelper() {
  const child = spawn(helperPath, [], {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    cwd: path.join(process.env.SystemRoot || "C:\\Windows", "System32"),
    env: {
      SystemRoot: process.env.SystemRoot || "C:\\Windows",
      WINDIR: process.env.WINDIR || process.env.SystemRoot || "C:\\Windows",
    },
  });
  const lines = [];
  const waiters = [];
  const rl = readline.createInterface({ input: child.stdout });
  rl.on("line", (line) => {
    if (waiters.length) waiters.shift()(line);
    else lines.push(line);
  });
  const nextLine = (timeoutMs = 10000) =>
    new Promise((resolve, reject) => {
      if (lines.length) return resolve(lines.shift());
      const timer = setTimeout(
        () => reject(new Error("Timed out waiting for helper output")),
        timeoutMs,
      );
      waiters.push((line) => {
        clearTimeout(timer);
        resolve(line);
      });
    });
  return { child, nextLine, close: () => child.stdin.end() };
}

test("lazy-controls.exe emits ready and responds to one-shot snapshot without leaking values", async () => {
  const h = startHelper();
  try {
    const ready = await h.nextLine();
    assert.equal(ready, '"ready"');
    h.child.stdin.write(JSON.stringify({ self: process.pid, named: true }) + "\n");
    const replyRaw = await h.nextLine();
    const reply = JSON.parse(replyRaw);
    assert.equal(typeof reply, "object");
    assert.ok(reply.window === "" || /^[a-f0-9]{64}$/.test(reply.window));
    assert.ok(Array.isArray(reply.controls));
    for (const c of reply.controls) {
      assert.equal("value" in c, false);
      assert.equal("password" in c, false);
      assert.match(c.id, /^[a-f0-9]{64}$/);
    }
    h.close();
    const code = await new Promise((resolve) => h.child.once("exit", resolve));
    assert.equal(code, 0);
  } finally {
    if (!h.child.killed) h.child.kill();
  }
});

test("lazy-controls.exe supports persistent follow mode with echoed request id", async () => {
  const h = startHelper();
  try {
    assert.equal(await h.nextLine(), '"ready"');
    h.child.stdin.write(
      JSON.stringify({ follow: true, id: 42, self: process.pid }) + "\n",
    );
    const reply = JSON.parse(await h.nextLine());
    assert.equal(reply.id, 42);
    assert.ok("focus" in reply);
    h.child.stdin.write(
      JSON.stringify({ follow: true, id: 43, self: process.pid, named: false }) +
        "\n",
    );
    const reply2 = JSON.parse(await h.nextLine());
    assert.equal(reply2.id, 43);
    assert.ok("focus" in reply2);
    h.close();
    const code = await new Promise((resolve) => h.child.once("exit", resolve));
    assert.equal(code, 0);
  } finally {
    if (!h.child.killed) h.child.kill();
  }
});

test("windows.js createKeys handles initial ready line and warms cleanly", async () => {
  const { createKeys } = require("../app/controls/windows");
  const keys = createKeys();
  try {
    const ok = await keys.warm(AbortSignal.timeout(8000));
    assert.equal(ok, true);
  } finally {
    keys.dispose();
  }
});
