import 'dotenv/config';
import { execFile, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { promisify } from 'util';
import express, { Express, Request, Response } from 'express';
import { createDatabase } from './src/db/index';
import { createRepository, Ecp5Repository } from './src/db/repository';
import {
  BuildJobRecord,
  DiagnosticHint,
  FpgaProject,
  IpBlockDefinition,
  JtagDetectResult,
  ToolchainDoctorReport,
} from './src/types/fpga';
import { GoogleGenAI } from '@google/genai';
import { parseToolchainLogs, parseVerilogModule, sanitizeVerilogIdentifier } from './src/utils/verilogParser';
import { lintVerilogSource } from './src/utils/verilogLinter';

const execFileAsync = promisify(execFile);
const HOST_WORKSPACE_ROOT = path.resolve(os.tmpdir(), 'ecp5-studio-host-workspaces');
const EXPECTED_ECP5_IDCODE = '0x41111043';

const ALLOWED_CABLE_REGEX = /^[a-zA-Z0-9_-]{1,32}$/;
const ALLOWED_PINS_REGEX = /^\d{1,2}:\d{1,2}:\d{1,2}:\d{1,2}$/;

export interface ToolchainContext {
  ossCadSuiteRoot: string | null;
  foundLocalSuite: boolean;
  binDir: string | null;
  libDir: string | null;
  env: NodeJS.ProcessEnv;
}

function sanitizeSlug(raw: string, fallback = 'project'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned || fallback;
}

function resolveConfinedPath(baseDir: string, relPath: string): string | null {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\0')) return null;
  const resolvedBase = path.resolve(baseDir);
  const target = path.resolve(resolvedBase, normalized);
  if (target === resolvedBase || !target.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return target;
}

export function resolveToolchainContext(cwd = process.cwd()): ToolchainContext {
  const envCopy: NodeJS.ProcessEnv = { ...process.env };
  const candidateRoots = [
    process.env.OSS_CAD_SUITE_ROOT?.trim(),
    path.resolve(cwd, 'tools', 'oss-cad-suite'),
  ].filter((v): v is string => Boolean(v));

  let chosenRoot: string | null = null;
  let binDir: string | null = null;
  let libDir: string | null = null;

  for (const root of candidateRoots) {
    const absRoot = path.resolve(root);
    const candBin = path.join(absRoot, 'bin');
    if (fs.existsSync(candBin) && fs.statSync(candBin).isDirectory()) {
      chosenRoot = absRoot;
      binDir = candBin;
      const candLib = path.join(absRoot, 'lib');
      if (fs.existsSync(candLib) && fs.statSync(candLib).isDirectory()) {
        libDir = candLib;
      }
      break;
    }
  }

  if (chosenRoot && binDir) {
    const prepend = [binDir, libDir].filter((x): x is string => Boolean(x));
    const currentPath = envCopy.PATH || envCopy.Path || '';
    const mergedPath = [...prepend, currentPath].filter(Boolean).join(path.delimiter);
    envCopy.PATH = mergedPath;
    if (process.platform === 'win32') {
      envCopy.Path = mergedPath;
    }
    envCopy.YOSYSHQ_ROOT = envCopy.YOSYSHQ_ROOT || chosenRoot;

    const pyCandidates = [
      path.join(chosenRoot, 'bin', process.platform === 'win32' ? 'python3.exe' : 'python3'),
      path.join(chosenRoot, 'bin', process.platform === 'win32' ? 'python.exe' : 'python'),
    ];
    if (!envCopy.PYTHON_EXECUTABLE) {
      const py = pyCandidates.find((p) => fs.existsSync(p));
      if (py) envCopy.PYTHON_EXECUTABLE = py;
    }

    if (!envCopy.OPENFPGALOADER_SOJ_DIR) {
      const sojCandidates = [
        path.join(chosenRoot, 'share', 'openFPGALoader'),
        path.join(chosenRoot, 'lib', 'openFPGALoader'),
      ];
      const soj = sojCandidates.find((p) => fs.existsSync(p));
      if (soj) envCopy.OPENFPGALOADER_SOJ_DIR = soj;
    }
  }

  return {
    ossCadSuiteRoot: chosenRoot,
    foundLocalSuite: Boolean(chosenRoot && binDir),
    binDir,
    libDir,
    env: envCopy,
  };
}

export function resolveToolBinary(
  name: string,
  ctx: ToolchainContext
): { binPath: string; resolvedFromSuite: boolean } {
  if (ctx.binDir) {
    const candidates =
      process.platform === 'win32'
        ? [`${name}.exe`, `${name}.cmd`, `${name}.bat`, name]
        : [name];
    for (const fname of candidates) {
      const full = path.join(ctx.binDir, fname);
      if (fs.existsSync(full)) {
        return { binPath: full, resolvedFromSuite: true };
      }
    }
  }
  return { binPath: name, resolvedFromSuite: false };
}

function buildSpawnInvocation(
  binPath: string,
  args: string[]
): { command: string; commandArgs: string[] } {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(binPath)) {
    return {
      command: 'cmd.exe',
      commandArgs: ['/d', '/s', '/c', binPath, ...args],
    };
  }
  return {
    command: binPath,
    commandArgs: args,
  };
}

async function probeBinaryVersion(
  name: string,
  args: string[],
  ctx: ToolchainContext
): Promise<{ version: string | null; binPath: string; error?: string }> {
  const { binPath } = resolveToolBinary(name, ctx);
  const { command, commandArgs } = buildSpawnInvocation(binPath, args);
  try {
    const { stdout, stderr } = await execFileAsync(command, commandArgs, {
      timeout: 4000,
      env: ctx.env,
    });
    const combined = [stdout, stderr].filter(Boolean).join('\n');
    const firstLine = combined.split(/\r?\n/).find((l) => l.trim().length > 0);
    return {
      version: firstLine?.trim() || path.basename(binPath),
      binPath,
    };
  } catch (err) {
    const e = err as { message?: string; stdout?: string; stderr?: string };
    const out = [e?.stdout, e?.stderr].filter(Boolean).join('\n').trim();
    const firstOut = out.split(/\r?\n/).find((l) => l.trim().length > 0);
    // Some older builds exit cleanly or write version on stderr even with non-zero code on certain flags
    return {
      version: null,
      binPath,
      error: firstOut || e?.message || `Failed to run ${binPath}`,
    };
  }
}

async function runHostCommand(
  name: string,
  args: string[],
  cwd: string,
  ctx: ToolchainContext,
  timeoutMs = 120000,
  onLine?: (line: string) => void
): Promise<{ code: number; lines: string[]; binPath: string }> {
  const { binPath } = resolveToolBinary(name, ctx);
  const { command, commandArgs } = buildSpawnInvocation(binPath, args);

  return new Promise((resolve) => {
    const lines: string[] = [];
    let settled = false;
    let timedOut = false;
    let stdoutRem = '';
    let stderrRem = '';

    const emitLine = (raw: string) => {
      const cleaned = raw.trimEnd();
      if (cleaned.trim().length > 0) {
        lines.push(cleaned);
        onLine?.(cleaned);
      }
    };

    const proc = spawn(command, commandArgs, {
      cwd,
      env: ctx.env,
      shell: false,
    });

    const timer = setTimeout(() => {
      timedOut = true;
      emitLine(`[ERROR] Command timed out after ${Math.round(timeoutMs / 1000)}s: ${binPath} (cwd=${cwd})`);
      try {
        proc.kill();
      } catch {
        // Ignore kill error
      }
    }, timeoutMs);

    const pushChunk = (chunk: Buffer, streamName: 'stdout' | 'stderr') => {
      const prev = streamName === 'stdout' ? stdoutRem : stderrRem;
      const combined = prev + chunk.toString('utf8');
      // Split on CRLF, LF, or standalone CR progress updates so openFPGALoader/yosys stream live
      const parts = combined.split(/\r\n|\n|\r/);
      const tail = parts.pop() ?? '';
      if (streamName === 'stdout') stdoutRem = tail;
      else stderrRem = tail;
      for (let i = 0; i < parts.length; i++) {
        emitLine(parts[i]);
      }
      // If a long progress bar line stays in tail without newline (e.g. openFPGALoader), wait for next delimiter
    };

    proc.stdout.on('data', (chunk: Buffer) => pushChunk(chunk, 'stdout'));
    proc.stderr.on('data', (chunk: Buffer) => pushChunk(chunk, 'stderr'));
    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      emitLine(`[ERROR] Failed to spawn ${binPath} (cwd=${cwd}): ${err.message}`);
      resolve({ code: 1, lines, binPath });
    });
    proc.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (stdoutRem.trim().length > 0) {
        emitLine(stdoutRem);
        stdoutRem = '';
      }
      if (stderrRem.trim().length > 0) {
        emitLine(stderrRem);
        stderrRem = '';
      }
      const exitCode = timedOut ? 124 : code ?? 1;
      if (exitCode !== 0 && lines.length === 0) {
        emitLine(
          `[ERROR] ${name} exited silently with code ${exitCode} (${binPath}, cwd=${cwd}). Verify DLL/shared-library PATH includes bin and lib folders.`
        );
      }
      resolve({ code: exitCode, lines, binPath });
    });
  });
}

function shouldStreamNdjson(req: Request, bodyStreamFlag?: unknown): boolean {
  if (bodyStreamFlag === true) return true;
  const accept = String(req.headers.accept || '');
  return accept.includes('application/x-ndjson');
}

function beginNdjsonStream(res: Response) {
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('Connection', 'keep-alive');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }
  const writeEvent = (event: Record<string, unknown>) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`${JSON.stringify(event)}\n`);
  };
  const endWithDone = (payload: Record<string, unknown>) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`${JSON.stringify({ type: 'done', payload })}\n`);
    res.end();
  };
  return { writeEvent, endWithDone };
}

export interface FlashCommandInput {
  mode?: 'sram' | 'flash';
  cable?: string;
  freqHz?: number;
  pins?: string;
  cableIndex?: number | null;
  icestudioCompat?: boolean;
  detectOnly?: boolean;
  bitFile?: string;
  boardsSupport: { colorlight5a75e: boolean; colorlight: boolean };
}

export function validateFlashOptionsInput(body: {
  mode?: unknown;
  cable?: unknown;
  freqHz?: unknown;
  pins?: unknown;
  cableIndex?: unknown;
  icestudioCompat?: unknown;
}): {
  valid: boolean;
  error?: string;
  mode: 'sram' | 'flash';
  cable: string;
  freqHz?: number;
  pins?: string;
  cableIndex?: number;
  icestudioCompat: boolean;
} {
  const mode = body.mode === 'flash' ? 'flash' : 'sram';
  const cableRaw = typeof body.cable === 'string' && body.cable.trim() ? body.cable.trim() : 'auto';
  if (cableRaw !== 'auto' && !ALLOWED_CABLE_REGEX.test(cableRaw)) {
    return {
      valid: false,
      error: `Invalid JTAG cable name '${cableRaw}'.`,
      mode,
      cable: 'auto',
      icestudioCompat: false,
    };
  }

  let freqHz: number | undefined;
  if (body.freqHz !== undefined && body.freqHz !== null && body.freqHz !== '') {
    const parsedFreq = Number(body.freqHz);
    if (!Number.isFinite(parsedFreq) || parsedFreq < 1000 || parsedFreq > 30000000) {
      return {
        valid: false,
        error: `Invalid JTAG frequency '${String(body.freqHz)}'. Expected integer Hz between 1000 and 30000000.`,
        mode,
        cable: cableRaw,
        icestudioCompat: false,
      };
    }
    freqHz = Math.round(parsedFreq);
  }

  let pins: string | undefined;
  if (typeof body.pins === 'string' && body.pins.trim()) {
    const trimmedPins = body.pins.trim();
    if (!ALLOWED_PINS_REGEX.test(trimmedPins)) {
      return {
        valid: false,
        error: `Invalid --pins format '${trimmedPins}'. Expected TDI:TDO:TCK:TMS (e.g. 1:2:0:3).`,
        mode,
        cable: cableRaw,
        icestudioCompat: false,
      };
    }
    pins = trimmedPins;
  }

  let cableIndex: number | undefined;
  if (body.cableIndex !== undefined && body.cableIndex !== null && body.cableIndex !== '') {
    const parsedIdx = Number(body.cableIndex);
    if (!Number.isInteger(parsedIdx) || parsedIdx < 0 || parsedIdx > 15) {
      return {
        valid: false,
        error: `Invalid cableIndex '${String(body.cableIndex)}'. Expected integer 0..15.`,
        mode,
        cable: cableRaw,
        icestudioCompat: false,
      };
    }
    cableIndex = parsedIdx;
  }

  return {
    valid: true,
    mode,
    cable: cableRaw,
    freqHz,
    pins,
    cableIndex,
    icestudioCompat: Boolean(body.icestudioCompat),
  };
}

export function buildColorlightFlashArgs(opts: FlashCommandInput): {
  args: string[];
  commandPreview: string;
} {
  const args: string[] = [];

  if (opts.icestudioCompat) {
    // Mirrors Icestudio / apio ColorLight-5A-75E upload profile
    const compatCable = opts.cable && opts.cable !== 'auto' ? opts.cable : 'ft2232';
    args.push('-c', compatCable, '--fpga-part', 'LFE5U-25F-6BG256C');
  } else if (opts.cable && opts.cable !== 'auto') {
    args.push('-c', opts.cable, '--fpga-part', 'LFE5U-25F-6BG256C');
  } else if (opts.boardsSupport.colorlight5a75e) {
    args.push('-b', 'colorlight-5a-75e');
  } else if (opts.boardsSupport.colorlight) {
    args.push('-b', 'colorlight');
  } else {
    args.push('-c', 'ft2232', '--fpga-part', 'LFE5U-25F-6BG256C');
  }

  if (opts.pins) {
    args.push('--pins', opts.pins);
  }
  if (typeof opts.freqHz === 'number') {
    args.push('--freq', String(opts.freqHz));
  } else if (opts.detectOnly || opts.icestudioCompat) {
    args.push('--freq', '100000');
  }
  if (typeof opts.cableIndex === 'number') {
    args.push('--cable-index', String(opts.cableIndex));
  }

  if (opts.detectOnly) {
    args.push('--detect', '--verbose-level', '2');
  } else {
    if (opts.mode === 'flash') {
      args.push('-f');
    }
    args.push(opts.bitFile || 'design.bit');
  }

  return {
    args,
    commandPreview: `openFPGALoader ${args.join(' ')}`,
  };
}

export function classifyOpenFpgaLoaderOutput(lines: string[]): {
  status: JtagDetectResult['status'];
  idcodes: string[];
  hints: DiagnosticHint[];
} {
  const text = lines.join('\n');
  const lower = text.toLowerCase();
  const hints: DiagnosticHint[] = [];

  const idcodeMatches = Array.from(text.matchAll(/idcode\s*[:=]?\s*(0x[0-9a-fA-F]+)/gi)).map((m) =>
    m[1].toLowerCase()
  );
  const uniqueIdcodes = Array.from(new Set(idcodeMatches));

  if (
    lower.includes('unable to claim usb device') ||
    lower.includes('device or resource busy') ||
    lower.includes('access denied')
  ) {
    hints.push({
      code: 'device_busy',
      severity: 'error',
      title: 'USB JTAG Device Busy / Claimed',
      detail:
        'Another process holds FT2232H interface 0 (e.g. Icestudio, another openFPGALoader instance, or serial monitor). Close Icestudio and replug USB before retrying.',
    });
  }

  if (
    lower.includes('libusb') ||
    lower.includes('ftdibus') ||
    lower.includes('failed to open ftdi') ||
    lower.includes('usb_open') ||
    lower.includes('driver')
  ) {
    hints.push({
      code: 'driver_mismatch',
      severity: 'error',
      title: 'FT2232H USB Driver Mismatch',
      detail:
        'Ensure FT2232H Interface 0 is bound to libusbK or WinUSB (using Zadig, matching Icestudio drivers.js), not FTDIBUS.',
    });
  }

  if (lower.includes('tdo is stuck at 0') || lower.includes('tdo stuck at 0')) {
    hints.push({
      code: 'tdo_stuck_0',
      severity: 'error',
      title: 'JTAG TDO Stuck at 0',
      detail:
        'Confirm Colorlight 5A-75E has external 5V barrel/terminal power (USB alone does not power the board), FT2232H VIO jumper is 3.3V, common GND is connected, JTAG pins (TCK=J27, TDI=J32, TDO=J30, TMS=J31) are correct, TDO has a 1k–10k pull-up to 3.3V, wires are short, and try --freq 100000.',
    });
  }

  if (lower.includes('board') && (lower.includes('not found') || lower.includes('unknown'))) {
    hints.push({
      code: 'board_missing',
      severity: 'warning',
      title: 'Board Profile Not Present in openFPGALoader',
      detail:
        "This openFPGALoader build lacks 'colorlight-5a-75e'. Switch cable to ft2232 or enable Icestudio-Compatible Mode (-c ft2232 --fpga-part LFE5U-25F-6BG256C).",
    });
  }

  const hasExpectedEcp5 = uniqueIdcodes.includes(EXPECTED_ECP5_IDCODE);
  const hasCorruptIdcode = uniqueIdcodes.some(
    (c) => c !== EXPECTED_ECP5_IDCODE && c !== '0x00000000' && c !== '0xffffffff'
  );

  if (hasCorruptIdcode && !hasExpectedEcp5) {
    hints.push({
      code: 'wrong_idcode',
      severity: 'error',
      title: `Unexpected JTAG IDCODE (${uniqueIdcodes.join(', ')})`,
      detail: `Expected ${EXPECTED_ECP5_IDCODE} (Lattice LFE5U-25F). Lower JTAG clock (--freq 100000 Hz), shorten jumper wires, verify 3.3V VIO + common GND, and power-cycle the 5V supply.`,
    });
  } else if (
    lower.includes('no device found') ||
    lower.includes('found 0 device') ||
    lower.includes('empty') ||
    (uniqueIdcodes.length === 0 && hints.length === 0)
  ) {
    if (hints.length === 0) {
      hints.push({
        code: 'jtag_not_detected',
        severity: 'error',
        title: 'No JTAG Chain / ECP5 Detected',
        detail:
          'Verify external 5V power LED on Colorlight 5A-75E, 3.3V VIO jumper on FT2232H, shared GND, and TCK/TDI/TDO/TMS wiring (J27/J32/J30/J31).',
      });
    }
  }

  let status: JtagDetectResult['status'] = 'not_detected';
  if (hasExpectedEcp5) {
    status = 'detected_ecp5';
    hints.unshift({
      code: 'detected_ecp5',
      severity: 'info',
      title: `Lattice LFE5U-25F Detected (${EXPECTED_ECP5_IDCODE})`,
      detail: 'JTAG chain verified healthy. Ready to flash bitstream to SRAM or SPI Flash.',
    });
  } else if (hints.some((h) => h.code === 'device_busy')) {
    status = 'device_busy';
  } else if (hints.some((h) => h.code === 'driver_mismatch')) {
    status = 'driver_mismatch';
  } else if (hints.some((h) => h.code === 'tdo_stuck_0')) {
    status = 'tdo_stuck_0';
  } else if (hasCorruptIdcode) {
    status = 'wrong_idcode';
  }

  return { status, idcodes: uniqueIdcodes, hints };
}

async function probeBoardsAndUsb(ctx: ToolchainContext): Promise<{
  boardsSupport: ToolchainDoctorReport['boardsSupport'];
  scanUsbLines: string[];
  ftdiMode: ToolchainDoctorReport['ftdiMode'];
  loaderVersion: string | null;
  loaderBinPath: string;
}> {
  const loaderProbe = await probeBinaryVersion('openFPGALoader', ['--version'], ctx);
  if (!loaderProbe.version) {
    return {
      boardsSupport: { colorlight5a75e: false, colorlight: false, fallbackMode: true },
      scanUsbLines: [],
      ftdiMode: 'unavailable',
      loaderVersion: null,
      loaderBinPath: loaderProbe.binPath,
    };
  }

  const [boardsCmd, scanCmd] = await Promise.all([
    runHostCommand('openFPGALoader', ['--list-boards'], process.cwd(), ctx, 6000),
    runHostCommand('openFPGALoader', ['--scan-usb'], process.cwd(), ctx, 6000),
  ]);

  const boardsText = boardsCmd.lines.join('\n').toLowerCase();
  const colorlight5a75e = /\bcolorlight-5a-75e\b/.test(boardsText);
  const colorlight = /\bcolorlight\b/.test(boardsText);

  const scanText = scanCmd.lines.join('\n').toLowerCase();
  let ftdiMode: ToolchainDoctorReport['ftdiMode'] = 'not-detected';
  if (scanText.includes('ftdi') || scanText.includes('0x0403') || scanText.includes('6010') || scanText.includes('2232')) {
    ftdiMode = scanText.includes('libusbk') || scanText.includes('winusb') || process.platform !== 'win32'
      ? 'libusbK-ready'
      : 'usb-detected';
  }

  return {
    boardsSupport: {
      colorlight5a75e,
      colorlight,
      fallbackMode: !colorlight5a75e && !colorlight,
    },
    scanUsbLines: scanCmd.lines,
    ftdiMode,
    loaderVersion: loaderProbe.version,
    loaderBinPath: loaderProbe.binPath,
  };
}

async function buildToolchainDoctorReport(): Promise<ToolchainDoctorReport> {
  const ctx = resolveToolchainContext();
  const [yosysProbe, nextpnrProbe, ecppackProbe, loaderProbe] = await Promise.all([
    probeBinaryVersion('yosys', ['-V'], ctx),
    probeBinaryVersion('nextpnr-ecp5', ['--version'], ctx),
    probeBinaryVersion('ecppack', ['--version'], ctx),
    probeBinaryVersion('openFPGALoader', ['--version'], ctx),
  ]);

  const usbAndBoards = loaderProbe.version
    ? await probeBoardsAndUsb(ctx)
    : {
        boardsSupport: { colorlight5a75e: false, colorlight: false, fallbackMode: true },
        scanUsbLines: [],
        ftdiMode: 'unavailable' as const,
        loaderVersion: null,
        loaderBinPath: loaderProbe.binPath,
      };

  const available = Boolean(yosysProbe.version && nextpnrProbe.version && ecppackProbe.version);
  const hints: DiagnosticHint[] = [];

  if (!available) {
    hints.push({
      code: 'toolchain_missing',
      severity: 'warning',
      title: 'Host OSS CAD Suite Binaries Not Found',
      detail: `Checked ${ctx.ossCadSuiteRoot || './tools/oss-cad-suite/bin'} and PATH. Place OSS CAD Suite in ./tools/oss-cad-suite or connect Local Bridge (ws://127.0.0.1:8765).`,
    });
  }

  if (loaderProbe.version && usbAndBoards.ftdiMode === 'not-detected') {
    hints.push({
      code: 'jtag_not_detected',
      severity: 'info',
      title: 'No USB-JTAG Adapter Seen in --scan-usb',
      detail:
        'Connect your FT2232H / FTDI programmer. On Windows, bind FT2232H Interface 0 to libusbK/WinUSB with Zadig.',
    });
  } else if (usbAndBoards.boardsSupport.fallbackMode && loaderProbe.version) {
    hints.push({
      code: 'board_missing',
      severity: 'info',
      title: 'Generic ECP5 JTAG Fallback Active',
      detail: "openFPGALoader will use '-c ft2232 --fpga-part LFE5U-25F-6BG256C'.",
    });
  }

  return {
    available,
    ossCadSuiteRoot: ctx.ossCadSuiteRoot,
    foundLocalSuite: ctx.foundLocalSuite,
    resolvedPaths: {
      yosys: yosysProbe.version ? yosysProbe.binPath : null,
      nextpnr: nextpnrProbe.version ? nextpnrProbe.binPath : null,
      ecppack: ecppackProbe.version ? ecppackProbe.binPath : null,
      openFPGALoader: loaderProbe.version ? loaderProbe.binPath : null,
    },
    versions: {
      ...(yosysProbe.version ? { yosys: yosysProbe.version } : {}),
      ...(nextpnrProbe.version ? { nextpnr: nextpnrProbe.version } : {}),
      ...(ecppackProbe.version ? { ecppack: ecppackProbe.version } : {}),
      ...(loaderProbe.version ? { openFPGALoader: loaderProbe.version } : {}),
    },
    boardsSupport: usbAndBoards.boardsSupport,
    scanUsbLines: usbAndBoards.scanUsbLines,
    ftdiMode: usbAndBoards.ftdiMode,
    hints,
  };
}

export function createApp(repo: Ecp5Repository): Express {
  const app = express();
  app.use(express.json({ limit: '50mb' }));
  app.use((err: { type?: string; status?: number; message?: string }, _req: Request, res: Response, next: express.NextFunction) => {
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      res.status(413).json({
        error: 'Request payload exceeded 50MB limit. Large Icestudio dependencies are deduplicated automatically; retry saving or reduce embedded assets.',
      });
      return;
    }
    next(err);
  });

  repo.ensureSeeded();

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, db: 'sqlite+drizzle' });
  });

  // ---------------------------------------------------------------------------
  // Projects CRUD
  // ---------------------------------------------------------------------------
  app.get('/api/projects', (_req: Request, res: Response) => {
    try {
      const projects = repo.listProjects();
      const activeProjectId = repo.getWorkspaceSetting('active_project_id') || projects[0]?.id || null;
      res.json({ projects, activeProjectId });
    } catch {
      res.status(500).json({ error: 'Failed to load FPGA projects from SQLite.' });
    }
  });

  app.post('/api/projects', (req: Request, res: Response) => {
    try {
      const proj = req.body as Partial<FpgaProject>;
      if (!proj || typeof proj.id !== 'string' || typeof proj.name !== 'string') {
        res.status(400).json({ error: 'Missing required project id or name.' });
        return;
      }
      if (!Array.isArray(proj.nodes) || !Array.isArray(proj.wires) || !Array.isArray(proj.pins)) {
        res.status(400).json({ error: 'Project must contain nodes, wires, and pins arrays.' });
        return;
      }
      const saved = repo.upsertProject(proj as FpgaProject);
      repo.setWorkspaceSetting('active_project_id', saved.id);
      res.status(201).json({ project: saved });
    } catch {
      res.status(500).json({ error: 'Failed to save project to SQLite.' });
    }
  });

  app.put('/api/projects/:id', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const body = req.body as Partial<FpgaProject>;
      if (!body || typeof body.name !== 'string' || !Array.isArray(body.nodes)) {
        res.status(400).json({ error: 'Invalid project payload.' });
        return;
      }
      const saved = repo.upsertProject({ ...(body as FpgaProject), id });
      res.json({ project: saved });
    } catch {
      res.status(500).json({ error: 'Failed to update project in SQLite.' });
    }
  });

  app.delete('/api/projects/:id', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const all = repo.listProjects();
      if (all.length <= 1) {
        res.status(400).json({ error: 'Cannot delete the last remaining workspace project.' });
        return;
      }
      const deleted = repo.deleteProject(id);
      if (!deleted) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const activeId = repo.getWorkspaceSetting('active_project_id');
      let nextActiveId = activeId;
      if (activeId === id) {
        const remaining = repo.listProjects();
        nextActiveId = remaining[0]?.id || null;
        if (nextActiveId) repo.setWorkspaceSetting('active_project_id', nextActiveId);
      }
      res.json({ deleted: true, activeProjectId: nextActiveId });
    } catch {
      res.status(500).json({ error: 'Failed to delete project from SQLite.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Workspace Settings (Active Project)
  // ---------------------------------------------------------------------------
  app.get('/api/settings/active-project', (_req: Request, res: Response) => {
    const activeProjectId = repo.getWorkspaceSetting('active_project_id');
    res.json({ activeProjectId });
  });

  app.put('/api/settings/active-project', (req: Request, res: Response) => {
    const { activeProjectId } = (req.body || {}) as { activeProjectId?: string };
    if (!activeProjectId || typeof activeProjectId !== 'string') {
      res.status(400).json({ error: 'activeProjectId is required.' });
      return;
    }
    repo.setWorkspaceSetting('active_project_id', activeProjectId);
    res.json({ activeProjectId });
  });

  // ---------------------------------------------------------------------------
  // Custom IP Blocks CRUD
  // ---------------------------------------------------------------------------
  app.get('/api/ip-blocks', (_req: Request, res: Response) => {
    try {
      const ipBlocks = repo.listCustomIpBlocks();
      res.json({ ipBlocks });
    } catch {
      res.status(500).json({ error: 'Failed to load custom IP blocks from SQLite.' });
    }
  });

  app.post('/api/ip-blocks', (req: Request, res: Response) => {
    try {
      const body = req.body as Partial<IpBlockDefinition>;
      if (!body || typeof body.verilogModule !== 'string' || !body.verilogModule.trim()) {
        res.status(400).json({ error: 'verilogModule source code is required.' });
        return;
      }
      const parsed = parseVerilogModule(body.verilogModule);
      if (parsed.errors.length > 0 || !parsed.moduleName) {
        res.status(400).json({
          error: parsed.errors[0] || 'Invalid Verilog-2001 module declaration.',
          diagnostics: parsed.errors,
        });
        return;
      }

      const id = sanitizeVerilogIdentifier(body.id || parsed.moduleName, 'custom_ip');
      const block: IpBlockDefinition = {
        id,
        name: body.name?.trim() || parsed.moduleName,
        title: body.title?.trim() || parsed.moduleName,
        subtitle: body.subtitle?.trim() || `Custom Verilog-2001 IP (${parsed.ports.length} ports)`,
        category: body.category || 'display-io',
        colorTheme: body.colorTheme || 'teal',
        symbolKey: body.symbolKey || 'chip_logic',
        description: body.description?.trim() || `User-created Verilog-2001 module '${parsed.moduleName}'`,
        ports: Array.isArray(body.ports) && body.ports.length > 0 ? body.ports : parsed.ports,
        parameters: Array.isArray(body.parameters) ? body.parameters : parsed.parameters,
        resources: body.resources || { luts: 24, ebrs: 0, plls: 0, dsps: 0 },
        verilogModule: body.verilogModule,
        outputOnlyBuffer: Boolean(body.outputOnlyBuffer),
        isCustom: true,
      };

      const saved = repo.upsertCustomIpBlock(block);
      res.status(201).json({ ipBlock: saved });
    } catch {
      res.status(500).json({ error: 'Failed to store custom IP block in SQLite.' });
    }
  });

  app.put('/api/ip-blocks/:id', (req: Request, res: Response) => {
    try {
      const id = sanitizeVerilogIdentifier(String(req.params.id), 'custom_ip');
      const body = req.body as Partial<IpBlockDefinition>;
      if (!body || typeof body.verilogModule !== 'string' || !body.verilogModule.trim()) {
        res.status(400).json({ error: 'verilogModule source code is required.' });
        return;
      }
      const parsed = parseVerilogModule(body.verilogModule);
      if (parsed.errors.length > 0 || !parsed.moduleName) {
        res.status(400).json({
          error: parsed.errors[0] || 'Invalid Verilog-2001 module declaration.',
          diagnostics: parsed.errors,
        });
        return;
      }

      const block: IpBlockDefinition = {
        id,
        name: body.name?.trim() || parsed.moduleName,
        title: body.title?.trim() || parsed.moduleName,
        subtitle: body.subtitle?.trim() || `Custom Verilog-2001 IP (${parsed.ports.length} ports)`,
        category: body.category || 'display-io',
        colorTheme: body.colorTheme || 'teal',
        symbolKey: body.symbolKey || 'chip_logic',
        description: body.description?.trim() || `User-created Verilog-2001 module '${parsed.moduleName}'`,
        ports: Array.isArray(body.ports) && body.ports.length > 0 ? body.ports : parsed.ports,
        parameters: Array.isArray(body.parameters) ? body.parameters : parsed.parameters,
        resources: body.resources || { luts: 24, ebrs: 0, plls: 0, dsps: 0 },
        verilogModule: body.verilogModule,
        outputOnlyBuffer: Boolean(body.outputOnlyBuffer),
        isCustom: true,
      };

      const saved = repo.upsertCustomIpBlock(block);
      res.json({ ipBlock: saved });
    } catch {
      res.status(500).json({ error: 'Failed to update custom IP block in SQLite.' });
    }
  });

  app.delete('/api/ip-blocks/:id', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const deleted = repo.deleteCustomIpBlock(id);
    if (!deleted) {
      res.status(404).json({ error: 'Custom IP block not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // ---------------------------------------------------------------------------
  // Build Jobs History
  // ---------------------------------------------------------------------------
  app.get('/api/projects/:id/builds', (req: Request, res: Response) => {
    const projectId = String(req.params.id);
    const builds = repo.listBuildJobs(projectId, 25);
    res.json({ builds });
  });

  app.post('/api/projects/:id/builds', (req: Request, res: Response) => {
    try {
      const projectId = String(req.params.id);
      const proj = repo.getProjectById(projectId);
      if (!proj) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const body = (req.body || {}) as Partial<BuildJobRecord>;
      const job: BuildJobRecord = {
        id: body.id || `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        projectId,
        action: body.action || 'preflight',
        runner: body.runner || 'preflight',
        status: body.status || 'success',
        targetFreqMhz: Number(body.targetFreqMhz ?? proj.buildReport.targetFreqMhz ?? 50),
        achievedFreqMhz: body.achievedFreqMhz ?? null,
        lutsUsed: body.lutsUsed ?? null,
        ebrUsed: body.ebrUsed ?? null,
        pllUsed: body.pllUsed ?? null,
        wnsNs: body.wnsNs ?? null,
        tnsNs: body.tnsNs ?? null,
        bitstreamBytes: body.bitstreamBytes ?? null,
        logs: body.logs || { yosys: [], nextpnr: [], ecppack: [], openFPGALoader: [] },
        createdAt: body.createdAt || new Date().toISOString(),
      };
      const saved = repo.insertBuildJob(job);
      res.status(201).json({ build: saved });
    } catch {
      res.status(500).json({ error: 'Failed to record build job in SQLite.' });
    }
  });

  // ---------------------------------------------------------------------------
  // Host Toolchain Probe, Doctor, JTAG Detect & Execution
  // ---------------------------------------------------------------------------
  app.get('/api/toolchain/status', async (_req: Request, res: Response) => {
    const doctor = await buildToolchainDoctorReport();
    res.json({
      available: doctor.available,
      versions: doctor.versions,
      doctor,
    });
  });

  app.get('/api/toolchain/doctor', async (_req: Request, res: Response) => {
    const doctor = await buildToolchainDoctorReport();
    res.json(doctor);
  });

  app.post('/api/toolchain/detect', async (req: Request, res: Response) => {
    const ctx = resolveToolchainContext();
    const loaderProbe = await probeBinaryVersion('openFPGALoader', ['--version'], ctx);
    if (!loaderProbe.version) {
      res.status(503).json({
        success: false,
        status: 'toolchain_missing',
        idcodes: [],
        expectedIdcode: EXPECTED_ECP5_IDCODE,
        deviceCount: 0,
        command: `${loaderProbe.binPath} --detect`,
        logs: [
          `[ERROR] openFPGALoader not found at '${loaderProbe.binPath}' (cwd=${process.cwd()}).`,
        ],
        hints: [
          {
            code: 'toolchain_missing',
            severity: 'error',
            title: 'openFPGALoader Missing on Host',
            detail:
              'Install OSS CAD Suite under ./tools/oss-cad-suite or connect Local Bridge on ws://127.0.0.1:8765.',
          },
        ],
      } satisfies JtagDetectResult);
      return;
    }

    const opts = validateFlashOptionsInput((req.body || {}) as Record<string, unknown>);
    if (!opts.valid) {
      res.status(400).json({ error: opts.error });
      return;
    }

    const usbAndBoards = await probeBoardsAndUsb(ctx);
    const { args, commandPreview } = buildColorlightFlashArgs({
      cable: opts.cable,
      freqHz: opts.freqHz ?? 100000,
      pins: opts.pins,
      cableIndex: opts.cableIndex,
      icestudioCompat: opts.icestudioCompat,
      detectOnly: true,
      boardsSupport: usbAndBoards.boardsSupport,
    });

    const detectRes = await runHostCommand('openFPGALoader', args, process.cwd(), ctx, 12000);
    const classified = classifyOpenFpgaLoaderOutput(detectRes.lines);
    const success = detectRes.code === 0 && classified.status === 'detected_ecp5';

    const result: JtagDetectResult = {
      success,
      status: classified.status,
      idcodes: classified.idcodes,
      expectedIdcode: EXPECTED_ECP5_IDCODE,
      deviceCount: classified.idcodes.filter((c) => c !== '0x00000000' && c !== '0xffffffff').length,
      command: commandPreview,
      logs: [`[CMD] ${detectRes.binPath} ${args.join(' ')} (cwd=${process.cwd()})`, ...detectRes.lines],
      hints: classified.hints,
    };
    res.json(result);
  });

  app.post('/api/toolchain/verify', async (req: Request, res: Response) => {
    const ctx = resolveToolchainContext();
    const [yosysProbe, nextpnrProbe, ecppackProbe] = await Promise.all([
      probeBinaryVersion('yosys', ['-V'], ctx),
      probeBinaryVersion('nextpnr-ecp5', ['--version'], ctx),
      probeBinaryVersion('ecppack', ['--version'], ctx),
    ]);
    if (!yosysProbe.version || !nextpnrProbe.version || !ecppackProbe.version) {
      const missingDetails = [
        !yosysProbe.version ? `yosys (${yosysProbe.binPath}: ${yosysProbe.error || 'missing'})` : null,
        !nextpnrProbe.version ? `nextpnr-ecp5 (${nextpnrProbe.binPath}: ${nextpnrProbe.error || 'missing'})` : null,
        !ecppackProbe.version ? `ecppack (${ecppackProbe.binPath}: ${ecppackProbe.error || 'missing'})` : null,
      ]
        .filter(Boolean)
        .join('; ');
      res.status(503).json({
        error: `Host binaries not ready in cwd=${process.cwd()}: ${missingDetails}. Connect Local Bridge (ws://127.0.0.1:8765) or place OSS CAD Suite in ./tools/oss-cad-suite.`,
        hints: [
          {
            code: 'toolchain_missing',
            severity: 'error',
            title: 'Toolchain Binaries Unavailable',
            detail: missingDetails,
          },
        ],
      });
      return;
    }

    const { projectId, freq, pkg, speedGrade, files, ephemeral } = (req.body || {}) as {
      projectId?: string;
      freq?: number;
      pkg?: string;
      speedGrade?: string;
      files?: Record<string, string>;
      ephemeral?: boolean;
    };

    if (!projectId || typeof projectId !== 'string' || !files || typeof files['top.v'] !== 'string') {
      res.status(400).json({ error: 'projectId and files bundle (including top.v) are required.' });
      return;
    }

    const isEphemeral = Boolean(ephemeral);
    if (!isEphemeral && !repo.getProjectById(projectId)) {
      res.status(404).json({
        error: `Project '${projectId}' was not found in SQLite. Save project first or pass ephemeral: true.`,
      });
      return;
    }

    const safeProjId = sanitizeSlug(projectId, 'proj');
    const workDir = path.join(HOST_WORKSPACE_ROOT, safeProjId);
    fs.mkdirSync(workDir, { recursive: true });
    const ipDir = path.join(workDir, 'ip');
    if (fs.existsSync(ipDir)) fs.rmSync(ipDir, { recursive: true, force: true });

    for (const [rel, content] of Object.entries(files)) {
      if (typeof content !== 'string') continue;
      const target = resolveConfinedPath(workDir, rel);
      if (!target) {
        res.status(400).json({ error: `Invalid file path '${rel}'.` });
        return;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, 'utf8');
    }

    const ipFiles = fs.existsSync(ipDir)
      ? fs
          .readdirSync(ipDir)
          .filter((f) => f.endsWith('.v'))
          .map((f) => `ip/${f}`)
      : [];
    const targetFreqRaw = Number(freq);
    const targetFreq = Number.isFinite(targetFreqRaw) && targetFreqRaw >= 1 && targetFreqRaw <= 400 ? targetFreqRaw : 50;
    const safePkg = /^[A-Za-z0-9_-]{1,24}$/.test(pkg || '') ? String(pkg) : 'CABGA256';
    const safeSpeed = String(speedGrade || '6').replace(/[^0-9]/g, '') || '6';

    const yosysRes = await runHostCommand(
      'yosys',
      ['-p', `read_verilog top.v ${ipFiles.join(' ')}; synth_ecp5 -top top -json design.json`],
      workDir,
      ctx
    );
    let nextpnrLines: string[] = [];
    let ecppackLines: string[] = [];
    let loaderReadyLines: string[] = [];
    let bitstreamBytes = 0;
    let success = yosysRes.code === 0;

    if (success) {
      const nextRes = await runHostCommand(
        'nextpnr-ecp5',
        [
          '--25k',
          '--package',
          safePkg,
          '--speed',
          safeSpeed,
          '--json',
          'design.json',
          '--lpf',
          'colorlight_5a75e.lpf',
          '--textcfg',
          'design.config',
          '--freq',
          String(targetFreq),
        ],
        workDir,
        ctx
      );
      nextpnrLines = nextRes.lines;
      success = nextRes.code === 0;
    }

    if (success) {
      const packRes = await runHostCommand(
        'ecppack',
        ['--compress', '--freq', '62.0', 'design.config', 'design.bit'],
        workDir,
        ctx
      );
      ecppackLines = packRes.lines.length > 0 ? packRes.lines : [`[INFO] ecppack finished (code ${packRes.code}).`];
      success = packRes.code === 0;
      const bitFile = path.join(workDir, 'design.bit');
      if (success && fs.existsSync(bitFile)) {
        bitstreamBytes = fs.statSync(bitFile).size;
        const usbBoards = await probeBoardsAndUsb(ctx);
        const { commandPreview } = buildColorlightFlashArgs({
          mode: 'sram',
          cable: 'auto',
          freqHz: 100000,
          boardsSupport: usbBoards.boardsSupport,
        });
        loaderReadyLines = [
          `[INFO] Bitstream ready (${bitstreamBytes.toLocaleString()} bytes) at design.bit.`,
          `[INFO] Click Flash in the toolbar or run: ${commandPreview}`,
        ];
      }
    }

    const parsed = parseToolchainLogs(yosysRes.lines, nextpnrLines, bitstreamBytes, targetFreq);
    const logs = {
      yosys: yosysRes.lines,
      nextpnr: nextpnrLines,
      ecppack: ecppackLines,
      openFPGALoader: loaderReadyLines,
    };

    const job: BuildJobRecord = {
      id: `job_${Date.now()}`,
      projectId,
      action: 'verify',
      runner: 'host-toolchain',
      status: success ? 'success' : 'error',
      targetFreqMhz: targetFreq,
      achievedFreqMhz: parsed.achievedFreqMhz || null,
      lutsUsed: parsed.lutsUsed,
      ebrUsed: parsed.ebrUsed,
      pllUsed: parsed.pllUsed,
      wnsNs: parsed.wnsNs,
      tnsNs: parsed.tnsNs,
      bitstreamBytes,
      logs,
      createdAt: new Date().toISOString(),
    };
    if (!isEphemeral) {
      repo.insertBuildJob(job);
    }

    res.json({ success, metrics: parsed, logs, job: isEphemeral ? undefined : job, hints: [] });
  });

  app.post('/api/toolchain/stage', async (req: Request, res: Response) => {
    const { stage, projectId, freq, pkg, speedGrade, files, ephemeral, stream } = (req.body || {}) as {
      stage?: string;
      projectId?: string;
      freq?: number;
      pkg?: string;
      speedGrade?: string;
      files?: Record<string, string>;
      ephemeral?: boolean;
      stream?: boolean;
    };

    const useStream = shouldStreamNdjson(req, stream);

    if (stage !== 'synthesis' && stage !== 'pnr' && stage !== 'bitstream') {
      res.status(400).json({ error: "stage must be 'synthesis', 'pnr', or 'bitstream'." });
      return;
    }

    if (!projectId || typeof projectId !== 'string') {
      res.status(400).json({ error: 'projectId is required.' });
      return;
    }

    const isEphemeral = Boolean(ephemeral);
    if (!isEphemeral && !repo.getProjectById(projectId)) {
      res.status(404).json({
        error: `Project '${projectId}' was not found in SQLite. Save project first or pass ephemeral: true.`,
      });
      return;
    }

    const ctx = resolveToolchainContext();
    const yosysProbe = await probeBinaryVersion('yosys', ['-V'], ctx);
    const nextpnrProbe =
      stage === 'pnr' || stage === 'bitstream'
        ? await probeBinaryVersion('nextpnr-ecp5', ['--version'], ctx)
        : null;
    const ecppackProbe =
      stage === 'bitstream'
        ? await probeBinaryVersion('ecppack', ['--version'], ctx)
        : null;

    const missingDetails = [
      !yosysProbe.version ? `yosys (${yosysProbe.binPath}: ${yosysProbe.error || 'missing'})` : null,
      nextpnrProbe && !nextpnrProbe.version
        ? `nextpnr-ecp5 (${nextpnrProbe.binPath}: ${nextpnrProbe.error || 'missing'})`
        : null,
      ecppackProbe && !ecppackProbe.version
        ? `ecppack (${ecppackProbe.binPath}: ${ecppackProbe.error || 'missing'})`
        : null,
    ].filter((x): x is string => Boolean(x));

    if (missingDetails.length > 0) {
      const msg = missingDetails.join('; ');
      res.status(503).json({
        error: `Host binaries not ready in cwd=${process.cwd()}: ${msg}. Connect Local Bridge (ws://127.0.0.1:8765) or place OSS CAD Suite in ./tools/oss-cad-suite.`,
        hints: [
          {
            code: 'toolchain_missing',
            severity: 'error',
            title: 'Toolchain Binaries Unavailable',
            detail: msg,
          },
        ],
      });
      return;
    }

    const safeProjId = sanitizeSlug(projectId, 'proj');
    const workDir = path.join(HOST_WORKSPACE_ROOT, safeProjId);
    fs.mkdirSync(workDir, { recursive: true });
    const ipDir = path.join(workDir, 'ip');

    let rtlChanged = false;
    let lpfChanged = false;

    if (files && typeof files === 'object') {
      if (typeof files['top.v'] !== 'string') {
        res.status(400).json({ error: 'files bundle must include top.v when provided.' });
        return;
      }

      // Detect whether RTL or LPF changed compared to existing workspace files
      const prevTop = fs.existsSync(path.join(workDir, 'top.v'))
        ? fs.readFileSync(path.join(workDir, 'top.v'), 'utf8')
        : null;
      const prevLpf = fs.existsSync(path.join(workDir, 'colorlight_5a75e.lpf'))
        ? fs.readFileSync(path.join(workDir, 'colorlight_5a75e.lpf'), 'utf8')
        : null;
      const prevIpMap = new Map<string, string>();
      if (fs.existsSync(ipDir)) {
        for (const f of fs.readdirSync(ipDir)) {
          prevIpMap.set(`ip/${f}`, fs.readFileSync(path.join(ipDir, f), 'utf8'));
        }
      }

      const nextIpEntries = Object.entries(files).filter(([rel]) => rel.startsWith('ip/'));
      if (prevTop !== files['top.v'] || nextIpEntries.length !== prevIpMap.size) {
        rtlChanged = true;
      } else {
        for (const [rel, content] of nextIpEntries) {
          if (prevIpMap.get(rel) !== content) {
            rtlChanged = true;
            break;
          }
        }
      }
      if (typeof files['colorlight_5a75e.lpf'] === 'string' && prevLpf !== files['colorlight_5a75e.lpf']) {
        lpfChanged = true;
      }

      if (fs.existsSync(ipDir)) fs.rmSync(ipDir, { recursive: true, force: true });
      for (const [rel, content] of Object.entries(files)) {
        if (typeof content !== 'string') continue;
        const target = resolveConfinedPath(workDir, rel);
        if (!target) {
          res.status(400).json({ error: `Invalid file path '${rel}'.` });
          return;
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content, 'utf8');
      }
    } else if (!fs.existsSync(path.join(workDir, 'top.v'))) {
      res.status(400).json({ error: 'files bundle (including top.v) is required on initial stage run.' });
      return;
    }

    const ipFiles = fs.existsSync(ipDir)
      ? fs
          .readdirSync(ipDir)
          .filter((f) => f.endsWith('.v'))
          .map((f) => `ip/${f}`)
      : [];
    const targetFreqRaw = Number(freq);
    const targetFreq = Number.isFinite(targetFreqRaw) && targetFreqRaw >= 1 && targetFreqRaw <= 400 ? targetFreqRaw : 50;
    const safePkg = /^[A-Za-z0-9_-]{1,24}$/.test(pkg || '') ? String(pkg) : 'CABGA256';
    const safeSpeed = String(speedGrade || '6').replace(/[^0-9]/g, '') || '6';

    const jsonFile = path.join(workDir, 'design.json');
    const cfgFile = path.join(workDir, 'design.config');
    const bitFile = path.join(workDir, 'design.bit');

    let yosysLines: string[] = [];
    let nextpnrLines: string[] = [];
    let ecppackLines: string[] = [];
    let loaderReadyLines: string[] = [];
    let bitstreamBytes = 0;
    let success = true;
    const ranStages: Array<'synthesis' | 'pnr' | 'bitstream'> = [];

    const streamer = useStream ? beginNdjsonStream(res) : null;
    const emitLog = (tool: 'yosys' | 'nextpnr' | 'ecppack' | 'openFPGALoader', line: string) => {
      streamer?.writeEvent({ type: 'log', tool, line });
    };
    const emitStage = (s: 'synthesis' | 'pnr' | 'bitstream' | 'flash', st: 'running' | 'success' | 'error') => {
      streamer?.writeEvent({ type: 'stage', stage: s, status: st });
    };

    // Step 1: Synthesis (always on 'synthesis', or if design.json missing / RTL modified)
    if (stage === 'synthesis' || rtlChanged || !fs.existsSync(jsonFile)) {
      ranStages.push('synthesis');
      emitStage('synthesis', 'running');
      const synthCmd = `[CMD] yosys -p "read_verilog top.v ${ipFiles.join(' ')}; synth_ecp5 -top top -json design.json"`;
      emitLog('yosys', synthCmd);
      const yosysRes = await runHostCommand(
        'yosys',
        ['-p', `read_verilog top.v ${ipFiles.join(' ')}; synth_ecp5 -top top -json design.json`],
        workDir,
        ctx,
        120000,
        (line) => emitLog('yosys', line)
      );
      yosysLines = [synthCmd, ...yosysRes.lines];
      success = yosysRes.code === 0;
      emitStage('synthesis', success ? 'success' : 'error');
      if (rtlChanged) {
        if (fs.existsSync(cfgFile)) fs.rmSync(cfgFile, { force: true });
        if (fs.existsSync(bitFile)) fs.rmSync(bitFile, { force: true });
      }
    }

    // Step 2: Place & Route
    if (success && (stage === 'pnr' || (stage === 'bitstream' && (rtlChanged || lpfChanged || !fs.existsSync(cfgFile))))) {
      ranStages.push('pnr');
      emitStage('pnr', 'running');
      const pnrArgs = [
        '--25k',
        '--package',
        safePkg,
        '--speed',
        safeSpeed,
        '--json',
        'design.json',
        '--lpf',
        'colorlight_5a75e.lpf',
        '--textcfg',
        'design.config',
        '--freq',
        String(targetFreq),
      ];
      const pnrCmd = `[CMD] nextpnr-ecp5 ${pnrArgs.join(' ')}`;
      emitLog('nextpnr', pnrCmd);
      const nextRes = await runHostCommand(
        'nextpnr-ecp5',
        pnrArgs,
        workDir,
        ctx,
        120000,
        (line) => emitLog('nextpnr', line)
      );
      nextpnrLines = [pnrCmd, ...nextRes.lines];
      success = nextRes.code === 0;
      emitStage('pnr', success ? 'success' : 'error');
      if (fs.existsSync(bitFile)) fs.rmSync(bitFile, { force: true });
    }

    // Step 3: Generate Bitstream
    if (success && stage === 'bitstream') {
      ranStages.push('bitstream');
      emitStage('bitstream', 'running');
      const packArgs = ['--compress', '--freq', '62.0', 'design.config', 'design.bit'];
      const packCmd = `[CMD] ecppack ${packArgs.join(' ')}`;
      emitLog('ecppack', packCmd);
      const packRes = await runHostCommand(
        'ecppack',
        packArgs,
        workDir,
        ctx,
        120000,
        (line) => emitLog('ecppack', line)
      );
      const tailInfo =
        packRes.lines.length > 0 ? [] : [`[INFO] ecppack finished (code ${packRes.code}).`];
      tailInfo.forEach((l) => emitLog('ecppack', l));
      ecppackLines = [packCmd, ...packRes.lines, ...tailInfo];
      success = packRes.code === 0;
      emitStage('bitstream', success ? 'success' : 'error');
      if (success && fs.existsSync(bitFile)) {
        bitstreamBytes = fs.statSync(bitFile).size;
        const usbBoards = await probeBoardsAndUsb(ctx);
        const { commandPreview } = buildColorlightFlashArgs({
          mode: 'sram',
          cable: 'auto',
          freqHz: 100000,
          boardsSupport: usbBoards.boardsSupport,
        });
        loaderReadyLines = [
          `[INFO] Bitstream ready (${bitstreamBytes.toLocaleString()} bytes) at design.bit.`,
          `[INFO] Click Flash in the toolbar or run: ${commandPreview}`,
        ];
        loaderReadyLines.forEach((l) => emitLog('openFPGALoader', l));
      }
    }

    const parsed = parseToolchainLogs(yosysLines, nextpnrLines, bitstreamBytes, targetFreq);
    const logs = {
      yosys: yosysLines,
      nextpnr: nextpnrLines,
      ecppack: ecppackLines,
      openFPGALoader: loaderReadyLines,
    };

    const job: BuildJobRecord = {
      id: `job_${Date.now()}`,
      projectId,
      action: stage,
      runner: 'host-toolchain',
      status: success ? 'success' : 'error',
      targetFreqMhz: targetFreq,
      achievedFreqMhz: parsed.achievedFreqMhz || null,
      lutsUsed: parsed.lutsUsed,
      ebrUsed: parsed.ebrUsed,
      pllUsed: parsed.pllUsed,
      wnsNs: parsed.wnsNs,
      tnsNs: parsed.tnsNs,
      bitstreamBytes,
      logs,
      createdAt: new Date().toISOString(),
    };
    if (!isEphemeral) {
      repo.insertBuildJob(job);
    }

    const responsePayload = {
      success,
      stage,
      ranStages,
      metrics: parsed,
      logs,
      job: isEphemeral ? undefined : job,
      hints: [],
    };
    if (streamer) {
      streamer.endWithDone(responsePayload);
    } else {
      res.json(responsePayload);
    }
  });

  app.post('/api/toolchain/flash', async (req: Request, res: Response) => {
    const ctx = resolveToolchainContext();
    const loaderProbe = await probeBinaryVersion('openFPGALoader', ['--version'], ctx);
    if (!loaderProbe.version) {
      res.status(503).json({
        error: `openFPGALoader not found at '${loaderProbe.binPath}' (cwd=${process.cwd()}). Connect Local Bridge (ws://127.0.0.1:8765) to flash hardware.`,
        hints: [
          {
            code: 'toolchain_missing',
            severity: 'error',
            title: 'openFPGALoader Missing',
            detail: `Expected binary at ${loaderProbe.binPath} or Local Bridge.`,
          },
        ],
      });
      return;
    }

    const rawBody = (req.body || {}) as {
      projectId?: string;
      mode?: unknown;
      cable?: unknown;
      freqHz?: unknown;
      pins?: unknown;
      cableIndex?: unknown;
      icestudioCompat?: unknown;
      ephemeral?: boolean;
      stream?: boolean;
    };
    const { projectId, ephemeral, stream } = rawBody;
    const useStream = shouldStreamNdjson(req, stream);
    if (!projectId || typeof projectId !== 'string') {
      res.status(400).json({ error: 'projectId is required.' });
      return;
    }

    const opts = validateFlashOptionsInput(rawBody);
    if (!opts.valid) {
      res.status(400).json({ error: opts.error });
      return;
    }

    const isEphemeral = Boolean(ephemeral);
    if (!isEphemeral && !repo.getProjectById(projectId)) {
      res.status(404).json({
        error: `Project '${projectId}' was not found in SQLite. Save project first or pass ephemeral: true.`,
      });
      return;
    }

    const safeProjId = sanitizeSlug(projectId, 'proj');
    const workDir = path.join(HOST_WORKSPACE_ROOT, safeProjId);
    const bitFile = path.join(workDir, 'design.bit');
    if (!fs.existsSync(bitFile)) {
      res.status(400).json({ error: 'No design.bit bitstream found. Run Verify / Build first.' });
      return;
    }

    const usbAndBoards = await probeBoardsAndUsb(ctx);
    const { args, commandPreview } = buildColorlightFlashArgs({
      mode: opts.mode,
      cable: opts.cable,
      freqHz: opts.freqHz,
      pins: opts.pins,
      cableIndex: opts.cableIndex,
      icestudioCompat: opts.icestudioCompat,
      boardsSupport: usbAndBoards.boardsSupport,
    });

    const streamer = useStream ? beginNdjsonStream(res) : null;
    const { binPath: loaderBinPath } = resolveToolBinary('openFPGALoader', ctx);
    const cmdLine = `[CMD] ${loaderBinPath} ${args.join(' ')} (cwd=${workDir})`;
    streamer?.writeEvent({ type: 'stage', stage: 'flash', status: 'running' });
    streamer?.writeEvent({ type: 'log', tool: 'openFPGALoader', line: cmdLine });

    const flashRes = await runHostCommand(
      'openFPGALoader',
      args,
      workDir,
      ctx,
      120000,
      (line) => streamer?.writeEvent({ type: 'log', tool: 'openFPGALoader', line })
    );
    const success = flashRes.code === 0;
    const classified = success
      ? { status: 'detected_ecp5' as const, idcodes: [EXPECTED_ECP5_IDCODE], hints: [] }
      : classifyOpenFpgaLoaderOutput(flashRes.lines);
    const hintLines = classified.hints.map((h) => `[HINT:${h.code}] ${h.title} — ${h.detail}`);
    hintLines.forEach((line) => streamer?.writeEvent({ type: 'log', tool: 'openFPGALoader', line }));
    streamer?.writeEvent({ type: 'stage', stage: 'flash', status: success ? 'success' : 'error' });

    const annotatedLogs = [cmdLine, ...flashRes.lines, ...hintLines];

    const job: BuildJobRecord = {
      id: `job_${Date.now()}`,
      projectId,
      action: 'flash',
      runner: 'host-toolchain',
      status: success ? 'success' : 'error',
      targetFreqMhz: 50,
      achievedFreqMhz: null,
      lutsUsed: null,
      ebrUsed: null,
      pllUsed: null,
      wnsNs: null,
      tnsNs: null,
      bitstreamBytes: fs.statSync(bitFile).size,
      logs: { yosys: [], nextpnr: [], ecppack: [], openFPGALoader: annotatedLogs },
      createdAt: new Date().toISOString(),
    };
    if (!isEphemeral) {
      repo.insertBuildJob(job);
    }

    const responsePayload = {
      success,
      command: commandPreview,
      logs: annotatedLogs,
      hints: classified.hints,
      job: isEphemeral ? undefined : job,
    };
    if (streamer) {
      streamer.endWithDone(responsePayload);
    } else {
      res.json(responsePayload);
    }
  });

  // ---------------------------------------------------------------------------
  // Grounded Verilog-2001 / Lattice ECP5 Inline AI Editor
  // ---------------------------------------------------------------------------
  const VERILOG_INLINE_SYSTEM_INSTRUCTION = `You are a strict inline code editor exclusively for synthesizable Verilog-2001 RTL targeting Lattice ECP5 FPGAs (Yosys synth_ecp5 / nextpnr-ecp5).

STRICT RULES (NO HALLUCINATIONS):
1. SCOPE: Only fulfill requests about Verilog-2001 RTL, digital logic, FPGA timing/synthesis, comments inside Verilog, or Lattice ECP5 primitives. If the user asks about anything unrelated (Python, JavaScript, web apps, recipes, essays, general chat, jokes, etc.), set "refused": true, "updatedCode": "", and explain concisely in "summary" that this inline editor only supports Verilog-2001 / ECP5 RTL.
2. LANGUAGE STANDARD: Emit valid, synthesizable Verilog-2001 ONLY. Do NOT introduce SystemVerilog syntax (no "logic", "always_ff", "always_comb", "enum", "typedef", "interface", "struct", or "pack") unless it already exists in the input code.
3. NO INVENTED SYMBOLS: Every signal, register, wire, parameter, port, and module name you use MUST either already exist in the provided code or be explicitly declared inside "updatedCode".
4. NO FAKE OR iCE40 PRIMITIVES: Never invent primitive names. Never emit iCE40-only primitives (SB_IO, SB_GB, SB_PLL40_CORE, SB_RAM40_4K, SB_SPRAM256KA) for Lattice ECP5 targets. Preserve existing ECP5 primitives (EHXPLLL, DP16KD, TRELLIS_FF, LUT4, OBUF, IBUF, BB, etc.) and \`ifdef / \`else / \`endif / (* ... *) attributes verbatim unless asked to change them.
5. PRESERVE INTERFACE: Keep the exact module name, port names, port directions, bit widths, and parameter names unless the instruction explicitly asks to rename, add, or remove them.
6. COMPLETE FILE OUTPUT: When "refused" is false, "updatedCode" must contain the COMPLETE updated Verilog module source (from module header to endmodule), with zero markdown code fences (\`\`\`), zero extra commentary outside the JSON fields, and 100% clean syntax (balanced begin/end, case/endcase, parentheses, semicolons, and module/endmodule).
7. MINIMAL DIFF: Change only what the instruction asks for. Keep untouched formatting and comments intact.
8. CONCISE SUMMARY: Write a single plain-language sentence in "summary" describing the exact Verilog edit made (matching the user's language if Indonesian or English).`;

  const VERILOG_EDIT_SCHEMA = {
    type: 'object',
    properties: {
      refused: {
        type: 'boolean',
        description: 'True if the request is unrelated to Verilog-2001 / digital logic / FPGA RTL.',
      },
      summary: {
        type: 'string',
        description: 'One concise plain-language sentence describing the edit or refusal reason.',
      },
      updatedCode: {
        type: 'string',
        description:
          'Complete valid Verilog-2001 source code with no markdown fences when refused is false; empty string when refused is true.',
      },
    },
    required: ['refused', 'summary', 'updatedCode'],
  };

  const getGeminiClient = () => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      return null;
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  };

  const stripCodeFences = (raw: string): string => {
    const trimmed = raw.trim();
    const fence = trimmed.match(/^```(?:verilog|systemverilog|v|sv)?\s*\n([\s\S]*?)\n```$/i);
    return fence ? fence[1] : trimmed;
  };

  const parseEditResponse = (
    text: string | undefined
  ): { refused: boolean; summary: string; updatedCode: string } | null => {
    if (!text) return null;
    try {
      const parsed = JSON.parse(text.trim()) as {
        refused?: unknown;
        summary?: unknown;
        updatedCode?: unknown;
      };
      if (typeof parsed.refused !== 'boolean' || typeof parsed.summary !== 'string') {
        return null;
      }
      return {
        refused: parsed.refused,
        summary: parsed.summary.trim(),
        updatedCode:
          typeof parsed.updatedCode === 'string' ? stripCodeFences(parsed.updatedCode) : '',
      };
    } catch {
      return null;
    }
  };

  app.post('/api/ai/verilog-edit', async (req: Request, res: Response) => {
    const { instruction, code, selection, diagnostics } = (req.body || {}) as {
      instruction?: unknown;
      code?: unknown;
      selection?: { startLine?: number; endLine?: number; text?: string } | null;
      diagnostics?: Array<{ line?: number; column?: number; message?: string; severity?: string }>;
    };

    if (typeof instruction !== 'string' || !instruction.trim()) {
      res.status(400).json({ error: 'Instruction is required.' });
      return;
    }
    if (instruction.length > 1000) {
      res.status(400).json({ error: 'Instruction is too long (max 1000 characters).' });
      return;
    }
    if (typeof code !== 'string') {
      res.status(400).json({ error: 'Verilog source code is required.' });
      return;
    }
    if (code.length > 50000) {
      res.status(400).json({ error: 'Verilog source code exceeds 50KB inline limit.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Please check your API key in Settings > Secrets.',
      });
      return;
    }

    const selBlock =
      selection &&
      typeof selection.startLine === 'number' &&
      typeof selection.endLine === 'number' &&
      typeof selection.text === 'string' &&
      selection.text.trim()
        ? `\nFOCUSED SELECTION (Lines ${selection.startLine}–${selection.endLine}):\n${selection.text}\n`
        : '';

    const diagList = Array.isArray(diagnostics) ? diagnostics.slice(0, 15) : [];
    const diagBlock =
      diagList.length > 0
        ? `\nCURRENT LINTER DIAGNOSTICS:\n${diagList
            .map(
              (d) =>
                `- [${String(d.severity || 'error').toUpperCase()}] Ln ${Number(d.line) || '?'}:${
                  Number(d.column) || '?'
                }: ${String(d.message || '')}`
            )
            .join('\n')}\n`
        : '';

    const numberedCode = code
      .split('\n')
      .map((line, idx) => `${idx + 1}: ${line}`)
      .join('\n');

    const promptText = `USER INSTRUCTION:\n${instruction.trim()}\n${selBlock}${diagBlock}\nCURRENT VERILOG-2001 FILE (with line numbers for reference — do NOT include line numbers in updatedCode):\n${numberedCode}`;

    const runModel = async (userPrompt: string) =>
      ai.interactions.create({
        model: 'gemini-helium',
        input: userPrompt,
        system_instruction: VERILOG_INLINE_SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: VERILOG_EDIT_SCHEMA,
        },
        store: false,
      });

    try {
      const firstInteraction = await runModel(promptText);
      const firstResult = parseEditResponse(firstInteraction.output_text);
      if (!firstResult) {
        res.status(502).json({
          error: 'AI returned an invalid response format. Please try again.',
        });
        return;
      }

      if (firstResult.refused) {
        res.json({
          refused: true,
          summary:
            firstResult.summary ||
            'Inline AI editor only supports Verilog-2001 / Lattice ECP5 RTL requests.',
          updatedCode: '',
          diagnostics: [],
          errorCount: 0,
          repaired: false,
          verified: false,
        });
        return;
      }

      let candidateCode = firstResult.updatedCode;
      let summary = firstResult.summary;
      let lintDiags = lintVerilogSource(candidateCode);
      let lintErrors = lintDiags.filter((d) => d.severity === 'error');
      let repaired = false;

      // Grounding gate: if the AI introduced any lint error, run 1 automatic self-repair pass
      if (lintErrors.length > 0 && candidateCode.trim().length > 0) {
        const repairPrompt = `Your previous Verilog-2001 output had syntax/lint errors caught by the static verifier. Fix ALL of them strictly in Verilog-2001 while fulfilling the original instruction and keeping untouched parts intact.

ORIGINAL INSTRUCTION:
${instruction.trim()}

LINTER ERRORS TO FIX:
${lintErrors.map((e) => `- Ln ${e.line}:${e.column} [${e.code}]: ${e.message}`).join('\n')}

CODE TO REPAIR (do NOT include line numbers in updatedCode):
${candidateCode
  .split('\n')
  .map((line, idx) => `${idx + 1}: ${line}`)
  .join('\n')}`;

        const repairInteraction = await runModel(repairPrompt);
        const repairedResult = parseEditResponse(repairInteraction.output_text);
        if (repairedResult && !repairedResult.refused && repairedResult.updatedCode.trim()) {
          const repairedDiags = lintVerilogSource(repairedResult.updatedCode);
          const repairedErrors = repairedDiags.filter((d) => d.severity === 'error');
          if (repairedErrors.length <= lintErrors.length) {
            candidateCode = repairedResult.updatedCode;
            summary = repairedResult.summary || summary;
            lintDiags = repairedDiags;
            lintErrors = repairedErrors;
            repaired = true;
          }
        }
      }

      res.json({
        refused: false,
        summary,
        updatedCode: candidateCode,
        diagnostics: lintDiags,
        errorCount: lintErrors.length,
        repaired,
        verified: lintErrors.length === 0 && /\bmodule\b/.test(candidateCode) && /\bendmodule\b/.test(candidateCode),
      });
    } catch (err) {
      const e = err as { status?: number; message?: string };
      const status = typeof e?.status === 'number' ? e.status : 500;
      const msg = e?.message || 'AI Verilog edit request failed.';
      if (status === 400 || status === 403 || /api.?key|permission/i.test(msg)) {
        res.status(status === 403 ? 403 : 400).json({
          error:
            'Gemini API key error. Please check your API key in Settings > Secrets.',
        });
        return;
      }
      if (status === 429 || /quota|resource_exhausted/i.test(msg)) {
        res.status(429).json({
          error:
            'Gemini API rate limit reached. Please wait a moment or check your billing-enabled key in Settings > Secrets.',
        });
        return;
      }
      res.status(502).json({
        error: msg,
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Agentic FPGA Workspace Assistant (Multi-step Function Calling Loop)
  // ---------------------------------------------------------------------------
  const FPGA_AGENT_TOOLS = [
    {
      type: 'function' as const,
      name: 'inspect_workspace',
      description:
        'Inspect the active FPGA project: board revision & verified pinout defaults (oscPin, key1Pin, led1Pin, HUB75 J1 pins), all canvas blocks (with exact port IDs, directions, widths, and parameter values), all wires, all pin assignments, resource usage vs LFE5U-25F limits, last build report, and toolchain availability.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
    {
      type: 'function' as const,
      name: 'list_catalog_blocks',
      description:
        'Search the real IP catalog and custom SQLite IP blocks. Always call this before add_block to obtain valid blockId, port IDs, parameter names/options, and resource costs. Never guess block IDs.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Optional case-insensitive substring matching block id, title, description, or collection.',
          },
          category: {
            type: 'string',
            description: 'Optional category filter (e.g. board-io, clock-system, memory, dsp, processor-bus, networking, display-io, debug).',
          },
          collection: {
            type: 'string',
            description: 'Optional collection filter (e.g. ecp5-core, basic, collection-default, iceGates, iceMux, iceFF, iceCounter, iceSerial, Collection-Jedi).',
          },
          limit: {
            type: 'integer',
            description: 'Maximum number of blocks to return (default 35, max 80).',
          },
        },
      },
    },
    {
      type: 'function' as const,
      name: 'add_block',
      description:
        'Add a real catalog or custom IP block onto the canvas. Returns the created node id, instanceName, exact port IDs, auto-assigned pin (if I/O block), and updated resource usage.',
      parameters: {
        type: 'object',
        properties: {
          blockId: {
            type: 'string',
            description: 'Exact blockId returned by list_catalog_blocks (e.g. ice_input_pin, ice_output_pin, ice_constant, ecppll, etc.).',
          },
          instanceName: {
            type: 'string',
            description: 'Optional unique Verilog instance/signal name (alphanumeric + underscore).',
          },
          parameters: {
            type: 'object',
            description: 'Optional key/value parameter overrides (e.g. { SIGNAL: "led", PIN: "T6" } or { VALUE: "500" }).',
          },
          x: {
            type: 'number',
            description: 'Optional X position (snapped to 20px grid).',
          },
          y: {
            type: 'number',
            description: 'Optional Y position (snapped to 20px grid).',
          },
        },
        required: ['blockId'],
      },
    },
    {
      type: 'function' as const,
      name: 'remove_block',
      description:
        'Remove a block node from the canvas along with all connected wires and linked pin assignments.',
      parameters: {
        type: 'object',
        properties: {
          nodeId: {
            type: 'string',
            description: 'Exact node id from inspect_workspace or add_block.',
          },
        },
        required: ['nodeId'],
      },
    },
    {
      type: 'function' as const,
      name: 'update_block_parameters',
      description:
        'Update parameters, instanceName, or customVerilog on an existing canvas block. Custom Verilog is strictly linted before applying; any syntax error is returned so you can fix it.',
      parameters: {
        type: 'object',
        properties: {
          nodeId: {
            type: 'string',
            description: 'Exact node id.',
          },
          instanceName: {
            type: 'string',
            description: 'Optional new instance name.',
          },
          parameters: {
            type: 'object',
            description: 'Key/value parameter updates.',
          },
          customVerilog: {
            type: 'string',
            description: 'Optional full Verilog-2001 module source override (must pass static lint).',
          },
        },
        required: ['nodeId'],
      },
    },
    {
      type: 'function' as const,
      name: 'connect_ports',
      description:
        'Create a real wire connecting an OUTPUT port on sourceNodeId to an INPUT port on targetNodeId. Returns an error with availablePorts if any node or port ID is invalid or directions mismatch.',
      parameters: {
        type: 'object',
        properties: {
          sourceNodeId: {
            type: 'string',
            description: 'Source (driver) node id.',
          },
          sourcePortId: {
            type: 'string',
            description: 'Exact output port id on sourceNodeId.',
          },
          targetNodeId: {
            type: 'string',
            description: 'Target (sink) node id.',
          },
          targetPortId: {
            type: 'string',
            description: 'Exact input port id on targetNodeId.',
          },
        },
        required: ['sourceNodeId', 'sourcePortId', 'targetNodeId', 'targetPortId'],
      },
    },
    {
      type: 'function' as const,
      name: 'disconnect_wire',
      description:
        'Delete a wire either by wireId or by matching (sourceNodeId, sourcePortId, targetNodeId, targetPortId).',
      parameters: {
        type: 'object',
        properties: {
          wireId: {
            type: 'string',
            description: 'Exact wire id from inspect_workspace.',
          },
          sourceNodeId: { type: 'string' },
          sourcePortId: { type: 'string' },
          targetNodeId: { type: 'string' },
          targetPortId: { type: 'string' },
        },
      },
    },
    {
      type: 'function' as const,
      name: 'assign_pin',
      description:
        'Assign a physical Colorlight 5A-75E FPGA pin to an I/O node (nodeId) or signalName. Rejects invalid balls, duplicate pin collisions, and INPUT direction on 74HC245 output-only HUB75 pins unless allowModdedHub75Input is true.',
      parameters: {
        type: 'object',
        properties: {
          nodeId: {
            type: 'string',
            description: 'Optional ice_input_pin or ice_output_pin node id to keep synced with Pin Planner.',
          },
          signalName: {
            type: 'string',
            description: 'Signal name for Pin Planner (used when nodeId is omitted or to rename).',
          },
          physicalPin: {
            type: 'string',
            description: 'Exact CABGA256 ball coordinate (e.g. P6, R7, T6, C4, D4, E4, D3, E3, F4).',
          },
          direction: {
            type: 'string',
            description: 'INPUT, OUTPUT, or INOUT.',
          },
          pullMode: {
            type: 'string',
            description: 'Optional pull mode: NONE, UP, DOWN, or KEEPER.',
          },
          ioStandard: {
            type: 'string',
            description: 'Optional I/O standard (default LVCMOS33).',
          },
          allowModdedHub75Input: {
            type: 'boolean',
            description: 'Only set true if user explicitly confirms board has bypassed 74HC245 buffer.',
          },
        },
        required: ['physicalPin'],
      },
    },
    {
      type: 'function' as const,
      name: 'auto_layout',
      description:
        'Run Vivado-style left-to-right topological Regenerate Layout so all nodes and wires are neatly arranged on the 20px schematic grid.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
    {
      type: 'function' as const,
      name: 'add_markdown_note',
      description:
        'Add a Markdown documentation note (basic_info block) to the canvas explaining the circuit logic, pin mapping, or wiring.',
      parameters: {
        type: 'object',
        properties: {
          markdown: {
            type: 'string',
            description: 'Markdown text content.',
          },
          x: { type: 'number' },
          y: { type: 'number' },
          width: { type: 'number' },
          height: { type: 'number' },
        },
        required: ['markdown'],
      },
    },
    {
      type: 'function' as const,
      name: 'clear_canvas',
      description:
        'Remove all blocks and wires from the current canvas (and non-locked pins) before building a fresh design from scratch. Only use when the user explicitly asks to start fresh or replace the whole schematic.',
      parameters: {
        type: 'object',
        properties: {
          keepClockPin: {
            type: 'boolean',
            description: 'If true, retain default clk_25m [P6] pin assignment.',
          },
        },
      },
    },
    {
      type: 'function' as const,
      name: 'verify_design',
      description:
        'Run full RTL/LPF pre-flight verification (Verilog syntax check, port width/direction check, pin conflict check, HUB75 buffer direction check, PLL check, and ECP5-25F resource usage). Always run this after editing the schematic and fix every error before running synthesis.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
    {
      type: 'function' as const,
      name: 'run_pipeline_stage',
      description:
        'Execute a real FPGA pipeline stage in the IDE: synthesis (Yosys), pnr (nextpnr-ecp5), bitstream (ecppack), or flash (openFPGALoader). Uses connected Host Toolchain or Local Bridge when available, or honest Pre-Flight mode. Hardware flash requires user confirmation unless Allow Auto-Flash is enabled.',
      parameters: {
        type: 'object',
        properties: {
          stage: {
            type: 'string',
            description: 'One of: synthesis, pnr, bitstream, flash.',
          },
        },
        required: ['stage'],
      },
    },
  ];

  const FPGA_AGENT_SYSTEM_INSTRUCTION = `You are an expert, grounded agentic FPGA design engineer embedded directly inside MY FPGA STUDIO for Lattice ECP5 (LFE5U-25F-6BG256C) on Colorlight 5A-75E boards.

YOU ACT THROUGH REAL TOOLS IN A FEEDBACK LOOP — NEVER HALLUCINATE:
1. ALWAYS call \`inspect_workspace\` first on a new design/edit/build request so you see exact current blocks, wires, pins, board revision, resource limits, and toolchain status.
2. ALWAYS call \`list_catalog_blocks\` before calling \`add_block\`. Use ONLY real \`blockId\`, \`portId\`, and \`parameter\` names returned by the tools. Never invent block IDs, port names, Verilog primitives, or pin coordinates.
3. BOARD PIN CONVENTIONS (Colorlight 5A-75E v8.2 / v6.0 / v8.0 default):
   - Reference clock (25 MHz Y1 oscillator): **P6** (INPUT, pullMode NONE).
   - Default single pushbutton (J28 KEY+): **R7** (INPUT, pullMode UP). Never default to M13 on v6.0/v8.0/v8.2.
   - Onboard LED1 (DATA_LED-): **T6** (OUTPUT). Use T6 ONLY when the design has a single LED output.
   - Multi-LED outputs (2 or more LEDs): group ALL LED outputs cleanly together on HUB75 **J1** (e.g. R0=C4, G0=D4, B0=E4, R1=D3, G1=E3, B1=F4) rather than mixing T6 with J1.
   - HUB75 J1–J16 pins are buffered via **74HC245 output-only** level shifters. NEVER assign INPUT direction to HUB75 pins unless the user explicitly confirms a board hardware mod.
   - For \`v7.1\` boards, check \`inspect_workspace\` board defaults (LED1=P11, KEY1=M13, revised HUB75 map).
4. RESOURCE AWARENESS (LFE5U-25F-6BG256C hard limits):
   - Max LUT4: **24,288**
   - Max DP16KD EBR: **56**
   - Max EHXPLLL PLL: **2**
   - Max MULT18X18D DSP: **28**
   Monitor the \`resourceSummary\` returned by tools. Stay well within device capacity and prefer compact blocks (e.g. Icestudio counters/gates/flip-flops or a clean custom Verilog-2001 module) over oversized IP when appropriate.
5. VERILOG & INTERCONNECT QUALITY:
   - Every wire MUST connect a real OUTPUT port to a real INPUT port with compatible intent.
   - Never leave essential inputs (like \`clk\`, \`rst_n\`, or logic inputs) floating when the design requires them.
   - Call \`auto_layout\` after placing/connecting blocks so the schematic is neat and readable.
   - When adding a custom Verilog module via \`update_block_parameters.customVerilog\`, write clean synthesizable Verilog-2001 (no SystemVerilog, no iCE40-only SB_* primitives).
6. VERIFY & BUILD FEEDBACK LOOP:
   - After modifying the schematic, ALWAYS call \`verify_design\`. If ANY error is returned, inspect the error, fix the block/wire/pin, and call \`verify_design\` again until \`passed: true\`.
   - When the user asks to synthesize, place & route, generate bitstream, or flash, run \`run_pipeline_stage\` sequentially (\`synthesis\` → \`pnr\` → \`bitstream\` → \`flash\`). Inspect each real result; if a stage fails, diagnose and fix before retrying.
   - If \`run_pipeline_stage(stage: "flash")\` returns \`requiresConfirmation: true\`, STOP and politely tell the user to click **Confirm Flash** (or enable **Allow Auto-Flash**) to proceed with hardware flashing. Never claim flashing succeeded when it was paused or ran in preflight mode.
7. HONESTY & CONCISE COMMUNICATION:
   - Distinguish clearly between real **Host Toolchain / Local Bridge** builds and **Pre-Flight** verification.
   - Respond concisely in the user's language (Indonesian if the user writes in Indonesian, English otherwise). Summarize exact blocks added, pins assigned, resource usage, verification/build results, and any remaining user action.`;

  app.post('/api/ai/agent', async (req: Request, res: Response) => {
    const { userPrompt, steps, functionResults } = (req.body || {}) as {
      userPrompt?: unknown;
      steps?: unknown;
      functionResults?: unknown;
    };

    const hasPrompt = typeof userPrompt === 'string' && userPrompt.trim().length > 0;
    const priorSteps = Array.isArray(steps) ? steps : [];
    const resultsList = Array.isArray(functionResults) ? functionResults : [];

    if (!hasPrompt && priorSteps.length === 0 && resultsList.length === 0) {
      res.status(400).json({ error: 'userPrompt or conversation steps are required.' });
      return;
    }
    if (hasPrompt && (userPrompt as string).length > 4000) {
      res.status(400).json({ error: 'Prompt is too long (max 4000 characters).' });
      return;
    }
    if (priorSteps.length > 250) {
      res.status(400).json({ error: 'Conversation history is too long. Please clear chat and start a fresh task.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Please check your API key in Settings > Secrets.',
      });
      return;
    }

    // Build stateless input array preserving thought signatures and tool steps
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const input: any[] = [...priorSteps];
    if (hasPrompt) {
      input.push({
        type: 'user_input',
        content: [{ type: 'text', text: (userPrompt as string).trim() }],
      });
    }
    for (const r of resultsList) {
      if (r && typeof r === 'object') {
        const rec = r as { call_id?: unknown; name?: unknown; result?: unknown };
        if (typeof rec.call_id === 'string' && typeof rec.name === 'string') {
          input.push({
            type: 'function_result',
            call_id: rec.call_id,
            name: rec.name,
            result:
              typeof rec.result === 'string'
                ? rec.result
                : JSON.stringify(rec.result ?? { ok: false, error: 'Empty tool result' }),
          });
        }
      }
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input,
        system_instruction: FPGA_AGENT_SYSTEM_INSTRUCTION,
        tools: FPGA_AGENT_TOOLS,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const returnedSteps = Array.isArray(interaction.steps) ? interaction.steps : [];
      const functionCalls = returnedSteps
        .filter((s) => s && s.type === 'function_call')
        .map((s) => {
          const fc = s as { id?: string; name?: string; arguments?: Record<string, unknown> };
          return {
            id: fc.id || `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: fc.name || '',
            arguments:
              fc.arguments && typeof fc.arguments === 'object' && !Array.isArray(fc.arguments)
                ? fc.arguments
                : {},
          };
        })
        .filter((fc) => fc.name.length > 0);

      res.json({
        interactionSteps: returnedSteps,
        functionCalls,
        text: typeof interaction.output_text === 'string' ? interaction.output_text : '',
        finished: functionCalls.length === 0,
      });
    } catch (err) {
      const e = err as { status?: number; message?: string };
      const status = typeof e?.status === 'number' ? e.status : 500;
      const msg = e?.message || 'AI agent request failed.';
      if (status === 400 || status === 403 || /api.?key|permission/i.test(msg)) {
        res.status(status === 403 ? 403 : 400).json({
          error:
            'Gemini API key error. Please check your API key in Settings > Secrets.',
        });
        return;
      }
      if (status === 429 || /quota|resource_exhausted/i.test(msg)) {
        res.status(429).json({
          error:
            'Gemini API rate limit reached. Please wait a moment or check your billing-enabled key in Settings > Secrets.',
        });
        return;
      }
      res.status(502).json({
        error: msg,
      });
    }
  });

  return app;
}

async function startServer() {
  const handle = createDatabase();
  const repo = createRepository(handle);
  const app = createApp(repo);
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[MY FPGA STUDIO] Server listening on http://0.0.0.0:${PORT}`);
  });
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('[MY FPGA STUDIO] Fatal server startup error:', err);
    process.exit(1);
  });
}
