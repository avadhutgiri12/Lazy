# Lazy

Control your Windows desktop, browsers, and multi-step tasks by voice or text.

## Key Features
- **Floating command bar** (`Alt+Shift+Space` by default) with voice (bundled local `whisper-server.exe`) and text input.
- **Dual browser control** with exact DOM element refs (`e1`, `e2`, …):
  - **Real Chrome / Edge via DevTools/CDP** (attaches to an open debug port in a new tab, or launches a dedicated persistent Lazy profile).
  - **Upgraded Built-in Lazy Browser** (multi-site HTTPS Chromium window with DOM search parsing, exact link clicks, content/image extraction, and download tracking).
- **Dynamic Windows app launching** (PowerPoint, Word, Excel, Outlook, VS Code, plus automatic Start Menu `.lnk`, Microsoft Store `Get-StartApps`, and Registry `App Paths` discovery).
- **Multi-step task planner & document builder**:
  - Tracks goals, checklists, research notes, and downloaded files across up to 40 rounds with a completion gate and live checklist in the bar.
  - Downloads verified web files/images into `Downloads\Lazy\` and creates or edits `.docx`, `.pptx`, `.md`, and `.html` documents in `Documents\Lazy\`.
- **Rebuilt C# UI Automation helper (`lazy-controls.exe`)** with expanded traversal limits (`2500` nodes / `400` ordinary / `1000` named controls) and strict privacy filtering.
- **Safety Guard**: risk classification, visual approval dialog with target crop, mandatory scroll-to-end on long details, `isTrusted` click protection, and hard floor blocking silent executable downloads, overwrites, and destructive system binaries even in `reviewMode: "never"`.
- **15 AI providers** including ChatGPT OAuth connector, OpenAI Responses/Realtime, Gemini Live/Chat, OpenRouter, Vercel AI Gateway, DeepSeek, TrustedRouter, Custom gateways, Ollama, Studio, MiniCPM, and local `Qwen3-VL-2B` (`llama-server.exe`).

## Development & Testing

```powershell
# Install dependencies
npm install

# Rebuild the Windows UI Automation helper (uses built-in .NET Framework 4.0 csc.exe)
npm run build:controls

# Run automated unit tests
npm test

# Launch Lazy locally for testing
npm start
```

## Packaging for GitHub Releases (Windows x64)

```powershell
npm run build:win
```

Outputs in `dist/`:
- `Lazy-Setup-1.0.0.exe` (NSIS installer)
- `Lazy-Portable-1.0.0.exe` (portable executable)

Both exclude `arm64` helper binaries and unpack `koffi` native modules cleanly.
