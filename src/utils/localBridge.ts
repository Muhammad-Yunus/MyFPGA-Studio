export const BRIDGE_NODE_SCRIPT = `#!/usr/bin/env node
/**
 * MY FPGA STUDIO Local Toolchain Bridge (ws://127.0.0.1:8765)
 * Bridges browser MY FPGA STUDIO to local yosys, nextpnr-ecp5, ecppack, and openFPGALoader.
 * Usage: npm install ws && node bridge.js
 */
const { WebSocketServer } = require('ws');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const WORKSPACE_ROOT = path.join(os.tmpdir(), 'ecp5-studio-workspaces');
fs.mkdirSync(WORKSPACE_ROOT, { recursive: true });

function buildEnv() {
  const env = { ...process.env };
  const localSuite = process.env.OSS_CAD_SUITE_ROOT || path.resolve(process.cwd(), 'tools', 'oss-cad-suite');
  const binDir = path.join(localSuite, 'bin');
  const libDir = path.join(localSuite, 'lib');
  if (fs.existsSync(binDir)) {
    const merged = [binDir, fs.existsSync(libDir) ? libDir : null, env.PATH || env.Path || ''].filter(Boolean).join(path.delimiter);
    env.PATH = merged;
    if (process.platform === 'win32') env.Path = merged;
    env.YOSYSHQ_ROOT = env.YOSYSHQ_ROOT || localSuite;
  }
  return { env, binDir: fs.existsSync(binDir) ? binDir : null };
}

function resolveBin(name, binDir) {
  if (binDir) {
    const exts = process.platform === 'win32' ? [name + '.exe', name + '.cmd', name + '.bat', name] : [name];
    for (const f of exts) {
      const p = path.join(binDir, f);
      if (fs.existsSync(p)) return p;
    }
  }
  return name;
}

function probeTool(bin, args) {
  const { env, binDir } = buildEnv();
  const cmd = resolveBin(bin, binDir);
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] });
    return (out || '').split(/\\r?\\n/).find((l) => l.trim()) || cmd;
  } catch (err) {
    return null;
  }
}

function sanitizeId(raw) {
  return String(raw || 'default').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default';
}

function resolveSafePath(baseDir, relPath) {
  const clean = String(relPath || '').replace(/\\\\/g, '/').replace(/^\\/+/, '');
  const resolvedBase = path.resolve(baseDir);
  const target = path.resolve(resolvedBase, clean);
  if (!clean || target === resolvedBase || !target.startsWith(resolvedBase + path.sep)) {
    throw new Error('Blocked invalid file path: ' + relPath);
  }
  return target;
}

function runStep(ws, stage, bin, args, cwd) {
  const { env, binDir } = buildEnv();
  const resolved = resolveBin(bin, binDir);
  const useCmd = process.platform === 'win32' && /\\.(cmd|bat)$/i.test(resolved);
  const cmd = useCmd ? 'cmd.exe' : resolved;
  const cmdArgs = useCmd ? ['/d', '/s', '/c', resolved, ...args] : args;
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, cmdArgs, { cwd, env, shell: false });
    const emit = (chunk) => {
      for (const line of chunk.toString('utf8').split(/\\r?\\n/)) {
        if (line.trim()) ws.send(JSON.stringify({ type: 'log', stage, line }));
      }
    };
    proc.stdout.on('data', emit);
    proc.stderr.on('data', emit);
    proc.on('error', (err) => reject(new Error(resolved + ' (cwd=' + cwd + ') spawn error: ' + err.message)));
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(resolved + ' exited with code ' + code))));
  });
}

function buildFlashArgs(msg, detectOnly) {
  const args = [];
  const hasCable = msg.cable && msg.cable !== 'auto';
  if (msg.icestudioCompat) {
    args.push('-c', hasCable ? sanitizeId(msg.cable) : 'ft2232', '--fpga-part', 'LFE5U-25F-6BG256C');
  } else if (hasCable) {
    args.push('-c', sanitizeId(msg.cable), '--fpga-part', 'LFE5U-25F-6BG256C');
  } else {
    args.push('-b', 'colorlight-5a-75e');
  }
  if (typeof msg.pins === 'string' && /^\\d{1,2}:\\d{1,2}:\\d{1,2}:\\d{1,2}$/.test(msg.pins.trim())) {
    args.push('--pins', msg.pins.trim());
  }
  if (Number.isFinite(Number(msg.freqHz)) && Number(msg.freqHz) >= 1000) {
    args.push('--freq', String(Math.round(Number(msg.freqHz))));
  } else if (detectOnly || msg.icestudioCompat) {
    args.push('--freq', '100000');
  }
  if (Number.isInteger(Number(msg.cableIndex)) && Number(msg.cableIndex) >= 0) {
    args.push('--cable-index', String(Number(msg.cableIndex)));
  }
  if (detectOnly) {
    args.push('--detect', '--verbose-level', '2');
  } else {
    if (msg.mode === 'flash') args.push('-f');
    args.push('design.bit');
  }
  return args;
}

async function syncWorkspaceFiles(workDir, msg) {
  if (!msg.files) return [];
  const ipDir = path.join(workDir, 'ip');
  if (fs.existsSync(ipDir)) fs.rmSync(ipDir, { recursive: true, force: true });
  for (const [fname, content] of Object.entries(msg.files || {})) {
    const full = resolveSafePath(workDir, fname);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, String(content), 'utf8');
  }
  return fs.existsSync(ipDir)
    ? fs.readdirSync(ipDir).filter((f) => f.endsWith('.v')).map((f) => 'ip/' + f)
    : [];
}

async function runStagePipeline(ws, workDir, msg, targetStage) {
  const ipFiles = await syncWorkspaceFiles(workDir, msg);
  const pkg = sanitizeId(msg.package || 'CABGA256');
  const speed = String(msg.speedGrade || '6').replace(/[^0-9]/g, '') || '6';
  const freq = Number(msg.freq) || 50;
  const jsonPath = path.join(workDir, 'design.json');
  const cfgPath = path.join(workDir, 'design.config');
  const bitPath = path.join(workDir, 'design.bit');

  if (targetStage === 'synthesis' || targetStage === 'verify' || msg.files || !fs.existsSync(jsonPath)) {
    await runStep(ws, 'yosys', 'yosys', ['-p', \`read_verilog top.v \${ipFiles.join(' ')}; synth_ecp5 -top top -json design.json\`], workDir);
  }
  if (targetStage === 'synthesis') return 0;

  if (targetStage === 'pnr' || targetStage === 'verify' || msg.files || !fs.existsSync(cfgPath)) {
    await runStep(ws, 'nextpnr', 'nextpnr-ecp5', ['--25k', '--package', pkg, '--speed', speed, '--json', 'design.json', '--lpf', 'colorlight_5a75e.lpf', '--textcfg', 'design.config', '--freq', String(freq)], workDir);
  }
  if (targetStage === 'pnr') return 0;

  await runStep(ws, 'ecppack', 'ecppack', ['--compress', '--freq', '62.0', 'design.config', 'design.bit'], workDir);
  return fs.existsSync(bitPath) ? fs.statSync(bitPath).size : 0;
}

const wss = new WebSocketServer({ host: '127.0.0.1', port: 8765 });
console.log('[MY FPGA STUDIO Bridge] Listening on ws://127.0.0.1:8765');

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({
    type: 'hello',
    yosys: probeTool('yosys', ['-V']) || 'not found',
    nextpnr: probeTool('nextpnr-ecp5', ['--version']) || 'not found',
    ecppack: probeTool('ecppack', ['--version']) || 'not found',
    openFPGALoader: probeTool('openFPGALoader', ['--version']) || 'not found',
  }));

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const workDir = path.join(WORKSPACE_ROOT, sanitizeId(msg.projectId));
    fs.mkdirSync(workDir, { recursive: true });
    try {
      if (msg.action === 'verify' || msg.action === 'synthesis' || msg.action === 'pnr' || msg.action === 'bitstream') {
        const bitstreamBytes = await runStagePipeline(ws, workDir, msg, msg.action);
        ws.send(JSON.stringify({ type: 'done', action: msg.action, success: true, bitstreamBytes }));
      } else if (msg.action === 'detect') {
        const args = buildFlashArgs(msg, true);
        await runStep(ws, 'openFPGALoader', 'openFPGALoader', args, workDir);
        ws.send(JSON.stringify({ type: 'done', action: 'detect', success: true }));
      } else if (msg.action === 'flash') {
        const bitPath = path.join(workDir, 'design.bit');
        if (!fs.existsSync(bitPath)) {
          if (msg.files) {
            await runStagePipeline(ws, workDir, msg, 'verify');
          } else {
            throw new Error('design.bit not found. Run Generate Bitstream first.');
          }
        }
        const args = buildFlashArgs(msg, false);
        await runStep(ws, 'openFPGALoader', 'openFPGALoader', args, workDir);
        const bitstreamBytes = fs.existsSync(bitPath) ? fs.statSync(bitPath).size : 0;
        ws.send(JSON.stringify({ type: 'done', action: 'flash', success: true, bitstreamBytes }));
      }
    } catch (err) {
      ws.send(JSON.stringify({ type: 'done', action: msg.action || 'verify', success: false, error: err.message }));
    }
  });
});
`;

export const BRIDGE_PYTHON_SCRIPT = `#!/usr/bin/env python3
"""
MY FPGA STUDIO Local Toolchain Bridge (ws://127.0.0.1:8765)
Usage: pip install websockets && python3 bridge.py
"""
import asyncio, json, os, re, shutil, subprocess, tempfile
import websockets

WORKSPACE_ROOT = os.path.join(tempfile.gettempdir(), "ecp5-studio-workspaces")
os.makedirs(WORKSPACE_ROOT, exist_ok=True)

def build_env():
    env = os.environ.copy()
    suite = env.get("OSS_CAD_SUITE_ROOT") or os.path.abspath(os.path.join(os.getcwd(), "tools", "oss-cad-suite"))
    bin_dir = os.path.join(suite, "bin")
    lib_dir = os.path.join(suite, "lib")
    if os.path.isdir(bin_dir):
        parts = [bin_dir] + ([lib_dir] if os.path.isdir(lib_dir) else []) + [env.get("PATH", "")]
        env["PATH"] = os.pathsep.join([p for p in parts if p])
        env.setdefault("YOSYSHQ_ROOT", suite)
    return env

def probe_tool(cmd):
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=4, env=build_env())
        if res.returncode != 0:
            return "not found"
        out = (res.stdout or res.stderr or "").splitlines()
        return out[0].strip() if out else cmd[0]
    except Exception:
        return "not found"

def sanitize_id(raw):
    clean = re.sub(r"[^a-zA-Z0-9_-]", "_", str(raw or "default"))[:64]
    return clean or "default"

def safe_join(base_dir, rel_path):
    clean = str(rel_path or "").replace("\\\\", "/").lstrip("/")
    resolved_base = os.path.abspath(base_dir)
    target = os.path.abspath(os.path.join(resolved_base, clean))
    if not clean or target == resolved_base or not target.startswith(resolved_base + os.sep):
        raise ValueError(f"Invalid path: {rel_path}")
    return target

async def run_step(ws, stage, cmd, cwd):
    proc = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, env=build_env())
    for line in (proc.stdout + proc.stderr).splitlines():
        if line.strip():
            await ws.send(json.dumps({"type": "log", "stage": stage, "line": line}))
    if proc.returncode != 0:
        raise RuntimeError(f"{cmd[0]} exited with code {proc.returncode}")

def build_flash_args(msg, detect_only=False):
    args = ["openFPGALoader"]
    cable = msg.get("cable")
    has_cable = cable and cable != "auto"
    if msg.get("icestudioCompat"):
        args.extend(["-c", sanitize_id(cable) if has_cable else "ft2232", "--fpga-part", "LFE5U-25F-6BG256C"])
    elif has_cable:
        args.extend(["-c", sanitize_id(cable), "--fpga-part", "LFE5U-25F-6BG256C"])
    else:
        args.extend(["-b", "colorlight-5a-75e"])
    pins = str(msg.get("pins") or "").strip()
    if re.match(r"^\\d{1,2}:\\d{1,2}:\\d{1,2}:\\d{1,2}$", pins):
        args.extend(["--pins", pins])
    freq_hz = msg.get("freqHz")
    if freq_hz is not None and str(freq_hz).isdigit():
        args.extend(["--freq", str(freq_hz)])
    elif detect_only or msg.get("icestudioCompat"):
        args.extend(["--freq", "100000"])
    if msg.get("cableIndex") is not None and str(msg.get("cableIndex")).isdigit():
        args.extend(["--cable-index", str(msg.get("cableIndex"))])
    if detect_only:
        args.extend(["--detect", "--verbose-level", "2"])
    else:
        if msg.get("mode") == "flash":
            args.append("-f")
        args.append("design.bit")
    return args

async def run_stage_pipeline(ws, cwd, msg, target_stage):
    ip_dir = os.path.join(cwd, "ip")
    if msg.get("files"):
        if os.path.exists(ip_dir):
            shutil.rmtree(ip_dir)
        for rel, content in (msg.get("files") or {}).items():
            p = safe_join(cwd, rel)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "w", encoding="utf-8") as f:
                f.write(str(content))
    ip_files = [f"ip/{f}" for f in os.listdir(ip_dir) if f.endswith(".v")] if os.path.exists(ip_dir) else []
    pkg = sanitize_id(msg.get("package") or "CABGA256")
    speed = re.sub(r"[^0-9]", "", str(msg.get("speedGrade") or "6")) or "6"
    freq = str(msg.get("freq") or 50)
    json_path = os.path.join(cwd, "design.json")
    cfg_path = os.path.join(cwd, "design.config")
    bit_path = os.path.join(cwd, "design.bit")

    if target_stage in ("synthesis", "verify") or msg.get("files") or not os.path.exists(json_path):
        await run_step(ws, "yosys", ["yosys", "-p", f"read_verilog top.v {' '.join(ip_files)}; synth_ecp5 -top top -json design.json"], cwd)
    if target_stage == "synthesis":
        return 0
    if target_stage in ("pnr", "verify") or msg.get("files") or not os.path.exists(cfg_path):
        await run_step(ws, "nextpnr", ["nextpnr-ecp5", "--25k", "--package", pkg, "--speed", speed, "--json", "design.json", "--lpf", "colorlight_5a75e.lpf", "--textcfg", "design.config", "--freq", freq], cwd)
    if target_stage == "pnr":
        return 0
    await run_step(ws, "ecppack", ["ecppack", "--compress", "--freq", "62.0", "design.config", "design.bit"], cwd)
    return os.path.getsize(bit_path) if os.path.exists(bit_path) else 0

async def handle(ws):
    await ws.send(json.dumps({
        "type": "hello",
        "yosys": probe_tool(["yosys", "-V"]),
        "nextpnr": probe_tool(["nextpnr-ecp5", "--version"]),
        "ecppack": probe_tool(["ecppack", "--version"]),
        "openFPGALoader": probe_tool(["openFPGALoader", "--version"]),
    }))
    async for raw in ws:
        msg = json.loads(raw)
        action = msg.get("action") or "verify"
        cwd = os.path.join(WORKSPACE_ROOT, sanitize_id(msg.get("projectId")))
        os.makedirs(cwd, exist_ok=True)
        try:
            if action in ("verify", "synthesis", "pnr", "bitstream"):
                bit_bytes = await run_stage_pipeline(ws, cwd, msg, action)
                await ws.send(json.dumps({"type": "done", "action": action, "success": True, "bitstreamBytes": bit_bytes}))
            elif action == "detect":
                await run_step(ws, "openFPGALoader", build_flash_args(msg, True), cwd)
                await ws.send(json.dumps({"type": "done", "action": "detect", "success": True}))
            elif action == "flash":
                bit_path = os.path.join(cwd, "design.bit")
                if not os.path.exists(bit_path):
                    if msg.get("files"):
                        await run_stage_pipeline(ws, cwd, msg, "verify")
                    else:
                        raise RuntimeError("design.bit not found. Run Generate Bitstream first.")
                await run_step(ws, "openFPGALoader", build_flash_args(msg, False), cwd)
                bit_bytes = os.path.getsize(bit_path) if os.path.exists(bit_path) else 0
                await ws.send(json.dumps({"type": "done", "action": "flash", "success": True, "bitstreamBytes": bit_bytes}))
        except Exception as exc:
            await ws.send(json.dumps({"type": "done", "action": action, "success": False, "error": str(exc)}))

async def main():
    async with websockets.serve(handle, "127.0.0.1", 8765):
        print("[MY FPGA STUDIO Bridge] Listening on ws://127.0.0.1:8765")
        await asyncio.Future()

asyncio.run(main())
`;

export interface BridgeDonePayload {
  action: 'verify' | 'synthesis' | 'pnr' | 'bitstream' | 'flash' | 'detect';
  success: boolean;
  bitstreamBytes?: number;
  error?: string;
}

export function connectLocalBridge(
  url: string,
  onStatus: (
    connected: boolean,
    info?: { error?: string; versions?: Record<string, string> }
  ) => void,
  onLog?: (stage: 'yosys' | 'nextpnr' | 'ecppack' | 'openFPGALoader', line: string) => void,
  onDone?: (payload: BridgeDonePayload) => void
): WebSocket | null {
  try {
    const ws = new WebSocket(url);
    const timeout = window.setTimeout(() => {
      if (ws.readyState !== WebSocket.OPEN) {
        ws.close();
        onStatus(false, {
          error: 'No local bridge daemon detected at ws://127.0.0.1:8765 (Standalone Pre-Flight active).',
        });
      }
    }, 1800);

    ws.onopen = () => {
      window.clearTimeout(timeout);
      onStatus(true);
    };

    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data);
        if (data.type === 'hello') {
          onStatus(true, {
            versions: {
              yosys: data.yosys,
              nextpnr: data.nextpnr,
              ecppack: data.ecppack,
              openFPGALoader: data.openFPGALoader,
            },
          });
        } else if (data.type === 'log' && onLog) {
          onLog(data.stage, data.line);
        } else if (data.type === 'done' && onDone) {
          onDone({
            action: data.action || 'verify',
            success: Boolean(data.success),
            bitstreamBytes: typeof data.bitstreamBytes === 'number' ? data.bitstreamBytes : undefined,
            error: data.error,
          });
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      window.clearTimeout(timeout);
      onStatus(false, { error: 'Bridge connection refused at ws://127.0.0.1:8765.' });
    };

    ws.onclose = () => {
      window.clearTimeout(timeout);
      onStatus(false);
    };

    return ws;
  } catch {
    onStatus(false, { error: 'WebSocket blocked or unavailable.' });
    return null;
  }
}
