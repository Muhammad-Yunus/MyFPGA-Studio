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

function probeTool(bin, args) {
  try {
    const out = execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return (out || '').split(/\\r?\\n/).find((l) => l.trim()) || bin;
  } catch (err) {
    const fallback = (err && (err.stdout || err.stderr) ? String(err.stdout || err.stderr) : '').split(/\\r?\\n/)[0];
    return fallback ? fallback.trim() : null;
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

function runStep(ws, stage, cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { cwd, shell: false });
    const emit = (chunk) => {
      for (const line of chunk.toString('utf8').split(/\\r?\\n/)) {
        if (line.trim()) ws.send(JSON.stringify({ type: 'log', stage, line }));
      }
    };
    proc.stdout.on('data', emit);
    proc.stderr.on('data', emit);
    proc.on('error', (err) => reject(new Error(cmd + ' spawn error: ' + err.message)));
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(cmd + ' exited with code ' + code))));
  });
}

async function runVerify(ws, workDir, msg) {
  const ipDir = path.join(workDir, 'ip');
  if (fs.existsSync(ipDir)) fs.rmSync(ipDir, { recursive: true, force: true });
  for (const [fname, content] of Object.entries(msg.files || {})) {
    const full = resolveSafePath(workDir, fname);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, String(content), 'utf8');
  }

  const ipFiles = fs.existsSync(ipDir)
    ? fs.readdirSync(ipDir).filter((f) => f.endsWith('.v')).map((f) => 'ip/' + f)
    : [];
  const pkg = sanitizeId(msg.package || 'CABGA256');
  const speed = String(msg.speedGrade || '6').replace(/[^0-9]/g, '') || '6';
  const freq = Number(msg.freq) || 50;

  await runStep(ws, 'yosys', 'yosys', ['-p', \`read_verilog top.v \${ipFiles.join(' ')}; synth_ecp5 -top top -json design.json\`], workDir);
  await runStep(ws, 'nextpnr', 'nextpnr-ecp5', ['--25k', '--package', pkg, '--speed', speed, '--json', 'design.json', '--lpf', 'colorlight_5a75e.lpf', '--textcfg', 'design.config', '--freq', String(freq)], workDir);
  await runStep(ws, 'ecppack', 'ecppack', ['--compress', '--freq', '62.0', 'design.config', 'design.bit'], workDir);

  const bitPath = path.join(workDir, 'design.bit');
  return fs.existsSync(bitPath) ? fs.statSync(bitPath).size : 0;
}

const wss = new WebSocketServer({ host: '127.0.0.1', port: 8765 });
console.log('[MY FPGA STUDIO Bridge] Listening on ws://127.0.0.1:8765');

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({
    type: 'hello',
    yosys: probeTool('yosys', ['-V']) || 'not found',
    nextpnr: probeTool('nextpnr-ecp5', ['--version']) || 'not found',
    ecppack: probeTool('ecppack', ['--help']) ? 'ecppack' : 'not found',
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
      if (msg.action === 'verify') {
        const bitstreamBytes = await runVerify(ws, workDir, msg);
        ws.send(JSON.stringify({ type: 'done', action: 'verify', success: true, bitstreamBytes }));
      } else if (msg.action === 'flash') {
        const bitPath = path.join(workDir, 'design.bit');
        if (!fs.existsSync(bitPath)) {
          if (msg.files) {
            await runVerify(ws, workDir, msg);
          } else {
            throw new Error('design.bit not found. Run Verify (Yosys) first.');
          }
        }
        const args = ['-b', 'colorlight-5a-75e'];
        if (msg.cable && msg.cable !== 'auto') args.push('-c', sanitizeId(msg.cable));
        if (msg.mode === 'flash') args.push('-f');
        args.push('design.bit');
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

def probe_tool(cmd):
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=3)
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
    proc = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    for line in (proc.stdout + proc.stderr).splitlines():
        if line.strip():
            await ws.send(json.dumps({"type": "log", "stage": stage, "line": line}))
    if proc.returncode != 0:
        raise RuntimeError(f"{cmd[0]} exited with code {proc.returncode}")

async def run_verify(ws, cwd, msg):
    ip_dir = os.path.join(cwd, "ip")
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
    await run_step(ws, "yosys", ["yosys", "-p", f"read_verilog top.v {' '.join(ip_files)}; synth_ecp5 -top top -json design.json"], cwd)
    await run_step(ws, "nextpnr", ["nextpnr-ecp5", "--25k", "--package", pkg, "--speed", speed, "--json", "design.json", "--lpf", "colorlight_5a75e.lpf", "--textcfg", "design.config", "--freq", freq], cwd)
    await run_step(ws, "ecppack", ["ecppack", "--compress", "--freq", "62.0", "design.config", "design.bit"], cwd)
    bit_path = os.path.join(cwd, "design.bit")
    return os.path.getsize(bit_path) if os.path.exists(bit_path) else 0

async def handle(ws):
    await ws.send(json.dumps({
        "type": "hello",
        "yosys": probe_tool(["yosys", "-V"]),
        "nextpnr": probe_tool(["nextpnr-ecp5", "--version"]),
        "openFPGALoader": probe_tool(["openFPGALoader", "--version"]),
    }))
    async for raw in ws:
        msg = json.loads(raw)
        action = msg.get("action") or "verify"
        cwd = os.path.join(WORKSPACE_ROOT, sanitize_id(msg.get("projectId")))
        os.makedirs(cwd, exist_ok=True)
        try:
            if action == "verify":
                bit_bytes = await run_verify(ws, cwd, msg)
                await ws.send(json.dumps({"type": "done", "action": "verify", "success": True, "bitstreamBytes": bit_bytes}))
            elif action == "flash":
                bit_path = os.path.join(cwd, "design.bit")
                if not os.path.exists(bit_path):
                    if msg.get("files"):
                        await run_verify(ws, cwd, msg)
                    else:
                        raise RuntimeError("design.bit not found. Run Verify first.")
                args = ["openFPGALoader", "-b", "colorlight-5a-75e"]
                if msg.get("cable") and msg.get("cable") != "auto":
                    args.extend(["-c", sanitize_id(msg.get("cable"))])
                if msg.get("mode") == "flash":
                    args.append("-f")
                args.append("design.bit")
                await run_step(ws, "openFPGALoader", args, cwd)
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
  action: 'verify' | 'flash';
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
