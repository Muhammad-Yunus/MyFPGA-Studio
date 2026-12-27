<div align="center">

<img src="docs/app-icon.svg" alt="MY FPGA STUDIO Icon" width="88" height="88" />

# MY FPGA STUDIO

**Visual Schematic IDE, Agentic AI Assistant, Verilog-2001 IP Integrator & Open-Source ECP5 Toolchain Workbench for Lattice ECP5 / Colorlight 5A-75E**

[![Target FPGA](https://img.shields.io/badge/FPGA-Lattice%20ECP5--25F-00979D?style=for-the-badge&logo=microchip&logoColor=white)](https://www.latticesemi.com/Products/FPGAandCPLD/ECP5)
[![Target Board](https://img.shields.io/badge/Board-Colorlight%205A--75E%20(v6--v8.2)-E47128?style=for-the-badge)](https://github.com/wuxx/Colorlight-FPGA-Projects)
[![IP Catalog](https://img.shields.io/badge/IP%20Catalog-128%20Modules-008184?style=for-the-badge)](#ip-block-library--custom-verilog-2001-registry-128-modules)
[![React](https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-ESM-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![SQLite + Drizzle](https://img.shields.io/badge/SQLite-Drizzle%20ORM-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://orm.drizzle.team/)
[![Toolchain](https://img.shields.io/badge/OSS%20EDA-Yosys%20%7C%20nextpnr--ecp5%20%7C%20openFPGALoader-1E293B?style=for-the-badge)](https://github.com/YosysHQ/yosys)

</div>

---

## Overview

**MY FPGA STUDIO** is an open-source, Icestudio-inspired visual FPGA development studio engineered specifically for **Lattice ECP5-25F (`LFE5U-25F-6BG256C`)** hardware and **Colorlight 5A-75E** boards (`v6.0`, `v7.1`, `v8.0`, `v8.2` — defaulting to `v8.2`, sharing the `v6.0`/`v8.0` pinout).

Design schematics visually with **128 built-in IP modules across 9 collections**, annotate flows with **Icestudio-compatible Markdown notes (`basic.info`)**, author custom synthesizable Verilog-2001 blocks with **real-time syntax linting, deterministic autocomplete, and inline AI editing**, accelerate full circuit assembly with the **multi-step Agentic AI FPGA Assistant**, configure `EHXPLLL` clock trees, map pins across all **16 HUB75 ports (`J1`–`J16`) + `J19`/`J20` headers**, and execute real **Yosys → nextpnr-ecp5 → ecppack → openFPGALoader** pipelines with live NDJSON streaming via the Host Toolchain API or Local WebSocket Bridge.

---

## Key Highlights

- **Agentic AI FPGA Assistant (Multi-Step Feedback Loop)** — Collapsible right-side **AI Agent** chat panel (`POST /api/ai/agent`, up to 12 feedback-loop steps) powered by 13 real, deterministic workspace tools: inspects live blocks/nets/pins, searches the 128-module catalog, places blocks, wires ports with direction checks, assigns verified Colorlight pins, tracks `LFE5U-25F` resource limits (`24,288 LUT4`, `56 DP16KD EBR`, `2 EHXPLLL PLL`, `28 MULT18X18D DSP`), auto-layouts, verifies RTL/LPF, and runs the synthesis → P&R → bitstream → flash pipeline. Includes expandable **tool trace cards** and an **Allow Auto-Flash** safeguard (default OFF, prompting one-click **Confirm Flash**).
- **Grounded Verilog-2001 Editor** — Continuous statement-level static linter (flags typos, outside-module text, procedural assignments in module scope, and blocks saving broken RTL), deterministic Verilog-2001/ECP5 autocompleter (`Ctrl+Space` for local symbols, compiler directives, `$clog2`, and `EHXPLLL` pins), and inline AI code editor (`Ctrl+K` with LCS diff preview and lint verification gate).
- **Vivado-Style Net-Aware Schematic Router & Layout** — 20px grid-snapped orthogonal auto-routing (`Auto Route: ON`), adaptive corridor spacing, shared-net T-junction dots, 2D minimap, `Tidy Layout & Fit`, and interactive **Markdown Information Notes (`basic.info`)** imported/exported with `.ice` files and emitted as comments in `top.v`.
- **Smart Colorlight 5A-75E Pin Conventions** — Default board revision `v8.2` (`v6.0`/`v8.0` compatible): 25 MHz clock **`P6`**, default single pushbutton **`R7`** (`KEY+`, active-low with pull-up), onboard `LED1` **`T6`** for single-LED designs, automatic **HUB75 `J1`** grouping (`C4`, `D4`, `E4`, `D3`, `E3`, `F4`, …) for multi-LED outputs, **74HC245 output-only buffer guard**, and descriptive dropdown pin selectors showing exact PCB locations.
- **1:1 Icestudio `.ice` Importer** — Recursively parses nested `.ice` dependencies and wireless label tunnels (`inputLabel`/`outputLabel`), preserves `basic.info` Markdown notes, avoids inventing spare HUB75 pins unless requested, and displays a full **Real Extracted Schematic & Audit** preview before opening on canvas.
- **4-Stage Build & Flash Timeline** — Toolbar **Synthesis → Place & Route → Generate Bitstream → Flash** workflow with live NDJSON log streaming, pre-flight verification fallback when binaries are absent, JTAG `--detect` diagnostics (`0x41111043`), and persistent SQLite build/flash history.

---

## Screenshots

### Canvas Workspace & Schematic IP Integrator
Interactive pan/zoom schematic canvas with 20px orthogonal net-aware routing (`Auto Route: ON`), `Tidy Layout & Fit`, `Add Note` (Markdown `basic.info` blocks), compact 2D minimap, `HUB75 74HC245` output-only guard, live block inspector with embedded Verilog-2001 RTL editor, and expandable 128-module bottom dock.

![Canvas Workspace](docs/screenshot-canvas.png)

### Agentic AI FPGA Assistant (`AI Agent`)
Collapsible right-side panel next to **Export ZIP** showing live **LFE5U-25F** resource bars (`LUT`, `EBR`, `PLL`, `DSP`), the **Allow Auto-Flash** safeguard toggle, quick-start prompts, multi-step feedback loop execution, and expandable tool trace cards.

![AI FPGA Agent Panel](docs/screenshot-ai-agent.png)

### Full-Screen Verilog-2001 Editor (Linter, Autocomplete & Inline AI)
Syntax-highlighted Verilog-2001 editor with real-time syntax validation (`No syntax errors` / line-numbered diagnostic bar), deterministic autocompletion (`Ctrl+Space`), grounded inline AI editing (`Ctrl+K` / **AI Edit** button) with diff preview, copy, and `.v` download.

![Full-Screen Verilog-2001 Editor](docs/screenshot-verilog-editor.png)

### 16-Port Board Pin Planner (Colorlight 5A-75E `v6.0` – `v8.2`)
Interactive PCB pinout covering all 16 HUB75 ports (`J1`–`J16`), `25 MHz` oscillator (`P6`), `KEY+` pushbutton (`R7`), `LED1` (`T6`), `J19`/`J20`, 74HC245 output-only buffer guard, grouped dropdown pin location selectors, and live synchronized `.lpf` constraint generation.

![Board Pin Planner](docs/screenshot-pin-planner.png)

### Clock / PLL Wizard (`EHXPLLL` Configurator)
Hardware-accurate Lattice ECP5 `EHXPLLL` VCO/divider solver (e.g., `25 MHz` input → `62.5 MHz CLKOP` & `25 MHz CLKOS`, `625.0 MHz VCO`, `0.00%` error) with phase shift selectors, live block diagram, LPF constraint preview, and one-click canvas insertion.

![Clock / PLL Wizard](docs/screenshot-pll-wizard.png)

### IP Block Library & Custom Verilog-2001 Registry (128 Modules)
128 verified Verilog-2001 modules organized across 9 collections (`ECP5 Core IP (33)`, `Basic Blocks (6)`, `collection-default (18)`, `iceGates (21)`, `iceMux (7)`, `iceFF (12)`, `iceCounter (4)`, `iceSerial (3)`, `Collection-Jedi (24)`) plus user-created custom IPs persisted in SQLite.

![IP Block Library](docs/screenshot-ip-library.png)

### Icestudio Importer (`.ice`) & Real Audit Preview
1:1 `.ice` schematic importer with recursive dependency compilation, wireless tunnel resolution, Markdown note preservation, optional spare HUB75 `J1` toggle, multi-LED `J1` grouping audit, live schematic preview, and ZIP bundle export.

![Icestudio Importer](docs/screenshot-icestudio-importer.png)

### Timing & Build Logs (Host Toolchain + `nextpnr-ecp5` STA + SQLite History)
Measured resource cards (`LUT4`, `DP16KD EBR`, `EHXPLLL`), `yosys` / `nextpnr-ecp5` / `ecppack` / `openFPGALoader` tabbed logs, STA critical paths, green 4-stage pipeline status, and persistent SQLite Build & Flash History.

![Timing and Logs](docs/screenshot-timing-logs.png)

---

## Project Structure

```text
.
├── server.ts                         # Express REST API, host EDA runner, NDJSON streaming & Gemini AI endpoints
├── vite.config.ts                    # Vite bundler & Tailwind CSS v4 plugin configuration
├── index.html                        # Browser entry point & MY FPGA STUDIO metadata/favicon
├── .env.example                      # Environment template (GEMINI_API_KEY, APP_URL, DATABASE_PATH, OSS_CAD_SUITE_ROOT)
├── public/
│   └── favicon.svg                   # Simplified vector FPGA die favicon
├── docs/
│   ├── app-icon.svg                  # MY FPGA STUDIO simplified vector icon
│   ├── screenshot-canvas.png         # Canvas Workspace & schematic editor
│   ├── screenshot-ai-agent.png       # Agentic AI FPGA Assistant panel
│   ├── screenshot-verilog-editor.png # Full-screen Verilog-2001 editor (linter, autocomplete, AI Edit)
│   ├── screenshot-pin-planner.png    # 16-port Colorlight 5A-75E Pin Planner
│   ├── screenshot-pll-wizard.png     # EHXPLLL Clock / PLL Wizard
│   ├── screenshot-ip-library.png     # 128-module IP Block Library
│   ├── screenshot-icestudio-importer.png # .ice schematic importer & audit
│   └── screenshot-timing-logs.png    # Timing, Yosys/nextpnr logs & SQLite build history
├── scripts/
│   ├── install-linux.sh              # One-command Linux installer (app + OSS CAD Suite + optional udev)
│   ├── install-windows.ps1           # One-command Windows PowerShell installer
│   ├── install-windows.bat           # Windows CMD launcher
│   └── install-oss-cad.mjs           # Cross-platform YosysHQ OSS CAD Suite fetcher
├── src/
│   ├── App.tsx                       # Main IDE shell, 4-stage pipeline, AI Agent wiring & SQLite sync
│   ├── main.tsx                      # React 19 root mount
│   ├── index.css                     # Tailwind CSS v4 global stylesheet
│   ├── types/
│   │   └── fpga.ts                   # Core TypeScript types (projects, nodes, wires, pins, builds, IceProjectJson)
│   ├── db/
│   │   ├── schema.ts                 # Drizzle ORM SQLite schema (projects, custom_ip_blocks, build_jobs, workspace_settings)
│   │   ├── index.ts                  # better-sqlite3 + Drizzle bootstrap & table initialization
│   │   └── repository.ts             # Repository layer for CRUD, seeding & build job history
│   ├── data/
│   │   ├── boards.ts                 # Colorlight 5A-75E v6.0/v7.1/v8.0/v8.2 verified 16-port pinout tables
│   │   ├── ipCatalog.ts              # 128 built-in ECP5 & Icestudio Verilog-2001 IP definitions
│   │   ├── icestudioBlocks.ts        # Icestudio collection blocks (iceGates, iceMux, iceFF, iceCounter, iceSerial, Jedi)
│   │   ├── customIpRegistry.ts       # Custom IP factory helpers
│   │   └── sampleProjects.ts         # Reference ECP5 schematics (Blinky/HUB75, PicoRV32 SoC, DDS, TMDS, RMII)
│   ├── utils/
│   │   ├── aiAgentExecutor.ts        # Grounded 13-tool AI agent executor, ECP5-25F resource math & loop runner
│   │   ├── verilogLinter.ts          # Real-time statement-level Verilog-2001 static linter
│   │   ├── verilogAutocomplete.ts    # Deterministic Verilog-2001 / ECP5 primitive autocompleter
│   │   ├── verilogParser.ts          # Port/parameter parser, syntax sanitizer & Yosys/nextpnr STA parser
│   │   ├── codeGenerators.ts         # top.v, ip/*.v, colorlight_5a75e.lpf, Makefile, .ice JSON & ZIP exporter
│   │   ├── rtlVerifier.ts            # Browser Pre-Flight RTL, netlist, LPF, buffer guard & PLL verifier
│   │   ├── pllSolver.ts              # Lattice ECP5 EHXPLLL VCO/divider solver
│   │   ├── pinSync.ts                # Two-way Canvas ↔ Pin Planner synchronization & grouped pin descriptors
│   │   ├── portSlice.ts              # Multi-bit bus port slicing helper
│   │   ├── wireRouter.ts             # 20px grid-snapped orthogonal net-aware wire router
│   │   ├── canvasLayout.ts           # Vivado-style left-to-right topological Regenerate Layout
│   │   ├── iceParser.ts              # 1:1 Icestudio (.ice) parser, tunnel resolver & Colorlight migrator
│   │   └── localBridge.ts            # WebSocket client + downloadable bridge.js / bridge.py daemons
│   ├── components/
│   │   ├── AiAgentPanel.tsx          # Collapsible right-side Agentic AI FPGA chat panel
│   │   ├── VerilogCodeEditor.tsx     # Verilog-2001 editor with lint overlay, autocomplete & Ctrl+K AI Edit bar
│   │   ├── MarkdownNoteContent.tsx   # XSS-safe pure-React Markdown renderer for basic.info notes & AI chat
│   │   ├── BoardPinSelect.tsx        # Grouped pin location dropdown selector
│   │   ├── ColorlightBoardPinout.tsx # Interactive SVG Colorlight 5A-75E PCB pinout map
│   │   ├── HardwareSymbol.tsx        # Custom SVG IEEE/FPGA schematic symbols
│   │   ├── CreateIpBlockModal.tsx    # Custom Verilog-2001 IP author with lint-gated save
│   │   ├── NewProjectModal.tsx       # New Colorlight 5A-75E project creator
│   │   ├── BridgeModal.tsx           # Toolchain Doctor, JTAG Detect & Local Bridge modal
│   │   └── AppLogoIcon.tsx           # App logo SVG component
│   └── views/
│       ├── ProjectsView.tsx          # Multi-project & template cards backed by SQLite
│       ├── CanvasWorkspaceView.tsx   # Schematic editor, minimap, notes, inspector & stage dock
│       ├── PinPlannerView.tsx        # 16-port Colorlight 5A-75E pin planner & live .lpf
│       ├── PllWizardView.tsx         # Interactive EHXPLLL clock synthesis configurator
│       ├── IpLibraryView.tsx         # 128-module categorized catalog + custom SQLite IP management
│       ├── IcestudioImporterView.tsx # .ice upload, real audit preview & auto-pin-mapping importer
│       └── TimingLogsView.tsx        # Resource cards, nextpnr STA table, build console & job history
└── tests/
    └── ecp5Studio.test.ts            # Vitest suite (42 unit & Express/SQLite/AI/router/linter tests)
```

---

## System Architecture

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                         Browser IDE (React 19 + Tailwind)                    │
│  Canvas Schematic · AI Agent Panel · Pin Planner · PLL Wizard · RTL Editor   │
└───────────────┬──────────────────────────────────────────┬───────────────────┘
                │ REST JSON / NDJSON (/api/*)              │ WebSocket (Optional)
                ▼                                          │ ws://127.0.0.1:8765
┌────────────────────────────────────────┐                 ▼
│      Express Server (server.ts)        │      ┌──────────────────────────────┐
│  • Project / Custom IP / Build REST    │      │  Local Workstation Bridge    │
│  • Drizzle ORM + SQLite (better-sqlite3)      │  (bridge.js / bridge.py)     │
│  • Host EDA Runner (/api/toolchain/*)  │      └──────────────┬───────────────┘
│  • Gemini AI Proxy (/api/ai/*)         │                     │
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
1. **Persistence Layer (`SQLite + Drizzle ORM`)**: Stores multi-project schematics (`nodes`, `wires`, `pins`, `pllConfig`, Markdown notes), custom Verilog-2001 IP blocks, active workspace selection, and immutable build/flash job logs in `./data/ecp5_studio.db`.
2. **Code Generation & Static Verification**: Generates `top.v` (with `basic.info` notes emitted as comments), per-module `ip/*.v`, `colorlight_5a75e.lpf`, and `Makefile` directly from the schematic graph, paired with continuous statement-level Verilog-2001 linting and structural pre-flight verification.
3. **Server-Side AI Integration (`/api/ai/*`)**:
   - `POST /api/ai/verilog-edit` — Grounded Verilog-2001 inline code editor with automatic lint verification and 1-pass repair.
   - `POST /api/ai/agent` — Stateless multi-turn function-calling loop (`store: false` with full step replay) powering the 13-tool **AI FPGA Agent** panel.
4. **Dual-Mode Synthesis & Flashing**:
   - **Host Server Toolchain**: Automatically detects `yosys`, `nextpnr-ecp5`, `ecppack`, and `openFPGALoader` and streams live NDJSON logs for each stage.
   - **Local Workstation Bridge**: Connects the browser to your local machine/WSL2 USB-JTAG programmer over `ws://127.0.0.1:8765` using `bridge.js` or `bridge.py`.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend UI** | React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Motion, JSZip |
| **Backend Server** | Node.js, Express 4, TSX, dotenv |
| **Database & ORM** | SQLite (`better-sqlite3`), Drizzle ORM |
| **AI Capabilities** | `@google/genai` (server-side proxy routes for AI Agent & inline Verilog edit) |
| **HDL / FPGA EDA** | Verilog-2001, Yosys (`synth_ecp5`), `nextpnr-ecp5`, `ecppack`, `openFPGALoader` |
| **Testing & Tooling** | Vite 8, Vitest 5, TypeScript (`tsc --noEmit`) |

---

## How to Build & Run Locally

### 1. Prerequisites
- **Node.js `20+`** and `npm`
- **OSS CAD Suite** (`yosys`, `nextpnr-ecp5`, `ecppack`, `openFPGALoader`) — installed automatically into `./tools/oss-cad-suite` by the setup scripts below (or placed manually / added to `PATH`).
- **Gemini API Key** *(optional, required for **AI Agent** & **AI Edit** features)* — set `GEMINI_API_KEY` in `.env` (or in **Settings > Secrets** when hosted in AI Studio).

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
GEMINI_API_KEY="MY_GEMINI_API_KEY"
APP_URL="http://localhost:3000"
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
npm test         # Vitest suite (42 unit, router, linter, AI & API integration tests)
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
   NODE_ENV=production PORT=3000 DATABASE_PATH=/var/data/ecp5_studio.db GEMINI_API_KEY=<your-key> npm start
   ```
   *(On Windows, use `npm run start:win`.)*
3. Mount a **persistent disk/volume** at `/var/data` (or `./data`) so SQLite project records, custom IPs, and build logs persist across restarts and redeploys.

### Option B: Docker / Containerized Deployment with Full EDA Toolchain
If deploying in a Linux container where server-side synthesis is desired:
1. Base the image on `node:20-bookworm-slim` and include OSS CAD Suite binaries in `/opt/oss-cad-suite/bin` on `PATH` (or set `OSS_CAD_SUITE_ROOT`).
2. Run `npm ci && npm run build`.
3. Expose port `3000`, mount a persistent volume for `DATABASE_PATH`, pass `GEMINI_API_KEY` if enabling AI features, and set entrypoint `npm start`.
4. `MY FPGA STUDIO` will automatically detect `yosys`, `nextpnr-ecp5`, and `ecppack` on `/api/toolchain/status` and enable full server-side Place & Route + Bitstream generation.
