const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { performance } = require("node:perf_hooks");
const { parentPort, workerData } = require("node:worker_threads");
const { gunzipSync } = require("node:zlib");

const MODEL_FILES = {
  en: "en-ru-uk.tzf.gz",
  hi: "hi-mr-ur.tzf.gz",
};
const SUPPORTED_CANDIDATES = "en,hi";
const CHUNK_SAMPLES = 80000; // 5 s at 16 kHz
const DEFAULT_CONTEXT = {
  en: "Chrome, Edge, PowerPoint, Excel, Word, YouTube, Gmail, Spotify, GitHub, Lazy, browser, tab, window, desktop, folder, document, presentation, settings, workflow",
  hi: "Chrome, Edge, PowerPoint, YouTube, Gmail, Lazy, ब्राउज़र, डेस्कटॉप, सेटिंग्स, कैलेंडर, डॉक्यूमेंट, टैब, विंडो",
};

const decoder = new TextDecoder();
const encoder = new TextEncoder();

let ex = null;
let models = {};
let lid = 0;

function mem() {
  return new Uint8Array(ex.memory.buffer);
}

function put(bytes) {
  const ptr = ex.tinyasr_alloc(bytes.length);
  if (!ptr) throw new Error("TinyASR allocation failed.");
  mem().set(bytes, ptr);
  return [ptr, bytes.length];
}

function cstr(text) {
  return put(encoder.encode(String(text || "") + "\0"));
}

function free([ptr, len]) {
  if (ptr) ex.tinyasr_dealloc(ptr, len);
}

function readCStr(ptr) {
  if (!ptr) return "";
  const m = mem();
  let end = ptr;
  while (m[end]) end++;
  return decoder.decode(m.subarray(ptr, end));
}

function withPcm(samples, fn) {
  const byteLen = samples.length * 4;
  const ptr = ex.tinyasr_alloc(byteLen);
  if (!ptr) throw new Error("TinyASR PCM allocation failed.");
  try {
    new Float32Array(ex.memory.buffer, ptr, samples.length).set(samples);
    return fn(ptr);
  } finally {
    ex.tinyasr_dealloc(ptr, byteLen);
  }
}

function joinWords(words) {
  let out = "";
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w || typeof w.text !== "string") continue;
    if (w.text === "\n" || w.text === "\n\n") {
      out += " ";
    } else {
      out += (i && !w.join && out && !out.endsWith(" ") ? " " : "") + w.text;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

function loadWasm(dir) {
  const relaxedPath = join(dir, "tinyasr-relaxed.wasm");
  const plainPath = join(dir, "tinyasr.wasm");
  let bytes = null;
  try {
    const candidate = readFileSync(relaxedPath);
    if (WebAssembly.validate(candidate)) bytes = candidate;
  } catch {
    // Fall back to standard SIMD128 build.
  }
  if (!bytes) bytes = readFileSync(plainPath);
  const mod = new WebAssembly.Module(bytes);
  const instance = new WebAssembly.Instance(mod, {
    env: { now: () => performance.now() / 1000 },
  });
  return instance.exports;
}

function loadModel(dir, filename, vadBytes) {
  const compressed = readFileSync(join(dir, filename));
  const raw = filename.endsWith(".gz") ? gunzipSync(compressed) : compressed;
  const asrBuf = put(raw);
  const vadBuf = put(vadBytes);
  const errPtr = ex.tinyasr_alloc(512);
  mem()[errPtr] = 0;
  try {
    const handle = ex.tinyasr_load(asrBuf[0], asrBuf[1], vadBuf[0], vadBuf[1], errPtr, 512);
    const err = readCStr(errPtr);
    if (!handle) throw new Error(err || `Could not load TinyASR model ${filename}.`);
    return handle;
  } finally {
    free(asrBuf);
    free(vadBuf);
    ex.tinyasr_dealloc(errPtr, 512);
  }
}

function loadLid(dir, vadBytes) {
  const compressed = readFileSync(join(dir, "tinylid.bin.gz"));
  const raw = gunzipSync(compressed);
  const ptr = ex.tinylid_alloc(raw.length);
  if (!ptr) throw new Error("TinyLID allocation failed.");
  let handle = 0;
  try {
    mem().set(raw, ptr);
    handle = ex.tinylid_load(ptr, raw.length);
  } finally {
    ex.tinylid_dealloc(ptr, raw.length);
  }
  if (!handle) throw new Error("Could not load TinyLID model.");
  const vadPtr = ex.tinylid_alloc(vadBytes.length);
  if (vadPtr) {
    try {
      mem().set(vadBytes, vadPtr);
      ex.tinylid_set_vad(handle, vadPtr, vadBytes.length);
    } finally {
      ex.tinylid_dealloc(vadPtr, vadBytes.length);
    }
  }
  return handle;
}

function detectLanguage(pcm, fallbackLang) {
  if (!lid) return { lang: fallbackLang, prob: 1, noSpeech: false };
  const cands = cstr(SUPPORTED_CANDIDATES);
  const langOut = ex.tinyasr_alloc(32);
  const probOut = ex.tinyasr_alloc(4);
  mem()[langOut] = 0;
  new Float32Array(ex.memory.buffer, probOut, 1)[0] = 0;
  try {
    const rc = withPcm(pcm, (p) =>
      ex.tinylid_detect(lid, p, pcm.length, cands[0], langOut, 32, probOut),
    );
    if (rc === 1) {
      const code = readCStr(langOut).toLowerCase();
      const prob = new Float32Array(ex.memory.buffer, probOut, 1)[0] || 0;
      if (Object.hasOwn(models, code)) return { lang: code, prob, noSpeech: false };
    }
    if (rc === 0) {
      // Very short utterances (< 1.2 s) may be dropped by tinylid's 250 ms VAD gate.
      // Let TinyASR's own Silero VAD decide instead of dropping short commands like "Stop".
      if (pcm.length < 16000 * 1.2) {
        return { lang: fallbackLang, prob: 0.5, noSpeech: false };
      }
      return { lang: fallbackLang, prob: 0, noSpeech: true };
    }
    return { lang: fallbackLang, prob: 0.5, noSpeech: false };
  } finally {
    free(cands);
    ex.tinyasr_dealloc(langOut, 32);
    ex.tinyasr_dealloc(probOut, 4);
  }
}

function runFileAsr(modelHandle, lang, pcm, context, beam = 0) {
  const langBuf = cstr(lang);
  const errPtr = ex.tinyasr_alloc(512);
  mem()[errPtr] = 0;
  let f = 0;
  try {
    f = ex.tinyasr_file_new(modelHandle, langBuf[0], beam, errPtr, 512);
    const err = readCStr(errPtr);
    if (!f) throw new Error(err || `tinyasr_file_new failed for ${lang}.`);
  } finally {
    free(langBuf);
    ex.tinyasr_dealloc(errPtr, 512);
  }

  const words = [];
  try {
    if (context) {
      const ctxBuf = cstr(context);
      try {
        ex.tinyasr_file_set_context(f, ctxBuf[0], 0, 0, 1.5);
      } finally {
        free(ctxBuf);
      }
    }
    const drain = () => {
      for (let r; (r = ex.tinyasr_file_next(f)); ) {
        const piece = JSON.parse(readCStr(r));
        if (Array.isArray(piece)) words.push(...piece);
      }
    };
    for (let off = 0; off < pcm.length; off += CHUNK_SAMPLES) {
      const slice = pcm.subarray(off, Math.min(off + CHUNK_SAMPLES, pcm.length));
      withPcm(slice, (p) => ex.tinyasr_file_push(f, p, slice.length));
      drain();
    }
    ex.tinyasr_file_finish(f);
    drain();
    return joinWords(words);
  } finally {
    ex.tinyasr_file_free(f);
  }
}

function boot() {
  const started = performance.now();
  const { dir } = workerData;
  ex = loadWasm(dir);
  const vadBytes = gunzipSync(readFileSync(join(dir, "silero_vad.onnx.gz")));
  models = {
    en: loadModel(dir, MODEL_FILES.en, vadBytes),
    hi: loadModel(dir, MODEL_FILES.hi, vadBytes),
  };
  lid = loadLid(dir, vadBytes);
  const version = typeof ex.tinyasr_version === "function" ? ex.tinyasr_version() : 0;
  parentPort.postMessage({
    type: "ready",
    version,
    languages: Object.keys(models),
    bootMs: Math.round(performance.now() - started),
  });
}

function handleTranscribe(msg) {
  const started = performance.now();
  const pcm = msg.pcm instanceof Float32Array ? msg.pcm : new Float32Array(msg.pcm);
  const fallback = Object.hasOwn(models, msg.lastSpoken) ? msg.lastSpoken : "en";
  if (pcm.length < 1600) {
    return {
      text: "",
      lang: fallback,
      prob: 0,
      noSpeech: true,
      ms: performance.now() - started,
    };
  }
  let lang = msg.language;
  let prob = 1;
  if (!lang || lang === "auto") {
    const det = detectLanguage(pcm, fallback);
    if (det.noSpeech) {
      return {
        text: "",
        lang: det.lang,
        prob: 0,
        noSpeech: true,
        ms: performance.now() - started,
      };
    }
    lang = det.lang;
    prob = det.prob;
  }
  if (!Object.hasOwn(models, lang)) {
    throw new Error(`TinyASR has no bundled model for "${lang}".`);
  }
  const context = msg.context !== undefined ? msg.context : DEFAULT_CONTEXT[lang];
  const beam = Number.isInteger(msg.beam) ? msg.beam : 0;
  const text = runFileAsr(models[lang], lang, pcm, context, beam);
  return {
    text,
    lang,
    prob,
    noSpeech: !text,
    ms: performance.now() - started,
  };
}

try {
  boot();
} catch (error) {
  parentPort.postMessage({
    type: "fatal",
    error: String(error?.message || error),
  });
  process.exit(1);
}

parentPort.on("message", (msg) => {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "close") {
    try {
      for (const h of Object.values(models)) ex.tinyasr_free(h);
      if (lid) ex.tinylid_free(lid);
    } catch {
      // Ignore cleanup errors on exit.
    }
    models = {};
    lid = 0;
    parentPort.postMessage({ id: msg.id, ok: true });
    process.exit(0);
    return;
  }
  if (msg.type === "transcribe") {
    try {
      const result = handleTranscribe(msg);
      parentPort.postMessage({ id: msg.id, ok: true, result });
    } catch (error) {
      parentPort.postMessage({
        id: msg.id,
        ok: false,
        error: String(error?.message || error),
      });
    }
  }
});
