#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# MY FPGA STUDIO — Full Installer for Linux (Ubuntu/Debian/Fedora/Arch)
# Installs:
#   1. System prerequisites (checks Node.js 20+, npm, curl, tar, build tools)
#   2. Node.js app dependencies (npm install) & .env configuration
#   3. OSS CAD Suite (yosys, nextpnr-ecp5, ecppack, openFPGALoader) -> ./tools/oss-cad-suite
#   4. Optional FTDI USB-JTAG udev rules (--with-udev) & production build (--build)
#
# Usage:
#   chmod +x scripts/install-linux.sh
#   ./scripts/install-linux.sh [--force] [--skip-oss-cad] [--with-udev] [--build]
# ==============================================================================

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

FORCE_OSS=0
SKIP_OSS=0
WITH_UDEV=0
RUN_BUILD=0
CUSTOM_OSS_URL=""

for arg in "$@"; do
  case "$arg" in
    --force) FORCE_OSS=1 ;;
    --skip-oss-cad) SKIP_OSS=1 ;;
    --with-udev) WITH_UDEV=1 ;;
    --build) RUN_BUILD=1 ;;
    --url=*) CUSTOM_OSS_URL="${arg#*=}" ;;
    --help|-h)
      echo "Usage: $0 [--force] [--skip-oss-cad] [--with-udev] [--build] [--url=<tgz_url>]"
      exit 0
      ;;
  esac
done

echo "============================================================"
echo "  MY FPGA STUDIO — Linux Full Setup & OSS CAD Suite Installer"
echo "============================================================"

# 1. Check required basic tools & Node.js >= 20
for cmd in curl tar; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "[ERROR] '$cmd' is required. Please install it with your package manager (e.g., sudo apt install $cmd)."
    exit 1
  fi
done

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "[ERROR] Node.js 20+ and npm are required but were not found."
  echo "Install Node.js LTS on Debian/Ubuntu:"
  echo "  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt-get install -y nodejs build-essential python3"
  echo "Or on Fedora: sudo dnf install -y nodejs npm gcc-c++ make python3"
  echo "Or on Arch:   sudo pacman -S --needed nodejs npm base-devel python"
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "[ERROR] Node.js >= 20 is required (found v$(node -v)). Please upgrade Node.js."
  exit 1
fi
echo "[OK] Node.js v$(node -v), npm v$(npm -v)"

# 2. Warn if C++ build toolchain missing (needed only if better-sqlite3 falls back from prebuild)
if ! command -v g++ >/dev/null 2>&1 || ! command -v make >/dev/null 2>&1 || ! command -v python3 >/dev/null 2>&1; then
  echo "[INFO] Tip: If native better-sqlite3 compilation is needed on your distro, install build tools:"
  echo "       Debian/Ubuntu: sudo apt-get install -y build-essential python3"
fi

# 3. Bootstrap .env and data directory
if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp .env.example .env
  echo "[OK] Created .env from .env.example"
fi
mkdir -p data tools

# 4. Install npm packages
echo ""
echo "[STEP 1/3] Installing Node.js dependencies (npm install)..."
npm install

# 5. Install OSS CAD Suite
if [ "$SKIP_OSS" -eq 0 ]; then
  echo ""
  echo "[STEP 2/3] Installing OSS CAD Suite (yosys, nextpnr-ecp5, ecppack, openFPGALoader)..."
  OSS_ARGS=()
  if [ "$FORCE_OSS" -eq 1 ]; then
    OSS_ARGS+=(--force)
  fi
  if [ -n "$CUSTOM_OSS_URL" ]; then
    OSS_ARGS+=(--url "$CUSTOM_OSS_URL")
  fi
  node scripts/install-oss-cad.mjs "${OSS_ARGS[@]}"
else
  echo "[SKIP] Skipped OSS CAD Suite download (--skip-oss-cad)."
fi

# 6. Optional FTDI / USB JTAG udev rules for non-root openFPGALoader access
if [ "$WITH_UDEV" -eq 1 ]; then
  echo ""
  echo "[STEP 3/3] Configuring Linux USB-JTAG udev rules for openFPGALoader..."
  UDEV_RULE_FILE="/etc/udev/rules.d/99-openfpgaloader-ftdi.rules"
  RULE_CONTENT='# Colorlight 5A-75E USB-JTAG programmers (FTDI FT2232H / FT232 / CMSIS-DAP / DirtyJTAG)
ATTRS{idVendor}=="0403", ATTRS{idProduct}=="6010", MODE="0666", GROUP="plugdev"
ATTRS{idVendor}=="0403", ATTRS{idProduct}=="6014", MODE="0666", GROUP="plugdev"
ATTRS{idVendor}=="0403", ATTRS{idProduct}=="6001", MODE="0666", GROUP="plugdev"
ATTRS{idVendor}=="1209", ATTRS{idProduct}=="c0ca", MODE="0666", GROUP="plugdev"
ATTRS{idVendor}=="0d28", ATTRS{idProduct}=="0204", MODE="0666", GROUP="plugdev"'

  if [ "$(id -u)" -eq 0 ]; then
    printf "%s\n" "$RULE_CONTENT" > "$UDEV_RULE_FILE"
    udevadm control --reload-rules && udevadm trigger || true
    echo "[OK] Installed udev rules at $UDEV_RULE_FILE"
  elif command -v sudo >/dev/null 2>&1; then
    printf "%s\n" "$RULE_CONTENT" | sudo tee "$UDEV_RULE_FILE" >/dev/null
    sudo udevadm control --reload-rules && sudo udevadm trigger || true
    echo "[OK] Installed udev rules at $UDEV_RULE_FILE"
  else
    echo "[WARN] Run as root or with sudo to write $UDEV_RULE_FILE"
  fi
else
  echo ""
  echo "[INFO] For USB-JTAG flashing without sudo on Linux, run: ./scripts/install-linux.sh --with-udev"
fi

# 7. Optional production build
if [ "$RUN_BUILD" -eq 1 ]; then
  echo ""
  echo "[BUILD] Building production frontend bundle (npm run build)..."
  npm run build
fi

echo ""
echo "============================================================"
echo "  Setup Complete!"
echo "  Start IDE:  npm run dev"
echo "  Open URL:   http://localhost:3000"
echo "============================================================"
