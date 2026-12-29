const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { Gemini } = require("../app/gemini");

class FakeSocket extends EventEmitter {
  constructor() {
    super();
    this.readyState = 1;
    this.bufferedAmount = 0;
    this.sent = [];
  }
  send(data) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.emit("close", 1000, "");
  }
}

test("Gemini Live tolerates transient >1MB upload burst and skips background video frames under backpressure", async () => {
  let failedMsg = null;
  let sock;
  const g = new Gemini(
    "AIzaSyTestKey123456",
    {
      provider: "gemini",
      model: "gemini-4-live",
      frame: async () => "data:image/jpeg;base64,/9j/4AAQ",
      status: () => {},
      done: () => {},
      fail: (msg) => { failedMsg = msg; },
      arm: () => {},
      prepare: () => {},
      displayVersion: () => 0,
    },
    function () {
      sock = new FakeSocket();
      process.nextTick(() => {
        sock.emit("open");
        sock.emit("message", Buffer.from(JSON.stringify({ setupComplete: {} })));
      });
      return sock;
    },
  );
  await g.connect();

  // Simulate transient 1.5MB burst (e.g., 2 high-res JPEGs flushing over Wi-Fi)
  sock.bufferedAmount = 1.5 * 1024 * 1024;
  const pcm = Buffer.alloc(16000 / 25); // 640 bytes = 20ms PCM16 at 16kHz
  g.audio(pcm);
  assert.equal(failedMsg, null, "transient >1MB burst must not fail immediately");

  // Video frame under backpressure (>256KB) should be skipped cleanly
  const before = sock.sent.filter((m) => m.realtimeInput?.video).length;
  await g.screen.update();
  const after = sock.sent.filter((m) => m.realtimeInput?.video).length;
  assert.equal(after, before, "background video frame should be skipped while buffer >256KB");

  // Extreme hard cap (>4MB) still fails safely
  sock.bufferedAmount = 5 * 1024 * 1024;
  g.audio(pcm);
  assert.match(failedMsg || "", /upload stalled/i);

  g.close();
});
