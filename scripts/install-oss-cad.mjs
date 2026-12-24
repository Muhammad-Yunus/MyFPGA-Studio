#!/usr/bin/env node
/**
 * Cross-platform OSS CAD Suite downloader & installer for MY FPGA STUDIO.
 * Installs Yosys, nextpnr-ecp5, ecppack, and openFPGALoader into ./tools/oss-cad-suite
 * Usage: node scripts/install-oss-cad.mjs [--force] [--url <archive_url>] [--target <dir>]
 */
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { finished } from 'stream/promises';

const GITHUB_LATEST_API = 'https://api.github.com/repos/YosysHQ/oss-cad-suite-build/releases/latest';

export function resolveOssCadPlatformPrefix(platform = process.platform, arch = process.arch) {
  if (platform === 'linux') {
    if (arch === 'x64') return 'oss-cad-suite-linux-x64-';
    if (arch === 'arm64') return 'oss-cad-suite-linux-arm64-';
    throw new Error(`Unsupported Linux architecture '${arch}'. Supported: x64, arm64.`);
  }
  if (platform === 'win32') {
    if (arch === 'x64') return 'oss-cad-suite-windows-x64-';
    throw new Error(`Unsupported Windows architecture '${arch}'. Supported: x64.`);
  }
  if (platform === 'darwin') {
    if (arch === 'arm64') return 'oss-cad-suite-darwin-arm64-';
    if (arch === 'x64') return 'oss-cad-suite-darwin-x64-';
    throw new Error(`Unsupported macOS architecture '${arch}'. Supported: arm64, x64.`);
  }
  throw new Error(`Unsupported platform '${platform}' (${arch}).`);
}

export function selectReleaseAsset(assets, platform = process.platform, arch = process.arch) {
  const prefix = resolveOssCadPlatformPrefix(platform, arch);
  const matching = (assets || []).filter(
    (a) => typeof a?.name === 'string' && a.name.startsWith(prefix) && typeof a.browser_download_url === 'string'
  );
  if (matching.length === 0) {
    throw new Error(`No OSS CAD Suite release asset matched prefix '${prefix}'.`);
  }
  // Prefer .tgz / .tar.gz / .zip over .exe on Windows when available, otherwise use .exe SFX
  const extOrder = platform === 'win32' ? ['.tgz', '.tar.gz', '.zip', '.exe'] : ['.tgz', '.tar.gz', '.zip'];
  for (const ext of extOrder) {
    const found = matching.find((a) => a.name.endsWith(ext));
    if (found) return found;
  }
  return matching[0];
}

function parseCliArgs(argv) {
  const opts = {
    force: false,
    url: process.env.OSS_CAD_URL || '',
    targetDir: path.resolve(process.cwd(), 'tools', 'oss-cad-suite'),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--force' || arg === '-f') opts.force = true;
    else if (arg === '--url' && argv[i + 1]) opts.url = argv[++i];
    else if (arg.startsWith('--url=')) opts.url = arg.slice('--url='.length);
    else if (arg === '--target' && argv[i + 1]) opts.targetDir = path.resolve(argv[++i]);
    else if (arg.startsWith('--target=')) opts.targetDir = path.resolve(arg.slice('--target='.length));
  }
  return opts;
}

function findSuiteRoot(extractDir) {
  if (fs.existsSync(path.join(extractDir, 'bin'))) return extractDir;
  const nested = path.join(extractDir, 'oss-cad-suite');
  if (fs.existsSync(path.join(nested, 'bin'))) return nested;
  for (const entry of fs.readdirSync(extractDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const candidate = path.join(extractDir, entry.name);
      if (fs.existsSync(path.join(candidate, 'bin'))) return candidate;
    }
  }
  return null;
}

function verifyInstalledBinaries(targetDir) {
  const binDir = path.join(targetDir, 'bin');
  const libDir = path.join(targetDir, 'lib');
  const env = { ...process.env };
  const mergedPath = [binDir, fs.existsSync(libDir) ? libDir : null, env.PATH || env.Path || '']
    .filter(Boolean)
    .join(path.delimiter);
  env.PATH = mergedPath;
  if (process.platform === 'win32') env.Path = mergedPath;
  env.YOSYSHQ_ROOT = targetDir;

  const tools = [
    ['yosys', ['-V']],
    ['nextpnr-ecp5', ['--version']],
    ['ecppack', ['--version']],
    ['openFPGALoader', ['--version']],
  ];

  console.log('\n[MY FPGA STUDIO] Verifying installed OSS CAD Suite binaries:');
  let allOk = true;
  for (const [tool, args] of tools) {
    const exeName = process.platform === 'win32' ? `${tool}.exe` : tool;
    const toolPath = path.join(binDir, exeName);
    if (!fs.existsSync(toolPath)) {
      console.error(`  [FAIL] Missing ${toolPath}`);
      allOk = false;
      continue;
    }
    try {
      const res = spawnSync(toolPath, args, { env, encoding: 'utf8', timeout: 8000 });
      const firstLine = `${res.stdout || ''}\n${res.stderr || ''}`
        .split(/\r?\n/)
        .find((l) => l.trim().length > 0);
      if (res.status === 0) {
        console.log(`  [OK] ${tool}: ${firstLine?.trim() || toolPath}`);
      } else {
        console.warn(`  [WARN] ${tool} exited ${res.status}: ${firstLine?.trim() || 'no output'}`);
        allOk = false;
      }
    } catch (err) {
      console.error(`  [FAIL] ${tool}: ${err.message}`);
      allOk = false;
    }
  }
  return allOk;
}

async function downloadFile(url, destPath) {
  const headers = { 'User-Agent': 'my-fpga-studio-installer' };
  const res = await fetch(url, { headers, redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download ${url} (HTTP ${res.status} ${res.statusText})`);
  }
  const totalBytes = Number(res.headers.get('content-length') || 0);
  let downloaded = 0;
  let lastLoggedPct = -10;

  const fileStream = fs.createWriteStream(destPath);
  const webReader = Readable.fromWeb(res.body);
  webReader.on('data', (chunk) => {
    downloaded += chunk.length;
    if (totalBytes > 0) {
      const pct = Math.floor((downloaded / totalBytes) * 100);
      if (pct >= lastLoggedPct + 10) {
        lastLoggedPct = pct;
        const mb = (downloaded / (1024 * 1024)).toFixed(1);
        const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
        process.stdout.write(`\r  Downloading: ${pct}% (${mb} / ${totalMb} MB)`);
      }
    }
  });
  await finished(webReader.pipe(fileStream));
  if (totalBytes > 0) process.stdout.write('\n');
}

function extractArchive(archivePath, extractDir) {
  fs.mkdirSync(extractDir, { recursive: true });
  const lower = archivePath.toLowerCase();

  if (lower.endsWith('.tgz') || lower.endsWith('.tar.gz')) {
    execFileSync('tar', ['-xzf', archivePath, '-C', extractDir], { stdio: 'inherit' });
    return;
  }

  if (lower.endsWith('.exe')) {
    if (process.platform !== 'win32') {
      throw new Error('Windows .exe SFX archive can only be extracted on Windows.');
    }
    // YosysHQ Windows SFX uses 7-Zip SFX (-y -o<dir>, no space after -o)
    execFileSync(archivePath, ['-y', `-o${extractDir}`], { stdio: 'inherit' });
    return;
  }

  if (lower.endsWith('.zip')) {
    if (process.platform === 'win32') {
      execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-Command',
          `Expand-Archive -Path '${archivePath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
        ],
        { stdio: 'inherit' }
      );
    } else {
      execFileSync('unzip', ['-q', archivePath, '-d', extractDir], { stdio: 'inherit' });
    }
    return;
  }

  throw new Error(`Unsupported archive extension for '${archivePath}'.`);
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const yosysCheck = path.join(
    opts.targetDir,
    'bin',
    process.platform === 'win32' ? 'yosys.exe' : 'yosys'
  );

  if (fs.existsSync(yosysCheck) && !opts.force) {
    console.log(`[MY FPGA STUDIO] OSS CAD Suite already installed at ${opts.targetDir}`);
    verifyInstalledBinaries(opts.targetDir);
    return;
  }

  let downloadUrl = opts.url;
  let assetName = path.basename(downloadUrl || '');

  if (!downloadUrl) {
    console.log(`[MY FPGA STUDIO] Querying latest OSS CAD Suite release (${process.platform}/${process.arch})...`);
    const relRes = await fetch(GITHUB_LATEST_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'my-fpga-studio-installer',
      },
    });
    if (!relRes.ok) {
      throw new Error(`GitHub API error HTTP ${relRes.status}: ${await relRes.text()}`);
    }
    const release = await relRes.json();
    const asset = selectReleaseAsset(release.assets, process.platform, process.arch);
    downloadUrl = asset.browser_download_url;
    assetName = asset.name;
    console.log(`[MY FPGA STUDIO] Selected release ${release.tag_name}: ${assetName}`);
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oss-cad-setup-'));
  const archivePath = path.join(tmpRoot, assetName || 'oss-cad-suite.tgz');
  const extractDir = path.join(tmpRoot, 'extracted');

  try {
    console.log(`[MY FPGA STUDIO] Downloading from ${downloadUrl}`);
    await downloadFile(downloadUrl, archivePath);

    console.log(`[MY FPGA STUDIO] Extracting ${assetName}...`);
    extractArchive(archivePath, extractDir);

    const detectedRoot = findSuiteRoot(extractDir);
    if (!detectedRoot) {
      throw new Error(`Extracted archive did not contain a valid bin/ directory under ${extractDir}.`);
    }

    if (fs.existsSync(opts.targetDir)) {
      fs.rmSync(opts.targetDir, { recursive: true, force: true });
    }
    fs.mkdirSync(path.dirname(opts.targetDir), { recursive: true });

    try {
      fs.renameSync(detectedRoot, opts.targetDir);
    } catch {
      // Cross-device fallback (e.g. /tmp -> project mount)
      fs.cpSync(detectedRoot, opts.targetDir, { recursive: true });
    }

    console.log(`[MY FPGA STUDIO] Installed OSS CAD Suite to ${opts.targetDir}`);
    const ok = verifyInstalledBinaries(opts.targetDir);
    if (!ok) {
      process.exitCode = 1;
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('install-oss-cad.mjs')) {
  main().catch((err) => {
    console.error(`\n[ERROR] OSS CAD Suite setup failed: ${err.message}`);
    process.exit(1);
  });
}
