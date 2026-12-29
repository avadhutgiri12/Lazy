$ErrorActionPreference = "Stop"
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
  throw ".NET Framework 4.0 csc.exe not found at $csc"
}
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root "app\controls\lazy-helper.cs"
$outDir = Join-Path $root "resources\controls"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$out = Join-Path $outDir "lazy-controls.exe"

$wpfDir = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\WPF"
& $csc /nologo /optimize+ /target:exe /platform:anycpu "/out:$out" `
  "/r:System.Web.Extensions.dll" `
  "/r:$wpfDir\UIAutomationClient.dll" `
  "/r:$wpfDir\UIAutomationTypes.dll" `
  "/r:$wpfDir\WindowsBase.dll" `
  "$src"

if ($LASTEXITCODE -ne 0) {
  throw "csc.exe failed with exit code $LASTEXITCODE"
}
Write-Host "Built $out"
