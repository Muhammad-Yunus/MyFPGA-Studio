import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Plug,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Wrench,
  X,
} from 'lucide-react';
import { BridgeState, FlashOptions, JtagDetectResult } from '../types/fpga';
import { BRIDGE_NODE_SCRIPT, BRIDGE_PYTHON_SCRIPT } from '../utils/localBridge';
import { downloadTextFile } from '../utils/codeGenerators';

interface BridgeModalProps {
  open: boolean;
  onClose: () => void;
  bridge: BridgeState;
  flashOptions: FlashOptions;
  onChangeFlashOptions: (opts: FlashOptions) => void;
  onConnect: (url: string) => void;
  onDisconnect: () => void;
  detectResult?: JtagDetectResult | null;
  detecting?: boolean;
  onRunDetect?: () => void;
  onRefreshDoctor?: () => void;
}

export const BridgeModal: React.FC<BridgeModalProps> = ({
  open,
  onClose,
  bridge,
  flashOptions,
  onChangeFlashOptions,
  onConnect,
  onDisconnect,
  detectResult,
  detecting = false,
  onRunDetect,
  onRefreshDoctor,
}) => {
  const [url, setUrl] = useState(bridge.url || 'ws://127.0.0.1:8765');
  const [scriptTab, setScriptTab] = useState<'node' | 'python'>('node');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const activeScript = scriptTab === 'node' ? BRIDGE_NODE_SCRIPT : BRIDGE_PYTHON_SCRIPT;
  const activeFilename = scriptTab === 'node' ? 'bridge.js' : 'bridge.py';
  const doctor = bridge.doctor;

  const handleCopy = () => {
    navigator.clipboard.writeText(activeScript);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
      <div className="w-full max-w-2xl rounded-lg border border-[#DCE0E4] bg-white shadow-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#DCE0E4] bg-[#F4F6F7] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Plug className="w-4 h-4 text-[#00979D]" />
            <h2 className="text-[15px] font-semibold text-slate-800">
              Open-Source FPGA Toolchain &amp; JTAG Bridge
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          <div className="rounded-md border border-[#DCE0E4] bg-[#F8FAFC] p-3.5 text-[13px] text-slate-600">
            <p className="leading-relaxed">
              Browser Pre-Flight validates Verilog-2001 syntax, netlist wiring, LPF pins, and PLL bounds directly.
              Use the Host OSS CAD Suite (under <code className="font-mono text-xs text-slate-800">tools/oss-cad-suite</code>) or
              connect this local WebSocket bridge daemon to run{' '}
              <code className="font-mono text-xs text-slate-800">yosys</code>,{' '}
              <code className="font-mono text-xs text-slate-800">nextpnr-ecp5</code>,{' '}
              <code className="font-mono text-xs text-slate-800">ecppack</code>, and{' '}
              <code className="font-mono text-xs text-slate-800">openFPGALoader</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="text-xs font-medium text-slate-600 whitespace-nowrap">
              WebSocket Endpoint
            </label>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="flex-1 min-w-[220px] rounded border border-[#DCE0E4] bg-white px-3 py-1.5 font-mono text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
            />
            {bridge.connected ? (
              <button
                onClick={onDisconnect}
                className="rounded border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 whitespace-nowrap shrink-0"
              >
                Disconnect
              </button>
            ) : (
              <button
                onClick={() => onConnect(url)}
                disabled={bridge.connecting}
                className="flex items-center gap-1.5 rounded bg-[#00979D] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#007F85] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${bridge.connecting ? 'animate-spin' : ''}`} />
                {bridge.connecting ? 'Connecting...' : 'Connect Bridge'}
              </button>
            )}
          </div>

          {(bridge.connected || bridge.hostToolchainAvailable) && bridge.toolchainVersions && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-3 space-y-1.5">
              <div className="text-xs font-semibold text-emerald-900">
                {bridge.connected ? 'Local Bridge Tool Versions Detected' : 'Host Server Toolchain Ready'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[11px] text-emerald-800">
                <div>yosys: {bridge.toolchainVersions.yosys || 'unknown'}</div>
                <div>nextpnr-ecp5: {bridge.toolchainVersions.nextpnr || 'unknown'}</div>
                <div>ecppack: {bridge.toolchainVersions.ecppack || 'missing'}</div>
                <div>openFPGALoader: {bridge.toolchainVersions.openFPGALoader || 'missing'}</div>
              </div>
            </div>
          )}

          {/* Toolchain Doctor & JTAG Detect */}
          <div className="rounded-md border border-[#DCE0E4] bg-white p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Wrench className="w-3.5 h-3.5 text-[#00979D]" />
                <span>Toolchain Doctor &amp; JTAG Chain Detect</span>
              </div>
              <div className="flex items-center gap-2">
                {onRefreshDoctor && (
                  <button
                    type="button"
                    onClick={onRefreshDoctor}
                    className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Re-Scan
                  </button>
                )}
                {onRunDetect && (
                  <button
                    type="button"
                    onClick={onRunDetect}
                    disabled={detecting}
                    className="inline-flex items-center gap-1.5 rounded bg-[#00979D] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#007F85] disabled:opacity-60"
                  >
                    <Activity className={`w-3 h-3 ${detecting ? 'animate-spin' : ''}`} />
                    {detecting ? 'Detecting...' : 'Run JTAG Detect'}
                  </button>
                )}
              </div>
            </div>

            {doctor && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded bg-[#F8FAFC] border border-[#E2E8F0] p-2.5 text-[11px] text-slate-700 font-mono">
                <div>
                  Suite Root:{' '}
                  <span className="font-semibold text-slate-900">
                    {doctor.foundLocalSuite ? doctor.ossCadSuiteRoot || 'tools/oss-cad-suite' : 'System PATH'}
                  </span>
                </div>
                <div>
                  Board Support:{' '}
                  <span className="font-semibold text-slate-900">
                    {doctor.boardsSupport.colorlight5a75e
                      ? 'colorlight-5a-75e'
                      : doctor.boardsSupport.colorlight
                      ? 'colorlight'
                      : 'ft2232 + LFE5U-25F fallback'}
                  </span>
                </div>
                <div>
                  USB Programmer:{' '}
                  <span className="font-semibold text-slate-900">{doctor.ftdiMode}</span>
                </div>
                <div>
                  Loader Bin:{' '}
                  <span className="font-semibold text-slate-900 truncate">
                    {doctor.resolvedPaths.openFPGALoader || 'not found'}
                  </span>
                </div>
              </div>
            )}

            {detectResult && (
              <div
                className={`rounded border p-2.5 text-xs space-y-1.5 ${
                  detectResult.success
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-rose-200 bg-rose-50 text-rose-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {detectResult.success ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                    )}
                    Status: {detectResult.status}
                  </span>
                  <span className="font-mono text-[11px]">
                    IDCODE: {detectResult.idcodes.join(', ') || 'none'} (exp {detectResult.expectedIdcode})
                  </span>
                </div>
                {detectResult.hints.map((h, i) => (
                  <div key={i} className="text-[11px] leading-snug">
                    <strong>{h.title}:</strong> {h.detail}
                  </div>
                ))}
              </div>
            )}
          </div>

          {bridge.lastError && !bridge.connected && (
            <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {bridge.lastError}
            </div>
          )}

          {/* JTAG / openFPGALoader Flash Configuration */}
          <div className="rounded-md border border-[#DCE0E4] bg-white p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Cpu className="w-3.5 h-3.5 text-[#00979D]" />
                <span>Hardware Flash Settings (openFPGALoader)</span>
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(flashOptions.icestudioCompat)}
                  onChange={(e) =>
                    onChangeFlashOptions({
                      ...flashOptions,
                      icestudioCompat: e.target.checked,
                      cable: e.target.checked && flashOptions.cable === 'auto' ? 'ft2232' : flashOptions.cable,
                    })
                  }
                  className="rounded border-slate-300 text-[#00979D] focus:ring-[#00979D]"
                />
                Icestudio-Compatible Mode
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Target Memory
                </label>
                <select
                  value={flashOptions.mode}
                  onChange={(e) =>
                    onChangeFlashOptions({
                      ...flashOptions,
                      mode: e.target.value as FlashOptions['mode'],
                    })
                  }
                  className="w-full rounded border border-[#DCE0E4] bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
                >
                  <option value="sram">ECP5 SRAM (Fast Volatile Load)</option>
                  <option value="flash">Onboard SPI Flash (-f Persistent)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  JTAG Programmer Cable
                </label>
                <select
                  value={flashOptions.cable}
                  onChange={(e) =>
                    onChangeFlashOptions({
                      ...flashOptions,
                      cable: e.target.value,
                    })
                  }
                  className="w-full rounded border border-[#DCE0E4] bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
                >
                  <option value="auto">auto (board default)</option>
                  <option value="ft2232">ft2232 (FT2232H / Colorlight JTAG)</option>
                  <option value="ft232">ft232</option>
                  <option value="cmsisdap">cmsisdap</option>
                  <option value="dirtyJtag">dirtyJtag</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  JTAG Clock Frequency (--freq)
                </label>
                <select
                  value={flashOptions.freqHz ?? 100000}
                  onChange={(e) =>
                    onChangeFlashOptions({
                      ...flashOptions,
                      freqHz: Number(e.target.value) || 100000,
                    })
                  }
                  className="w-full rounded border border-[#DCE0E4] bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
                >
                  <option value={100000}>100 kHz (100000 Hz — Safe / Long Wires)</option>
                  <option value={500000}>500 kHz (500000 Hz)</option>
                  <option value={1000000}>1 MHz (1000000 Hz)</option>
                  <option value={6000000}>6 MHz (6000000 Hz — Fast)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    --pins (TDI:TDO:TCK:TMS)
                  </label>
                  <input
                    type="text"
                    placeholder="Optional e.g. 1:2:0:3"
                    value={flashOptions.pins || ''}
                    onChange={(e) =>
                      onChangeFlashOptions({
                        ...flashOptions,
                        pins: e.target.value,
                      })
                    }
                    className="w-full rounded border border-[#DCE0E4] bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    --cable-index
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    placeholder="Auto"
                    value={flashOptions.cableIndex ?? ''}
                    onChange={(e) =>
                      onChangeFlashOptions({
                        ...flashOptions,
                        cableIndex: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    className="w-full rounded border border-[#DCE0E4] bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Pre-Flash Colorlight 5A-75E Hardware Checklist */}
            <div className="rounded border border-slate-200 bg-[#F8FAFC] p-2.5 text-[11px] text-slate-600 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                <ShieldCheck className="w-3.5 h-3.5 text-[#00979D]" />
                <span>Colorlight 5A-75E Pre-Flash Hardware Checklist</span>
              </div>
              <ul className="list-disc pl-4 space-y-0.5 leading-snug">
                <li>Power Colorlight with external <strong>5V supply</strong> (USB JTAG alone does not power the board).</li>
                <li>Set FT2232H <strong>VIO jumper to 3.3V</strong> and wire a common <strong>GND</strong> to J34/J33.</li>
                <li>Confirm JTAG header mapping: <strong>TCK=J27, TDI=J32, TDO=J30, TMS=J31</strong> (short wires, optional 1k–10k TDO pull-up to 3.3V if TDO stuck at 0).</li>
                <li>Close <strong>Icestudio</strong> or serial monitors; bind FT2232H Interface 0 to <strong>libusbK</strong> (Windows).</li>
              </ul>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1 rounded bg-[#F1F5F9] p-1">
                <button
                  onClick={() => setScriptTab('node')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    scriptTab === 'node' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Node.js (bridge.js)
                </button>
                <button
                  onClick={() => setScriptTab('python')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    scriptTab === 'python' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Python (bridge.py)
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={() => downloadTextFile(activeFilename, activeScript)}
                  className="flex items-center gap-1.5 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download {activeFilename}
                </button>
              </div>
            </div>

            <div className="rounded border border-[#DCE0E4] bg-[#0F172A] p-3 text-[11px] font-mono text-slate-200 max-h-52 overflow-y-auto leading-relaxed">
              <div className="flex items-center gap-1.5 text-slate-400 mb-2 pb-1.5 border-b border-slate-800">
                <Terminal className="w-3.5 h-3.5 text-[#00979D]" />
                <span>
                  {scriptTab === 'node'
                    ? 'npm install ws && node bridge.js'
                    : 'pip install websockets && python3 bridge.py'}
                </span>
              </div>
              <pre className="whitespace-pre-wrap">{activeScript}</pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
