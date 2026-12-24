<div align="center">

<img src="docs/app-icon.svg" alt="MY FPGA STUDIO Icon" width="88" height="88" />

# MY FPGA STUDIO

**Visual Schematic IDE, Verilog-2001 IP Integrator & Open-Source ECP5 Toolchain Workbench for Lattice ECP5 / Colorlight 5A-75E**

[![Target FPGA](https://img.shields.io/badge/FPGA-Lattice%20ECP5--25F-00979D?style=for-the-badge&logo=microchip&logoColor=white)](https://www.latticesemi.com/Products/FPGAandCPLD/ECP5)
[![Target Board](https://img.shields.io/badge/Board-Colorlight%205A--75E%20(v6--v8.2)-E47128?style=for-the-badge)](https://github.com/wuxx/Colorlight-FPGA-Projects)
[![React](https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-ESM-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![SQLite + Drizzle](https://img.shields.io/badge/SQLite-Drizzle%20ORM-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://orm.drizzle.team/)
[![Toolchain](https://img.shields.io/badge/OSS%20EDA-Yosys%20%7C%20nextpnr--ecp5%20%7C%20openFPGALoader-1E293B?style=for-the-badge)](https://github.com/YosysHQ/yosys)

</div>

---

## Overview

**MY FPGA STUDIO** is an open-source, Icestudio-inspired visual FPGA development studio engineered specifically for **Lattice ECP5-25F (`LFE5U-25F-6BG256C`)** hardware and **Colorlight 5A-75E** boards (`v6.0`, `v7.1`, `v8.0`, `v8.2`).

Design schematics visually, author custom synthesizable Verilog-2001 IP blocks, configure `EHXPLLL` clock trees, map pins across all **16 HUB75 ports (`J1`–`J16`) + `J19`/`J20` headers**, run structural pre-flight checks in-browser, and execute real **Yosys -> nextpnr-ecp5 -> ecppack -> openFPGALoader** builds via either the Host Toolchain API or the standalone Local WebSocket Bridge.

---

## Screenshots

### Canvas Workspace & Schematic IP Integrator
Interactive pan/zoom canvas, compact 2D minimap, obstacle-avoiding orthogonal Auto-Router, Tidy Layout & Fit, double-click block inspector, expandable RTL editor with Verilog syntax highlighting, and Custom IP creator.

![Canvas Workspace](docs/screenshot-canvas.png)

### 16-Port Board Pin Planner (Colorlight 5A-75E `v6.0` – `v8.2`)
Interactive visual pinout covering all 16 HUB75 ports (`J1`–`J16`), `25 MHz` oscillator, `LED1`, `KEY1`, `J19`/`J20` GPIO, 74HC245 output-only buffer guard, and live synchronized `.lpf` constraint generation.

![Board Pin Planner](docs/screenshot-pin-planner.png)

### FPGA IP Block Library & Custom Verilog-2001 Registry
33 hardware-accurate ECP5 & peripheral modules (Clock/PLL, DP16KD Dual-Port BRAM, Async FIFO, PicoRV32 RISC-V, HUB75 LED driver, RMII Ethernet, TMDS video) plus persistent user-defined Verilog-2001 IP blocks stored in SQLite.

![IP Block Library](docs/screenshot-ip-library.png)

### Timing & Build Logs (Pre-Flight + `nextpnr-ecp5` STA + SQLite History)
Catalog resource estimates alongside real `yosys` / `nextpnr-ecp5` / `ecppack` / `openFPGALoader` logs, measured STA critical paths, and persistent SQLite build/flash job history.

![Timing and Logs](docs/screenshot-timing-logs.png)

### Projects & Templates Manager
Compact multi-project workspace backed by SQLite + Drizzle ORM with `.ice` schematic import/export and full ZIP bundle export (`top.v`, `ip/*.v`, `colorlight_5a75e.lpf`, `Makefile`).

![Projects Manager](docs/screenshot-projects.png)

---

## Project Structure

```text
.
├── server.ts                         # Express REST API, host EDA toolchain runner & Vite/static server
├── vite.config.ts                    # Vite bundler & Tailwind CSS v4 plugin configuration
├── index.html                        # Browser entry point & MY FPGA STUDIO metadata/favicon
├── .env.example                      # Environment variables template (PORT, DATABASE_PATH)
├── public/
│   └── favicon.svg                   # Simplified vector FPGA die favicon
├── docs/
│   ├── app-icon.svg                  # MY FPGA STUDIO simplified vector icon
│   └── screenshot-*.png              # UI verification screenshots
├── src/
│   ├── App.tsx                       # Main IDE shell, state orchestration, SQLite sync & Bridge client
│   ├── main.tsx                      # React 19 root mount
│   ├── index.css                     # Tailwind CSS v4 global stylesheet
│   ├── types/
│   │   └── fpga.ts                   # Core TypeScript types (projects, nodes, wires, pins, builds)
│   ├── db/
│   │   ├── schema.ts                 # Drizzle ORM SQLite schema (projects, custom_ip_blocks, build_jobs, workspace_settings)
│   │   ├── index.ts                  # better-sqlite3 + Drizzle database bootstrap & table initialization
│   │   └── repository.ts             # Repository layer for CRUD, seeding & build job history
│   ├── data/
│   │   ├── boards.ts                 # Colorlight 5A-75E v6.0/v7.1/v8.0/v8.2 16-port pinout tables
│   │   ├── ipCatalog.ts              # 33 built-in ECP5 / peripheral Verilog-2001 IP block definitions
│   │   ├── customIpRegistry.ts       # Custom IP factory helpers
│   │   └── sampleProjects.ts         # Reference ECP5 schematics (Blinky/HUB75, PicoRV32 SoC, DDS, TMDS, RMII)
│   ├── utils/
│   │   ├── verilogParser.ts          # Verilog-2001 port/parameter parser & Yosys/nextpnr log STA parser
│   │   ├── codeGenerators.ts         # Top-level RTL (top.v), LPF, Makefile, .ice JSON & ZIP bundle generator
│   │   ├── rtlVerifier.ts            # Browser Pre-Flight AST/syntax, netlist, LPF & PLL verifier
│   │   ├── pllSolver.ts              # Lattice ECP5 EHXPLLL VCO/divider hardware frequency solver
│   │   ├── iceParser.ts              # Icestudio (.ice) schematic parser & Colorlight auto-migrator
│   │   └── localBridge.ts            # WebSocket client + downloadable bridge.js / bridge.py daemons
│   ├── components/
│   │   ├── HardwareSymbol.tsx        # Custom SVG IEEE/FPGA schematic symbols
│   │   ├── VerilogCodeEditor.tsx     # Syntax-highlighted Verilog-2001 editor with fullscreen view
│   │   ├── CreateIpBlockModal.tsx    # Custom Verilog-2001 IP author & live port/parameter extractor
│   │   ├── NewProjectModal.tsx       # New Colorlight 5A-75E project creator
│   │   └── BridgeModal.tsx           # Local Bridge & openFPGALoader JTAG configuration modal
│   └── views/
│       ├── ProjectsView.tsx          # Project & template cards backed by SQLite
│       ├── CanvasWorkspaceView.tsx   # Schematic editor, minimap, A* orthogonal wire router & inspector
│       ├── PinPlannerView.tsx        # 16-port physical Colorlight 5A-75E pin planner & live .lpf
│       ├── PllWizardView.tsx         # Interactive EHXPLLL clock synthesis configurator
│       ├── IpLibraryView.tsx         # Categorized IP catalog + custom SQLite IP management
│       ├── IcestudioImporterView.tsx # .ice schematic upload, diff & auto-pin-mapping importer
│       └── TimingLogsView.tsx        # Resource cards, nextpnr STA table, build console & job history
└── tests/
    └── ecp5Studio.test.ts            # Vitest unit & Express/SQLite integration test suite
```

---

## System Architecture

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                         Browser IDE (React 19 + Tailwind)                    │
│  Canvas Schematic · 16-Port Pin Planner · PLL Wizard · Verilog Code Editor   │
└───────────────┬──────────────────────────────────────────┬───────────────────┘
                │ REST JSON (/api/*)                       │ WebSocket (Optional)
                ▼                                          │ ws://127.0.0.1:8765
┌────────────────────────────────────────┐                 ▼
│      Express Server (server.ts)        │      ┌──────────────────────────────┐
│  • Project / Custom IP / Build REST    │      │  Local Workstation Bridge    │
│  • Drizzle ORM + SQLite (better-sqlite3)      │  (bridge.js / bridge.py)     │
│  • Host EDA Runner (/api/toolchain/*)  │      └──────────────┬───────────────┘
└───────────────┬────────────────────────┘                     │
                │ (When host binaries installed)               │
                └───────────────────────┬──────────────────────┘
                                        ▼
                ┌──────────────────────────────────────────────┐
                │        Open-Source Lattice ECP5 EDA          │
                │  yosys ──▶ nextpnr-ecp5 ──▶ ecppack ──▶ .bit │
                │                      │                       │
                │                      ▼                       │
                │      openFPGALoader -b colorlight-5a-75e     │
                │          (USB-JTAG / FT232 / CMSIS-DAP)      │
                └──────────────────────────────────────────────┘
```

### Key Architectural Layers
1. **Persistence Layer (`SQLite + Drizzle ORM`)**: Stores multi-project schematics (`nodes`, `wires`, `pins`, `pllConfig`), custom Verilog-2001 IP blocks, active workspace selection, and immutable build/flash job logs in `./data/ecp5_studio.db`.
2. **Code Generation & Static Verification**: Generates `top.v`, per-module `ip/*.v`, `colorlight_5a75e.lpf`, and `Makefile` directly from the schematic graph, with instant structural pre-flight validation (syntax checks, undriven nets, pin conflicts, 74HC245 direction safety, `EHXPLLL` VCO bounds).
3. **Dual-Mode Synthesis & Flashing**:
   - **Host Server Toolchain**: Automatically detects `yosys`, `nextpnr-ecp5`, `ecppack`, and `openFPGALoader` if installed on the app server.
   - **Local Workstation Bridge**: Connects the browser to your local machine/WSL2 USB-JTAG programmer over `ws://127.0.0.1:8765` using `bridge.js` or `bridge.py`.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend UI** | React 19, TypeScript, Tailwind CSS v4, Lucide Icons, JSZip |
| **Backend Server** | Node.js, Express 4, TSX |
| **Database & ORM** | SQLite (`better-sqlite3`), Drizzle ORM |
| **HDL / FPGA EDA** | Verilog-2001, Yosys (`synth_ecp5`), `nextpnr-ecp5`, `ecppack`, `openFPGALoader` |
| **Testing & Tooling** | Vite 8, Vitest 5, TypeScript (`tsc --noEmit`) |

---

## How to Build & Run Locally

### 1. Prerequisites
- **Node.js `20+`** and `npm`
- **OSS CAD Suite** (`yosys`, `nextpnr-ecp5`, `ecppack`, `openFPGALoader`) — installed automatically into `./tools/oss-cad-suite` by the setup scripts below (or placed manually / added to `PATH`).

### 2. One-Command Full Install (App + Dependencies + OSS CAD Suite)

#### Linux (Ubuntu / Debian / Fedora / Arch)
```bash
git clone <your-repository-url>
cd my-fpga-studio

chmod +x scripts/install-linux.sh
./scripts/install-linux.sh --with-udev
```
- Installs `npm` dependencies, creates `.env` from `.env.example`, downloads & unpacks OSS CAD Suite (`linux-x64` or `linux-arm64`) into `./tools/oss-cad-suite`, verifies binaries, and configures FTDI/USB-JTAG udev rules (with `--with-udev`).

#### Windows 10 / 11 (PowerShell or CMD)
```powershell
git clone <your-repository-url>
cd my-fpga-studio

powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1
```
Or double-click / run from Command Prompt:
```cmd
scripts\install-windows.bat
```
- Creates `.env`, installs `npm` dependencies, downloads & extracts the official `oss-cad-suite-windows-x64` release into `.\tools\oss-cad-suite`, and verifies `yosys.exe`, `nextpnr-ecp5.exe`, `ecppack.exe`, and `openFPGALoader.exe`.
- For hardware USB-JTAG flashing on Windows, bind FT2232H Interface 0 to **libusbK** or **WinUSB** using [Zadig](https://zadig.akeo.ie/).

#### Cross-Platform OSS CAD Suite Only (when `npm install` is already done)
```bash
npm install
cp .env.example .env      # (Windows: copy .env.example .env)
npm run setup:oss-cad
```

Default `.env` variables:
```env
PORT=3000
DATABASE_PATH="./data/ecp5_studio.db"
OSS_CAD_SUITE_ROOT=""
```

### 3. Run the Studio
```bash
npm run dev
```
Open `http://localhost:3000` in your browser. The SQLite database initializes and seeds reference ECP5 projects automatically on first boot.
- Check host binary paths, board support, and FTDI USB scan via `GET /api/toolchain/doctor` or the **Toolchain Bridge** modal.
- Test JTAG chain health before flashing via **Run JTAG Detect** (`POST /api/toolchain/detect`, expecting `0x41111043` for `LFE5U-25F`).

### 4. Run Automated Tests & Typechecks
```bash
npm run lint     # TypeScript type validation (tsc --noEmit)
npm test         # Vitest unit + SQLite/Express API integration suite
npm run build    # Production Vite client bundle -> dist/
```

### 5. Connect Local Hardware Bridge (Optional — for Real Synthesis & JTAG Flash)
Download `bridge.js` or `bridge.py` from the **Local Bridge** dialog inside the app, then run on the workstation connected to your Colorlight 5A-75E:
```bash
# Node.js bridge
npm install ws
node bridge.js

# Or Python bridge
pip install websockets
python3 bridge.py
```

### 6. Colorlight 5A-75E JTAG Pre-Flash Checklist
- Power the Colorlight 5A-75E from an external **5V supply** (USB-JTAG alone does not power the FPGA).
- Set FT2232H **VIO jumper to 3.3V** and connect a common **GND**.
- Wire `TCK` (`J27`), `TDI` (`J32`), `TDO` (`J30`), and `TMS` (`J31`) with short leads (add a 1k–10k pull-up on `TDO` to `3.3V` if `TDO is stuck at 0` occurs).
- Close Icestudio or other apps holding USB interface 0 (ensure `libusbK` / `WinUSB` driver is bound on Interface 0 on Windows).

---

## How to Deploy

### Option A: Single-Node Production Deployment (Recommended)
1. Build the static React client into `dist/`:
   ```bash
   npm ci
   npm run build
   ```
2. Start the production Express server (serves `dist/` + `/api/*` + SQLite persistence):
   ```bash
   NODE_ENV=production PORT=3000 DATABASE_PATH=/var/data/ecp5_studio.db npm start
   ```
3. Mount a **persistent disk/volume** at `/var/data` (or `./data`) so SQLite project records, custom IPs, and build logs persist across restarts and redeploys.

### Option B: Docker / Containerized Deployment with Full EDA Toolchain
If deploying in a Linux container where server-side synthesis is desired:
1. Base the image on `node:20-bookworm-slim` (or include OSS CAD Suite binaries in `/opt/oss-cad-suite/bin` on `PATH`).
2. Run `npm ci && npm run build`.
3. Expose port `3000`, mount a persistent volume for `DATABASE_PATH`, and set entrypoint `npm start`.
4. `MY FPGA STUDIO` will automatically detect `yosys`, `nextpnr-ecp5`, and `ecppack` on `/api/toolchain/status` and enable full server-side Place & Route + Bitstream generation.
