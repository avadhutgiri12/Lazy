$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$WhisperDir = Join-Path $Root "resources\whisper"
$LlamaDir = Join-Path $Root "resources\llama"
$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) "lazy-runtime-fetch"

New-Item -ItemType Directory -Force -Path $WhisperDir, $LlamaDir, $TempDir | Out-Null

$Headers = @{ "User-Agent" = "Lazy-CI-Builder" }

# 1. Whisper.cpp Windows x64 server binary
$WhisperExe = Join-Path $WhisperDir "whisper-server.exe"
$WhisperCompat = Join-Path $WhisperDir "whisper-server-compat.exe"
$WhisperModel = Join-Path $WhisperDir "ggml-base-q5_1.bin"
$WhisperLic = Join-Path $WhisperDir "LICENSE"

if (-not (Test-Path $WhisperExe)) {
  Write-Host "Fetching latest whisper.cpp Windows x64 binary..."
  $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/ggml-org/whisper.cpp/releases/latest" -Headers $Headers
  $asset = $rel.assets | Where-Object { $_.name -match "^whisper-bin-x64\.zip$" } | Select-Object -First 1
  if (-not $asset) { throw "Could not find whisper-bin-x64.zip in latest whisper.cpp release." }
  $zip = Join-Path $TempDir "whisper-bin-x64.zip"
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -Headers $Headers
  $ext = Join-Path $TempDir "whisper-extract"
  Remove-Item -Recurse -Force $ext -ErrorAction SilentlyContinue
  Expand-Archive -Path $zip -DestinationPath $ext -Force

  $serverFound = Get-ChildItem -Path $ext -Recurse -Filter "whisper-server.exe" | Select-Object -First 1
  if (-not $serverFound) { throw "whisper-server.exe not found inside whisper-bin-x64.zip." }
  $binDir = $serverFound.Directory.FullName
  Copy-Item (Join-Path $binDir "whisper-server.exe") $WhisperExe -Force
  Get-ChildItem -Path $binDir -Filter "*.dll" | ForEach-Object { Copy-Item $_.FullName $WhisperDir -Force }
  if (-not (Test-Path $WhisperCompat)) {
    Copy-Item $WhisperExe $WhisperCompat -Force
  }
}

if (-not (Test-Path $WhisperModel)) {
  Write-Host "Downloading ggml-base-q5_1.bin model..."
  Invoke-WebRequest -Uri "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin" -OutFile $WhisperModel -Headers $Headers
}

if (-not (Test-Path $WhisperLic)) {
  "MIT License - Copyright (c) 2023-2026 Georgi Gerganov / ggml-org/whisper.cpp" | Set-Content -Path $WhisperLic -Encoding UTF8
}

# 2. Llama.cpp Windows x64 CPU server binary
$LlamaExe = Join-Path $LlamaDir "llama-server.exe"
$LlamaLic = Join-Path $LlamaDir "LICENSE"

if (-not (Test-Path $LlamaExe)) {
  Write-Host "Fetching latest llama.cpp Windows x64 CPU binary..."
  $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/ggml-org/llama.cpp/releases/latest" -Headers $Headers
  $asset = $rel.assets | Where-Object { $_.name -match "^llama-.*-bin-win-cpu-x64\.zip$" } | Select-Object -First 1
  if (-not $asset) {
    $asset = $rel.assets | Where-Object { $_.name -match "bin-win-avx2-x64\.zip$" } | Select-Object -First 1
  }
  if (-not $asset) { throw "Could not find Windows CPU x64 zip in latest llama.cpp release." }
  $zip = Join-Path $TempDir "llama-win-x64.zip"
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -Headers $Headers
  $ext = Join-Path $TempDir "llama-extract"
  Remove-Item -Recurse -Force $ext -ErrorAction SilentlyContinue
  Expand-Archive -Path $zip -DestinationPath $ext -Force

  $serverFound = Get-ChildItem -Path $ext -Recurse -Filter "llama-server.exe" | Select-Object -First 1
  if (-not $serverFound) { throw "llama-server.exe not found inside llama zip." }
  $binDir = $serverFound.Directory.FullName
  Copy-Item (Join-Path $binDir "llama-server.exe") $LlamaExe -Force
  Get-ChildItem -Path $binDir -Filter "*.dll" | ForEach-Object { Copy-Item $_.FullName $LlamaDir -Force }
}

if (-not (Test-Path $LlamaLic)) {
  "MIT License - Copyright (c) 2023-2026 Georgi Gerganov / ggml-org/llama.cpp" | Set-Content -Path $LlamaLic -Encoding UTF8
}

# Verify required files exist
foreach ($req in @($WhisperExe, $WhisperCompat, $WhisperModel, $WhisperLic, $LlamaExe, $LlamaLic)) {
  if (-not (Test-Path $req)) { throw "Missing required runtime file: $req" }
}

Remove-Item -Recurse -Force $TempDir -ErrorAction SilentlyContinue
Write-Host "Runtime assets ready:"
Get-ChildItem $WhisperDir, $LlamaDir -File | Select-Object DirectoryName, Name, @{N="MB";E={[math]::Round($_.Length/1MB,2)}}
