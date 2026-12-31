const test = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { TinyASRServer, decodeWavToFloat32, filesPresent } = require("../app/tinyasr");
const { usePackagedWhisper, transcribe, ready } = require("../app/local-services");

const TINYASR_DIR = join(__dirname, "..", "resources", "tinyasr");

function makeWav(samples, sampleRate = 16000) {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

test("decodeWavToFloat32 decodes 16 kHz PCM and resamples 48 kHz PCM", () => {
  const pcm16 = new Float32Array([0, 0.5, -0.5, 0.25]);
  const decoded = decodeWavToFloat32(makeWav(pcm16, 16000));
  assert.equal(decoded.length, 4);
  assert.ok(Math.abs(decoded[1] - 0.5) < 0.001);
  assert.ok(Math.abs(decoded[2] + 0.5) < 0.001);

  const pcm48 = new Float32Array(4800).fill(0.25);
  const resampled = decodeWavToFloat32(makeWav(pcm48, 48000));
  assert.equal(resampled.length, 1600);
  assert.ok(Math.abs(resampled[100] - 0.25) < 0.001);
});

test("TinyASR runtime loads English & Hindi models with TinyLID and handles silence cleanly", async () => {
  assert.equal(filesPresent(TINYASR_DIR), true, "TinyASR model files should exist in resources/tinyasr");
  const server = new TinyASRServer(TINYASR_DIR);
  try {
    const url = await server.start();
    assert.equal(url, "tinyasr://local");
    assert.deepEqual(server.languages.sort(), ["en", "hi"]);

    const silence = makeWav(new Float32Array(16000 * 1.5), 16000);
    const enRes = await server.transcribe(silence, { language: "en" });
    assert.equal(enRes.text, "");
    assert.equal(enRes.lang, "en");

    const hiRes = await server.transcribe(silence, { language: "hi" });
    assert.equal(hiRes.text, "");
    assert.equal(hiRes.lang, "hi");

    const autoRes = await server.transcribe(silence, { language: "auto" });
    assert.equal(autoRes.text, "");
    assert.equal(autoRes.noSpeech, true);

    await assert.rejects(
      () => server.transcribe(silence, { language: "ja" }),
      /no speech model for this language/i,
    );

    // Wire through local-services.js end-to-end
    usePackagedWhisper(server);
    const readyUrl = await ready("whisper");
    assert.equal(readyUrl, "tinyasr://local");
    const dataUrl = "data:audio/wav;base64," + silence.toString("base64");
    const text = await transcribe(dataUrl, fetch, AbortSignal.timeout(15000), "auto");
    assert.equal(text, "");
  } finally {
    usePackagedWhisper(null);
    server.close();
  }
});
