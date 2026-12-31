<p align="center">
  <a href="https://avadhutgiri12.github.io/Lazy/">
    <img src="assets/logo-wordmark.png" alt="Lazy" width="460" />
  </a>
</p>

<p align="center">
  <a href="https://avadhutgiri12.github.io/Lazy/"><strong>🌐 Live Website</strong></a> ·
  <a href="https://github.com/avadhutgiri12/Lazy/releases/latest"><strong>⬇ Download Latest Release</strong></a> ·
  <a href="#demo-video">Watch Demo</a> ·
  <a href="#inside-lazy">Screenshots</a>
</p>

# Control your Windows desktop, browsers, and multi-step tasks by voice or text

**Lazy is a free, open-source Windows desktop assistant that turns one sentence into finished work.** Speak or type what you need—Lazy opens indexed Windows apps like PowerPoint and Word, clicks exact links in real Chrome/Edge or its built-in Lazy Browser using DOM refs, tracks multi-step plans with live **Thinking Orbs**, and builds `.docx` and `.pptx` documents automatically with downloaded images and research notes.

<p align="center">
  <a href="#download">Download</a> ·
  <a href="#demo-video">Demo video</a> ·
  <a href="#inside-lazy">Inside Lazy</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#thinking-orbs">Thinking Orbs</a> ·
  <a href="#choose-a-connection">Connections</a> ·
  <a href="#safety">Safety</a> ·
  <a href="#frequently-asked-questions">FAQ</a> ·
  <a href="#build-from-source">Build from source</a>
</p>

<p align="center">
  <a href="docs/media/lazy-demo.mp4">
    <img src="docs/media/lazy-demo.gif" alt="Lazy 20-second demo showing Alt+Shift+Space command bar, exact Chrome CDP click with 3D black cursor, live Thinking Orbs, Workspace dashboard, and Safety Guard" width="760" />
  </a>
</p>

<p align="left">
  <strong>“Search solar energy, save images, build a deck.”</strong> Lazy wakes with <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>Space</kbd>, clicks exact Set-of-Mark DOM ref <code>e1</code> with its glossy 3D black cursor, cycles semantic 3D <strong>Thinking Orbs</strong> as it plans and builds <code>Solar-Energy.pptx</code>, and keeps your approval front and center for risky actions. <a href="docs/media/lazy-demo.mp4">Watch full 1080p MP4 →</a>
</p>

<p align="center">
  <a href="https://github.com/avadhutgiri12/Lazy/actions/workflows/release.yml">
    <img src="https://github.com/avadhutgiri12/Lazy/actions/workflows/release.yml/badge.svg" alt="Build & Release Lazy (Windows)" />
  </a>
  <a href="https://github.com/avadhutgiri12/Lazy/releases/latest">
    <img src="https://img.shields.io/github/v/release/avadhutgiri12/Lazy?label=release&color=c4ff3e&labelColor=0c0c0c" alt="Latest release" />
  </a>
  <a href="https://github.com/avadhutgiri12/Lazy/releases">
    <img src="https://img.shields.io/github/downloads/avadhutgiri12/Lazy/total?label=downloads&color=c4ff3e&labelColor=0c0c0c" alt="Total downloads" />
  </a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%20%2F%2011%20x64-0c0c0c?labelColor=2a2a28" alt="Windows x64" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-MIT-c4ff3e?labelColor=0c0c0c" alt="MIT License" />
  </a>
</p>

---

## Download

<p>
  <a href="https://github.com/avadhutgiri12/Lazy/releases/latest">Latest release</a> ·
  <a href="https://github.com/avadhutgiri12/Lazy/actions">Automated builds</a> ·
  <a href="#build-from-source">Build from source</a>
</p>

| Target | Download | First launch |
| :--- | :--- | :--- |
| **Windows Installer (x64)** | [**Lazy-Setup-1.1.0.exe**](https://github.com/avadhutgiri12/Lazy/releases/latest) | Recommended. Standard NSIS installer with automatic Desktop & Start Menu shortcuts. |
| **Windows Portable (x64)** | [**Lazy-Portable-1.1.0.exe**](https://github.com/avadhutgiri12/Lazy/releases/latest) | No install required. Double-click to run directly from any folder or USB drive. |

**Automatic in-app updates.** On startup, Lazy automatically checks GitHub Releases for a newer version. If one is available, an on-screen banner appears—click **Update** and Lazy downloads, verifies, and installs the new version automatically (you can toggle this anytime in Settings).

**Automatic GitHub Releases.** Every change pushed to `main` (and every `v*` tag) triggers `.github/workflows/release.yml` on `windows-latest`, rebuilds `lazy-controls.exe` from C# source, runs all unit tests, packages both `Lazy-Setup-*.exe` and `Lazy-Portable-*.exe`, and publishes a fresh GitHub Release automatically.

> [!NOTE]
> **Windows SmartScreen says “Windows protected your PC / Don’t run”?** Lazy is an unsigned, open-source project and is **completely safe to run**. When starting the installer or portable app for the first time, simply click **More info** → **Run anyway**. You can also inspect the entire source code or build directly from source below.

**Local voice & offline model binaries.** Large third-party models (`resources/tinyasr/*.tzf.gz`, `*.wasm`, `tinylid.bin.gz`, `silero_vad.onnx.gz`, and `llama-server.exe`) are excluded from git history to keep the repository lightweight and are downloaded automatically during CI builds via `scripts/fetch-runtime.ps1`.

---

## Demo video

Watch the full 20-second 1080p launch film showcasing the Stone × Obsidian × Acid-Lime interface, exact Chrome CDP ref clicking, live **Thinking Orbs**, Workspace & Timeline views, and Mandatory Safety Floor:

<p align="center">
  <a href="docs/media/lazy-demo.mp4">
    <img src="docs/media/lazy-poster.jpg" alt="Lazy 1080p launch video poster" width="760" />
  </a>
</p>

<p align="center">
  <a href="docs/media/lazy-demo.mp4"><strong>▶ Play 1080p MP4 (20s · 2.4 MB)</strong></a> ·
  <a href="docs/media/lazy-demo.gif">Animated GIF</a> ·
  <a href="https://github.com/avadhutgiri12/Lazy/releases/latest">Download Lazy</a>
</p>

---

## Inside Lazy

Lazy uses a crisp **Stone (`#EFEFEB`) × Obsidian (`#0C0C0C`) × Acid-Lime (`#C4FF3E`)** design system with smooth motion, live 3D dot **Thinking Orbs**, the hexagonal cube-**L** mark, and a glossy 3D black rounded-triangle pointer.

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/media/screens/01-floating-bar.png"><img src="docs/media/screens/01-floating-bar.png" alt="Floating Command Bar and Obsidian Summary Drawer" /></a>
    </td>
    <td width="50%" align="center">
      <a href="docs/media/screens/02-workspace-tasks.png"><img src="docs/media/screens/02-workspace-tasks.png" alt="Workspace and Tasks Dashboard" /></a>
    </td>
  </tr>
  <tr>
    <td align="center"><strong>Floating Command Bar</strong> — Rest, listening waveform, working orb pill, paused state, and expandable Summary checklist.</td>
    <td align="center"><strong>Workspace Dashboard</strong> — Live run bar, indexed Windows app squircles, task cards, and Obsidian Summary panel.</td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/media/screens/03-timeline-flow.png"><img src="docs/media/screens/03-timeline-flow.png" alt="Multi-Step Execution Timeline Flow" /></a>
    </td>
    <td width="50%" align="center">
      <a href="docs/media/screens/04-settings-hub.png"><img src="docs/media/screens/04-settings-hub.png" alt="Settings Hub with Browser Engine and Privacy controls" /></a>
    </td>
  </tr>
  <tr>
    <td align="center"><strong>Execution Timeline</strong> — Curved charcoal header, phase milestone axis, live Thinking Orb card, notes, files, and scrubber dock.</td>
    <td align="center"><strong>Settings Hub</strong> — Auto / Chrome CDP / Edge CDP / Built-in Lazy Browser, debug port <code>9222</code>, privacy switches, and shortcut keycaps.</td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/media/screens/05-setup-wizard.png"><img src="docs/media/screens/05-setup-wizard.png" alt="Setup Wizard AI Provider Picker" /></a>
    </td>
    <td width="50%" align="center">
      <a href="docs/media/screens/06-approval-review.png"><img src="docs/media/screens/06-approval-review.png" alt="Safety Guard Approval Dialog" /></a>
    </td>
  </tr>
  <tr>
    <td align="center"><strong>Setup Wizard</strong> — Milestone rail and 4-option AI picker highlighting ChatGPT sign-in, local PC, API key, or custom server.</td>
    <td align="center"><strong>Safety Guard</strong> — Obsidian risky-click dialog with target ring alongside the light Mandatory Safety Floor card for executables and overwrites.</td>
  </tr>
</table>

<p align="center">
  <a href="docs/media/screens/07-tray-and-overlay.png"><img src="docs/media/screens/07-tray-and-overlay.png" alt="Tray Popover Menu, Set-of-Mark Overlay Badges, and Glossy 3D Black Cursor" width="680" /></a>
  <br />
  <strong>Tray Menu, Set-of-Mark Overlays &amp; 3D Black Cursor</strong> — Obsidian popover (<code>Ctrl+,</code>), high-contrast lime+black ref badges, and Lazy’s glossy black pointer.
</p>

---

## Quick start

On first launch, Lazy guides you through choosing an AI connection, microphone setup, and shortcut confirmation.

<p align="center">
  <a href="docs/media/screens/05-setup-wizard.png"><img src="docs/media/screens/05-setup-wizard.png" alt="Lazy Setup Wizard" width="620" /></a>
</p>

| Choose | What it means |
| :--- | :--- |
| **Use ChatGPT** | Sign in with your ChatGPT account via the managed Codex connector. Includes multi-step planning, page-load settling, browser CDP, and document tools. |
| **Keep it on this PC** | Run a local vision model on your computer with `llama-server.exe` when bundled. |
| **Use an API key** | Connect OpenAI, Gemini Live, OpenRouter, DeepSeek, or Vercel AI Gateway. |
| **Connect your server** | Point to Ollama, LM Studio, or any OpenAI-compatible HTTP/HTTPS endpoint. |

**Open the bar:** Press <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>Space</kbd> from anywhere on Windows, or click the **Lazy** icon in the system tray / taskbar.

**Open Workspace & Timeline:** Hover the command bar and click the **grid icon**, or right-click the tray icon and choose **Open Workspace** (`Ctrl+,` opens Settings).

**Drag anywhere:** Grab the white hexagon-**L** badge on the left edge of the command bar to reposition it on any monitor.

> [!IMPORTANT]
> **Stop anytime with <kbd>Esc</kbd> or the white Stop button.** Lazy keeps speech-to-text local with **TinyASR** (English, Hindi, and automatic language detection via TinyLID + Silero VAD — no GPU or cloud required). When a live streaming AI provider (such as Gemini Live) is active, microphone audio and periodic screen frames are streamed only while that session is running—and backpressure protection prevents upload stalls.

---

## Thinking Orbs

Lazy integrates the MIT-licensed [**Thinking Orbs**](https://github.com/Jakubantalik/thinking-orbs) 2D-canvas dotted 3D orb engine (`app/orbs.js`), automatically picking the orb state from what the agent is currently doing—zero heavy WebGL, HiDPI-crisp, and `prefers-reduced-motion` safe.

| Orb state | Visual mode | When Lazy uses it |
| :--- | :--- | :--- |
| `searching` | Globe meridian scan | Searching Google, YouTube, or waiting for pages to settle |
| `connecting` | Constellation web | Opening apps, attaching Chrome/Edge CDP, clicking refs |
| `weaving` | Three-strand braid | Planning checklists, downloading assets, saving research notes |
| `composing` | Undulating ribbon | Creating or editing `.docx`, `.pptx`, `.md`, or `.html` files |
| `solving` | Twisting Rubik lattice | Analyzing results, verifying answers, reasoning |
| `listening` | Rolling sphere wave | Active voice capture |
| `breathing` | Calm ring | Idle / Ready inside Workspace |

---

## What makes Lazy reliable

- **Exact browser control (Chrome/Edge CDP + Lazy Browser):** Attaches to your real Chrome or Edge debug port (`9222`) or falls back to the upgraded built-in **Lazy Browser**. Clicks and types using exact DOM refs (`e1`, `e2`…) with snapshot verification (`stale_ref` protection) instead of fragile pixel guesses.
- **Dynamic Windows app discovery:** Indexes Start Menu shortcuts, Registry `App Paths`, and Microsoft Store apps (live-tested at **188 indexed apps** on Windows, including `PowerPoint`, `Word`, `Chrome`, and `Edge`).
- **Multi-step planner & document builder:** Tracks goals, checklists, URLs, notes, and files across steps with a completion gate so Lazy finishes the entire request—including creating and editing `.docx` (with embedded images and `.bak` backups) and `.pptx` slide decks.
- **Rebuilt C# UI Automation helper (`lazy-controls.exe`):** Compiled cleanly from `app/controls/lazy-helper.cs` using .NET Framework 4.0 `csc.exe`, emitting JSON-safe `ready` / `pressing` states and supporting persistent follow mode.
- **Page-load wait & Gemini Live stability:** Codex/ChatGPT automatically waits for page loads after `open`, `wait`, or `Enter` before capturing the next frame; Gemini Live skips background video frames during upload bursts to avoid stalls.

---

## Choose a connection

| In setup | How it works | What you need |
| :--- | :--- | :--- |
| **ChatGPT** | Managed Codex sign-in | ChatGPT account |
| **OpenAI** | Realtime / Chat Completions API | `OPENAI_API_KEY` or saved key |
| **Gemini Live** | Bidirectional streaming audio + vision | `GEMINI_API_KEY` or saved key |
| **OpenRouter** | Multi-model hosted gateway | OpenRouter API key |
| **DeepSeek** | Hosted OpenAI-compatible API | DeepSeek API key |
| **Vercel AI Gateway** | Routed API gateway | Vercel gateway key |
| **Ollama / Studio / Custom** | Local or self-hosted OpenAI-compatible URL | Running local/LAN server |

<details>
<summary><strong>Browser mode &amp; advanced configuration notes</strong></summary>

- **Browser Mode (`Settings → Browser`):** Choose `Auto` (attaches to Chrome/Edge debug port if open, else built-in Lazy Browser), `Real Chrome (CDP)`, `Real Edge (CDP)`, or `Built-in Lazy Browser`.
- **Debug port:** Defaults to `9222` (configurable in `Settings → Browser`).
- **Persistent logins:** Built-in Lazy Browser can optionally persist cookies across sessions.
- **Single-instance & clean data directory:** Lazy stores all config, app index cache, and task history inside `%APPDATA%\Lazy\`.

</details>

---

## Safety

Lazy enforces a **Mandatory Safety Floor** that cannot be bypassed—even when approval mode is set to **Never ask**:

- **Executable & script downloads** (`.exe`, `.msi`, `.bat`, `.ps1`, `.cmd`, etc., including URLs with query strings or hashes) always require a **physical click**.
- **Existing document overwrites & edits** always require physical confirmation and automatically save `.bak` backups.
- **Destructive system binaries** (e.g., `format`, `diskpart`, `regedit`, `bcdedit`, `shutdown`) are flagged and blocked from unattended launching.
- **SSRF redirect protection:** `downloadFile` uses manual redirect handling and validates every redirect hop against loopback, private, and non-HTTPS targets.

---

## Frequently asked questions

### Does Lazy require a paid API key?
No. You can sign in with an existing ChatGPT account, use a free-tier API key (such as Gemini), or connect a local Ollama/LM Studio server.

### Does Lazy stop if I press Escape?
Yes. Pressing <kbd>Esc</kbd> or clicking the Stop button immediately aborts the active run, releases capture, and cancels pending actions.

### How does Lazy click the exact link on Google or YouTube?
In Chrome/Edge CDP and the built-in Lazy Browser, Lazy injects a lightweight DOM snapshot script that assigns stable refs (`e1`, `e2`…) to clickable results, verifies the `snapId` hasn't gone stale, and clicks the exact element bounds.

### Are the third-party binaries stored in Git?
No. Large files (`resources/tinyasr/*.gz`, `resources/tinyasr/*.wasm`, `resources/llama/*.exe`, `dist/`, `node_modules/`) are listed in `.gitignore`. The C# source for `lazy-controls.exe` is in the repository and rebuilt automatically in CI.

### What tests cover the core modules?
`npm test` runs **37 Node unit & regression tests** across `controls-protocol`, `app-index`, `browser-dom`, `browser-router`, `planner`, `workspace-tools`, `agent-tools`, `options`, and `gemini-backpressure`.

---

## Build from source

**Prerequisites:** Windows 10/11 x64, Node.js `>= 22.13.0`, npm, and `.NET Framework 4.0` `csc.exe` (included with Windows).

```powershell
git clone https://github.com/avadhutgiri12/Lazy.git
cd Lazy
npm install
npm run build:controls
npm start
```

| Command | Purpose |
| :--- | :--- |
| `npm start` | Launch Lazy in development mode |
| `npm test` | Run all 42 unit & regression tests |
| `npm run build:controls` | Compile `app/controls/lazy-helper.cs` → `resources/controls/lazy-controls.exe` |
| `npm run build:win` | Package `dist\Lazy-Setup-1.1.0.exe` and `dist\Lazy-Portable-1.1.0.exe` (x64) |

---

## License

Released under the [MIT License](LICENSE).

- UI thinking animations adapted from [Thinking Orbs](https://github.com/Jakubantalik/thinking-orbs) (`Copyright (c) 2026 Jakub Antalik`, MIT License).
- Local runtime engines: [TelegramMessenger/TinyASR](https://huggingface.co/TelegramMessenger/TinyASR) / `dkaraush/tinyasr` (Apache 2.0), Silero VAD (MIT), and `llama.cpp` (MIT) retain their respective licenses under `resources/`.
- Demo video audio uses bundled CC0 Kenney SFX and CC BY 4.0 music by Sascha Ende (`ende.app`).
