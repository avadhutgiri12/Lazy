$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$Root = Split-Path -Parent $PSScriptRoot
$TinyDir = Join-Path $Root "resources\tinyasr"
$LlamaDir = Join-Path $Root "resources\llama"
$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) "lazy-runtime-fetch"

New-Item -ItemType Directory -Force -Path $TinyDir, $LlamaDir, $TempDir | Out-Null

$Headers = @{
  "User-Agent" = "Lazy-CI-Builder"
  "Accept" = "application/vnd.github+json"
}

function Find-AssetUrl($Repo, $Pattern, $FallbackUrl) {
  try {
    $releases = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases?per_page=15" -Headers $Headers
    foreach ($r in $releases) {
      if ($r.draft) { continue }
      $asset = $r.assets | Where-Object { $_.name -match $Pattern } | Select-Object -First 1
      if ($asset -and $asset.browser_download_url) {
        Write-Host "Found $($asset.name) in $Repo ($($r.tag_name))"
        return $asset.browser_download_url
      }
    }
  } catch {
    Write-Warning "GitHub API lookup failed for $Repo ($($_.Exception.Message)); using fallback URL."
  }
  return $FallbackUrl
}

# 1. TinyASR WebAssembly runtime + English & Hindi INT4 models + TinyLID + Silero VAD
$TinyAssets = @(
  @{ Name = "tinyasr-relaxed.wasm"; Url = "https://raw.githubusercontent.com/dkaraush/tinyasr/main/web/tinyasr-relaxed.wasm" },
  @{ Name = "tinyasr.wasm";         Url = "https://raw.githubusercontent.com/dkaraush/tinyasr/main/web/tinyasr.wasm" },
  @{ Name = "en-ru-uk.tzf.gz";      Url = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-ru-uk.tzf.gz" },
  @{ Name = "hi-mr-ur.tzf.gz";      Url = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/hi-mr-ur.tzf.gz" },
  @{ Name = "tinylid.bin.gz";       Url = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/tinylid.bin.gz" },
  @{ Name = "silero_vad.onnx.gz";   Url = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz" }
)

foreach ($item in $TinyAssets) {
  $dest = Join-Path $TinyDir $item.Name
  if (-not (Test-Path $dest)) {
    Write-Host "Downloading $($item.Name)..."
    Invoke-WebRequest -Uri $item.Url -OutFile $dest -Headers $Headers
  }
}

$TinyLic = Join-Path $TinyDir "LICENSE"
if (-not (Test-Path $TinyLic)) {
  @"
TinyASR (models, runtime WebAssembly, and tinylid)
Copyright (c) Telegram Messenger / Dmytro Karaush (https://github.com/dkaraush/tinyasr)
Model repository: https://huggingface.co/TelegramMessenger/TinyASR
Licensed under the Apache License, Version 2.0.

Silero VAD (silero_vad.onnx.gz)
Copyright (c) Silero Team (https://github.com/snakers4/silero-vad)
Licensed under the MIT License.
"@ | Set-Content -Path $TinyLic -Encoding UTF8
}

# 2. Llama.cpp Windows x64 CPU server binary
$LlamaExe = Join-Path $LlamaDir "llama-server.exe"
$LlamaLic = Join-Path $LlamaDir "LICENSE"

if (-not (Test-Path $LlamaExe)) {
  Write-Host "Fetching llama.cpp Windows x64 CPU binary..."
  $url = Find-AssetUrl "ggml-org/llama.cpp" "^llama-.*-bin-win-cpu-x64\.zip$" "https://github.com/ggml-org/llama.cpp/releases/download/b13805/llama-b13805-bin-win-cpu-x64.zip"
  $zip = Join-Path $TempDir "llama-win-x64.zip"
  Invoke-WebRequest -Uri $url -OutFile $zip -Headers $Headers
  $ext = Join-Path $TempDir "llama-extract"
  Remove-Item -Recurse -Force $ext -ErrorAction SilentlyContinue
  Expand-Archive -Path $zip -DestinationPath $ext -Force

  $serverFound = Get-ChildItem -Path $ext -Recurse -Filter "llama-server.exe" | Select-Object -First 1
  if (-not $serverFound) { throw "llama-server.exe not found inside $url" }
  $binDir = $serverFound.Directory.FullName
  Copy-Item (Join-Path $binDir "llama-server.exe") $LlamaExe -Force
  Get-ChildItem -Path $binDir -Filter "*.dll" | ForEach-Object { Copy-Item $_.FullName $LlamaDir -Force }
}

if (-not (Test-Path $LlamaLic)) {
  "MIT License - Copyright (c) 2023-2026 Georgi Gerganov / ggml-org/llama.cpp" | Set-Content -Path $LlamaLic -Encoding UTF8
}

# Verify required files exist
$Required = @(
  (Join-Path $TinyDir "tinyasr-relaxed.wasm"),
  (Join-Path $TinyDir "tinyasr.wasm"),
  (Join-Path $TinyDir "en-ru-uk.tzf.gz"),
  (Join-Path $TinyDir "hi-mr-ur.tzf.gz"),
  (Join-Path $TinyDir "tinylid.bin.gz"),
  (Join-Path $TinyDir "silero_vad.onnx.gz"),
  $TinyLic,
  $LlamaExe,
  $LlamaLic
)
foreach ($req in $Required) {
  if (-not (Test-Path $req)) { throw "Missing required runtime file: $req" }
}

Remove-Item -Recurse -Force $TempDir -ErrorAction SilentlyContinue
Write-Host "Runtime assets ready:"
Get-ChildItem $TinyDir, $LlamaDir -File | Select-Object DirectoryName, Name, @{N="MB";E={[math]::Round($_.Length/1MB,2)}}
