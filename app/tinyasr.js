const { existsSync } = require("node:fs");
const { join } = require("node:path");
const { Worker } = require("node:worker_threads");

const REQUIRED_FILES = [
  "en-ru-uk.tzf.gz",
  "hi-mr-ur.tzf.gz",
  "tinylid.bin.gz",
  "silero_vad.onnx.gz",
  "LICENSE",
];
const WASM_FILES = ["tinyasr-relaxed.wasm", "tinyasr.wasm"];
const SUPPORTED_LANGUAGES = new Set(["auto", "en", "hi"]);
const WORKER_PATH = join(__dirname, "tinyasr-worker.js");

function filesPresent(dir) {
  const hasCore = REQUIRED_FILES.every((name) => existsSync(join(dir, name)));
  const hasWasm = WASM_FILES.some((name) => existsSync(join(dir, name)));
  return hasCore && hasWasm;
}

// Decode a mono 16-bit PCM WAV buffer into Float32Array samples in [-1, 1],
// resampling linearly if sample rate is not 16 kHz.
function decodeWavToFloat32(wavBuffer) {
  if (!Buffer.isBuffer(wavBuffer) || wavBuffer.length < 44) {
    throw new Error("Invalid WAV audio.");
  }
  if (
    wavBuffer.toString("latin1", 0, 4) !== "RIFF" ||
    wavBuffer.toString("latin1", 8, 12) !== "WAVE"
  ) {
    throw new Error("Unsupported audio format.");
  }
  let offset = 12;
  let channels = 1;
  let sampleRate = 16000;
  let bitsPerSample = 16;
  let audioFormat = 1;
  let dataStart = -1;
  let dataSize = 0;

  while (offset + 8 <= wavBuffer.length) {
    const id = wavBuffer.toString("latin1", offset, offset + 4);
    const size = wavBuffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt " && body + 16 <= wavBuffer.length) {
      audioFormat = wavBuffer.readUInt16LE(body);
      channels = wavBuffer.readUInt16LE(body + 2);
      sampleRate = wavBuffer.readUInt32LE(body + 4);
      bitsPerSample = wavBuffer.readUInt16LE(body + 14);
    } else if (id === "data") {
      dataStart = body;
      dataSize = Math.min(size, wavBuffer.length - body);
      break;
    }
    offset = body + size + (size % 2);
  }

  if (dataStart < 0 || dataSize <= 0) return new Float32Array(0);
  if (audioFormat !== 1 || bitsPerSample !== 16 || channels < 1 || sampleRate <= 0) {
    throw new Error("Expected 16-bit PCM WAV audio.");
  }

  const frameCount = Math.floor(dataSize / (2 * channels));
  const mono = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    const base = dataStart + i * channels * 2;
    for (let ch = 0; ch < channels; ch++) {
      sum += wavBuffer.readInt16LE(base + ch * 2) / 32768;
    }
    mono[i] = sum / channels;
  }

  if (sampleRate === 16000) return mono;
  const targetLen = Math.max(1, Math.round((frameCount * 16000) / sampleRate));
  const out = new Float32Array(targetLen);
  const ratio = (frameCount - 1) / Math.max(1, targetLen - 1);
  for (let i = 0; i < targetLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = mono[idx] ?? 0;
    const b = mono[Math.min(idx + 1, frameCount - 1)] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

class TinyASRServer {
  constructor(dir, { workerPath = WORKER_PATH, timeout = 60000 } = {}) {
    this.kind = "tinyasr";
    this.dir = dir;
    this.workerPath = workerPath;
    this.timeout = timeout;
    this.worker = null;
    this.starting = null;
    this.closed = false;
    this.incomplete = false;
    this.smallModel = false;
    this.crowded = false;
    this.inferenceMs = 0;
    this.spoken = "en";
    this.seq = 0;
    this.pending = new Map();
    this.url = null;
  }

  available() {
    return filesPresent(this.dir);
  }

  supports(language) {
    if (!language || language === "auto") return true;
    const base = String(language).split("-")[0].toLowerCase();
    return SUPPORTED_LANGUAGES.has(base);
  }

  start() {
    if (this.closed) return Promise.reject(Error("Lazy is closing."));
    if (this.worker && this.url) return Promise.resolve(this.url);
    this.starting ??= this.boot().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  boot() {
    return new Promise((resolve, reject) => {
      if (!this.available()) {
        this.incomplete = true;
        reject(Error("TinyASR model files are missing."));
        return;
      }
      const worker = new Worker(this.workerPath, {
        workerData: { dir: this.dir },
      });
      this.worker = worker;
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.killWorker(worker, Error("TinyASR startup timed out."));
        reject(Error("TinyASR startup timed out."));
      }, this.timeout);
      timer.unref?.();

      const onExit = (code) => {
        clearTimeout(timer);
        const err = Error(`TinyASR worker exited with ${code}.`);
        if (!settled) {
          settled = true;
          reject(err);
        }
        if (this.worker === worker) {
          this.worker = null;
          this.url = null;
        }
        for (const [id, entry] of this.pending) {
          this.pending.delete(id);
          clearTimeout(entry.timer);
          entry.reject(err);
        }
      };

      worker.on("message", (msg) => {
        if (msg?.type === "ready" && !settled) {
          settled = true;
          clearTimeout(timer);
          this.url = "tinyasr://local";
          this.bootMs = msg.bootMs || 0;
          this.languages = msg.languages || ["en", "hi"];
          resolve(this.url);
          return;
        }
        if (msg?.type === "fatal" && !settled) {
          settled = true;
          clearTimeout(timer);
          const err = Error(msg.error || "TinyASR failed to start.");
          this.killWorker(worker, err);
          reject(err);
          return;
        }
        if (msg?.id && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.ok) entry.resolve(msg.result);
          else entry.reject(Error(msg.error || "TinyASR transcription failed."));
        }
      });

      worker.on("error", (err) => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(err);
        }
        this.killWorker(worker, err);
      });

      worker.on("exit", onExit);
    });
  }

  killWorker(worker, err) {
    if (this.worker === worker) {
      this.worker = null;
      this.url = null;
    }
    for (const [id, entry] of this.pending) {
      this.pending.delete(id);
      clearTimeout(entry.timer);
      entry.reject(err || Error("TinyASR stopped."));
    }
    worker?.terminate?.().catch(() => {});
  }

  async transcribe(wav, { language = "auto", signal, limit = 30000, beam = 0 } = {}) {
    await this.start();
    if (!this.worker) throw Error("TinyASR is not running.");
    const raw = typeof wav === "string" ? Buffer.from(wav.split(",")[1] || "", "base64") : wav;
    const pcm = decodeWavToFloat32(raw);
    if (pcm.length < 1600) return { text: "", lang: this.spoken || "en", noSpeech: true, ms: 0 };

    const base =
      !language || language === "auto" ? "auto" : String(language).split("-")[0].toLowerCase();
    if (base !== "auto" && !SUPPORTED_LANGUAGES.has(base)) {
      throw Error(
        "TinyASR has no speech model for this language. Choose English, Hindi, or Auto.",
      );
    }

    const id = ++this.seq;
    const worker = this.worker;
    return new Promise((resolve, reject) => {
      const cleanupAbort = () => {
        if (signal && onAbort) signal.removeEventListener("abort", onAbort);
      };
      const timer = setTimeout(() => {
        this.pending.delete(id);
        cleanupAbort();
        const err = Error("Voice took too long. Try a shorter command.");
        err.name = "TimeoutError";
        reject(err);
      }, limit);
      timer.unref?.();

      const onAbort = () => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        clearTimeout(timer);
        reject(signal.reason || Error("Aborted."));
      };
      if (signal) {
        if (signal.aborted) {
          clearTimeout(timer);
          reject(signal.reason || Error("Aborted."));
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }

      this.pending.set(id, {
        timer,
        resolve: (res) => {
          cleanupAbort();
          if (typeof res?.ms === "number") this.inferenceMs = res.ms;
          resolve(res);
        },
        reject: (err) => {
          cleanupAbort();
          reject(err);
        },
      });

      const transfer = pcm.buffer;
      worker.postMessage(
        {
          id,
          type: "transcribe",
          pcm,
          language: base,
          lastSpoken: this.spoken || "en",
          beam,
        },
        [transfer],
      );
    });
  }

  restart(url) {
    if (url && url !== this.url) return;
    const w = this.worker;
    this.worker = null;
    this.url = null;
    w?.terminate?.().catch(() => {});
  }

  close() {
    this.closed = true;
    const w = this.worker;
    this.worker = null;
    this.url = null;
    if (!w) return;
    try {
      w.postMessage({ id: ++this.seq, type: "close" });
    } catch {
      // Ignore send errors on shutdown.
    }
    w.terminate?.().catch(() => {});
  }
}

module.exports = {
  TinyASRServer,
  decodeWavToFloat32,
  REQUIRED_FILES,
  WASM_FILES,
  SUPPORTED_LANGUAGES,
  filesPresent,
};
