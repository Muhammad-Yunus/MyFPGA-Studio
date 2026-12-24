<#
.SYNOPSIS
  MY FPGA STUDIO — Full Windows 10/11 Installer (App + OSS CAD Suite)
.DESCRIPTION
  Installs Node.js app dependencies, configures .env, and downloads/extracts
  the official YosysHQ OSS CAD Suite (yosys, nextpnr-ecp5, ecppack, openFPGALoader)
  into .\tools\oss-cad-suite.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1
  powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -ForceOssCad -RunBuild
#>
param(
  [switch]$ForceOssCad,
  [switch]$SkipOssCad,
  [switch]$InstallNode,
  [switch]$RunBuild,
  [string]$OssCadUrl = ""
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Resolve-Path (Join-Path $ScriptDir "..")
Set-Location $RootDir

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  MY FPGA STUDIO - Windows Full Setup & OSS CAD Installer" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

# 1. Check Node.js 20+
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  if ($InstallNode -and (Get-Command winget -ErrorAction SilentlyContinue)) {
    Write-Host "[INFO] Installing Node.js LTS via winget..." -ForegroundColor Yellow
    winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  }
}

if (-not $nodeCmd) {
  Write-Host "[ERROR] Node.js 20+ was not found in PATH." -ForegroundColor Red
  Write-Host "Install Node.js LTS from https://nodejs.org/ or run:" -ForegroundColor Yellow
  Write-Host "  winget install OpenJS.NodeJS.LTS" -ForegroundColor Yellow
  Write-Host "Or re-run this script with -InstallNode." -ForegroundColor Yellow
  exit 1
}

$nodeMajor = [int](node -p "process.versions.node.split('.')[0]")
if ($nodeMajor -lt 20) {
  Write-Host "[ERROR] Node.js >= 20 is required. Current: $(node -v)" -ForegroundColor Red
  exit 1
}
Write-Host "[OK] Node.js $(node -v), npm $(npm -v)" -ForegroundColor Green

# 2. Bootstrap .env & data folders
if ((-not (Test-Path ".env")) -and (Test-Path ".env.example")) {
  Copy-Item ".env.example" ".env"
  Write-Host "[OK] Created .env from .env.example" -ForegroundColor Green
}
New-Item -ItemType Directory -Force -Path "data" | Out-Null
New-Item -ItemType Directory -Force -Path "tools" | Out-Null

# 3. Install Node dependencies
Write-Host ""
Write-Host "[STEP 1/2] Installing Node.js dependencies (npm install)..." -ForegroundColor Cyan
npm install
if ($LASTEXITCODE -ne 0) {
  throw "npm install failed with exit code $LASTEXITCODE"
}

# 4. Install OSS CAD Suite
if (-not $SkipOssCad) {
  Write-Host ""
  Write-Host "[STEP 2/2] Installing OSS CAD Suite into .\tools\oss-cad-suite..." -ForegroundColor Cyan
  $ossArgs = @("scripts/install-oss-cad.mjs")
  if ($ForceOssCad) { $ossArgs += "--force" }
  if ($OssCadUrl -ne "") { $ossArgs += "--url"; $ossArgs += $OssCadUrl }

  & node @ossArgs
  if ($LASTEXITCODE -ne 0) {
    throw "OSS CAD Suite installation failed with exit code $LASTEXITCODE"
  }
} else {
  Write-Host "[SKIP] Skipped OSS CAD Suite installation (-SkipOssCad)." -ForegroundColor Yellow
}

if ($RunBuild) {
  Write-Host ""
  Write-Host "[BUILD] Building Vite production bundle..." -ForegroundColor Cyan
  npm run build
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  Windows Setup Complete!" -ForegroundColor Green
Write-Host "  Start IDE:  npm run dev" -ForegroundColor White
Write-Host "  Open URL:   http://localhost:3000" -ForegroundColor White
Write-Host ""
Write-Host "  USB-JTAG Driver Note (Colorlight 5A-75E / FT2232H):" -ForegroundColor Yellow
Write-Host "  Use Zadig (https://zadig.akeo.ie/) to bind FT2232H Interface 0" -ForegroundColor Yellow
Write-Host "  to 'libusbK' or 'WinUSB' before running Flash / JTAG Detect." -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor Green
