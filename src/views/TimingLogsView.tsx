import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Download, Info, ShieldAlert } from 'lucide-react';
import { BuildJobRecord, BridgeState, FpgaProject } from '../types/fpga';
import { downloadTextFile } from '../utils/codeGenerators';

interface TimingLogsViewProps {
  project: FpgaProject;
  buildJobs?: BuildJobRecord[];
  bridge?: BridgeState;
}

type LogTab = 'yosys' | 'nextpnr' | 'ecppack' | 'openFPGALoader';

export const TimingLogsView: React.FC<TimingLogsViewProps> = ({ project, buildJobs = [], bridge }) => {
  const [logTab, setLogTab] = useState<LogTab>('yosys');
  const rep = project.buildReport;
  const hardwareHints = rep.hardwareHints?.length
    ? rep.hardwareHints
    : (bridge?.doctor?.hints || []).filter((h) => h.severity !== 'info');

  const isHardwareBuild = rep.runner === 'local-bridge' || rep.runner === 'host-toolchain';
  const isPreflight = rep.runner === 'preflight';
  const isIdle = rep.status === 'idle';
  const isRunning = rep.status === 'running';

  const lutPct = Math.min(100, (rep.lutsUsed / rep.lutsTotal) * 100);
  const ebrPct = Math.min(100, (rep.ebrUsed / rep.ebrTotal) * 100);
  const pllPct = Math.min(100, (rep.pllUsed / rep.pllTotal) * 100);
  const timingPass = isHardwareBuild && rep.achievedFreqMhz >= rep.targetFreqMhz && rep.achievedFreqMhz > 0;

  const activeLogLines = rep.logs[logTab] || [];
  const diagnostics = rep.diagnostics || [];
  const logPreRef = useRef<HTMLPreElement | null>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const el = logPreRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [logTab, activeLogLines.length]);

  const statusBadge = (() => {
    if (isRunning) return { label: 'RUNNING', cls: 'bg-amber-500 text-white' };
    if (rep.status === 'error') return { label: 'FAILED', cls: 'bg-rose-600 text-white' };
    if (isHardwareBuild && rep.status === 'success') {
      return timingPass
        ? { label: 'P&R PASS', cls: 'bg-[#2E7D32] text-white' }
        : { label: 'TIMING FAIL', cls: 'bg-rose-600 text-white' };
    }
    if (isPreflight && rep.status === 'success') {
      return { label: 'PRE-FLIGHT OK', cls: 'bg-[#00979D] text-white' };
    }
    return { label: 'NOT BUILT', cls: 'bg-slate-200 text-slate-700' };
  })();

  return (
    <div className="h-full overflow-y-auto bg-[#F8FAFC] p-5 space-y-5">
      {/* Top 4 Summary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 max-w-[1440px] mx-auto">
        <div className="rounded-lg border border-[#DCE0E4] bg-white p-4">
          <div className="text-[13px] font-semibold text-slate-800">
            {isPreflight ? 'Catalog LUT4 Estimate' : 'LUT4 Usage'}
          </div>
          <div className="mt-1.5 text-[20px] font-bold text-slate-900 font-mono tabular-nums">
            {isIdle
              ? '— / 24,288'
              : `${rep.lutsUsed.toLocaleString()} / ${rep.lutsTotal.toLocaleString()} (${lutPct.toFixed(1)}%)`}
          </div>
          <div className="mt-3 h-2 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
            <div
              className="h-full bg-[#00979D] rounded-full transition-all"
              style={{ width: `${isIdle ? 0 : Math.max(2, lutPct)}%` }}
            />
          </div>
          <div className="mt-2 text-[12px] text-slate-500">
            {isHardwareBuild ? 'Measured by Yosys/nextpnr' : 'Lattice LFE5U-25F'}
          </div>
        </div>

        <div className="rounded-lg border border-[#DCE0E4] bg-white p-4">
          <div className="text-[13px] font-semibold text-slate-800">
            {isPreflight ? 'Catalog DP16KD Estimate' : 'EBR DP16KD'}
          </div>
          <div className="mt-1.5 text-[20px] font-bold text-slate-900 font-mono tabular-nums">
            {isIdle ? '— / 56' : `${rep.ebrUsed} / ${rep.ebrTotal} (${ebrPct.toFixed(1)}%)`}
          </div>
          <div className="mt-3 h-2 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
            <div
              className="h-full bg-[#00979D] rounded-full transition-all"
              style={{ width: `${isIdle || rep.ebrUsed === 0 ? 0 : Math.max(2, ebrPct)}%` }}
            />
          </div>
          <div className="mt-2 text-[12px] text-slate-500">Block RAM Units (18Kb)</div>
        </div>

        <div className="rounded-lg border border-[#DCE0E4] bg-white p-4">
          <div className="text-[13px] font-semibold text-slate-800">EHXPLLL Primitives</div>
          <div className="mt-1.5 text-[20px] font-bold text-slate-900 font-mono tabular-nums">
            {isIdle ? '— / 2' : `${rep.pllUsed} / ${rep.pllTotal} (${pllPct.toFixed(0)}%)`}
          </div>
          <div className="mt-3 h-2 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
            <div
              className="h-full bg-[#E47128] rounded-full transition-all"
              style={{ width: `${isIdle || rep.pllUsed === 0 ? 0 : Math.max(2, pllPct)}%` }}
            />
          </div>
          <div className="mt-2 text-[12px] text-slate-500">Phase-Locked Loops</div>
        </div>

        <div className="rounded-lg border border-[#DCE0E4] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-semibold text-slate-800">Clock Timing (STA)</span>
            <span className={`rounded px-2 py-0.5 text-[10.5px] font-bold tracking-wide ${statusBadge.cls}`}>
              {statusBadge.label}
            </span>
          </div>
          <div className="mt-1.5 text-[20px] font-bold text-slate-900 font-mono tabular-nums">
            {isHardwareBuild && rep.achievedFreqMhz > 0
              ? `${rep.achievedFreqMhz.toFixed(1)} MHz`
              : isPreflight
              ? 'Needs Bridge'
              : 'Not Run'}
          </div>
          <div className="mt-2 text-[12px] text-slate-500 tabular-nums">
            Target {rep.targetFreqMhz.toFixed(1)} MHz
          </div>
          <div className="text-[12px] text-slate-500 tabular-nums font-mono">
            {isHardwareBuild && rep.achievedFreqMhz > 0
              ? `WNS: ${rep.wnsNs >= 0 ? '+' : ''}${rep.wnsNs.toFixed(2)} ns`
              : rep.lastRunAt
              ? `Last run: ${rep.lastRunAt}`
              : 'Run Verify (Yosys) to check'}
          </div>
        </div>
      </div>

      {/* Hardware / Toolchain Actionable Status Banner */}
      {hardwareHints.length > 0 && (
        <div className="max-w-[1440px] mx-auto space-y-2">
          {hardwareHints.map((hint, idx) => (
            <div
              key={`${hint.code}-${idx}`}
              className={`rounded-lg border px-4 py-3 text-xs flex items-start gap-2.5 ${
                hint.severity === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-900'
                  : hint.severity === 'warning'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              {hint.severity === 'info' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    hint.severity === 'error' ? 'text-rose-600' : 'text-amber-600'
                  }`}
                />
              )}
              <div>
                <div className="font-semibold">
                  {hint.title}{' '}
                  <span className="font-mono text-[10.5px] opacity-75">[{hint.code}]</span>
                </div>
                <div className="mt-0.5 leading-relaxed">{hint.detail}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Static Pre-Flight Diagnostics Panel */}
      {diagnostics.length > 0 && (
        <div className="max-w-[1440px] mx-auto rounded-lg border border-[#DCE0E4] bg-white p-4">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-slate-900 mb-2.5">
            <ShieldAlert className="w-4 h-4 text-[#00979D]" />
            <span>Static RTL, Netlist &amp; LPF Diagnostics ({diagnostics.length})</span>
          </div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {diagnostics.map((d, idx) => (
              <div
                key={idx}
                className={`flex items-start gap-2 rounded border px-3 py-2 text-xs ${
                  d.severity === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-900'
                    : d.severity === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                {d.severity === 'error' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                ) : d.severity === 'warning' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-mono font-semibold mr-1.5">[{d.source}]</span>
                  <span>{d.message}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Split Panels: Critical Path STA + Toolchain Logs */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 max-w-[1440px] mx-auto">
        <div className="xl:col-span-6 rounded-lg border border-[#DCE0E4] bg-white p-5 flex flex-col gap-5">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900">
              Critical Path Timing Analysis (nextpnr-ecp5)
            </h3>
            <div className="mt-1.5 mb-3 text-[12.5px] font-mono text-slate-600 tabular-nums">
              {isHardwareBuild && rep.achievedFreqMhz > 0 ? (
                <>
                  WNS:{' '}
                  <span className="font-semibold text-slate-900">
                    {rep.wnsNs >= 0 ? '+' : ''}
                    {rep.wnsNs.toFixed(2)} ns
                  </span>
                  <span className="mx-2 text-slate-300">|</span>
                  TNS: <span className="font-semibold text-slate-900">{rep.tnsNs.toFixed(2)} ns</span>
                  {rep.bitstreamBytes > 0 && (
                    <>
                      <span className="mx-2 text-slate-300">|</span>
                      Bitstream:{' '}
                      <span className="font-semibold text-slate-900">
                        {rep.bitstreamBytes.toLocaleString()} B
                      </span>
                    </>
                  )}
                </>
              ) : (
                <span>
                  Measured STA critical paths populate when synthesized with real{' '}
                  <code className="text-slate-800">nextpnr-ecp5</code> via Local Bridge.
                </span>
              )}
            </div>

            <div className="overflow-x-auto border border-[#E2E8F0] rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-slate-600 font-semibold">
                    <th className="py-2 px-3">Source</th>
                    <th className="py-2 px-3">Destination</th>
                    <th className="py-2 px-3 text-right">Delay (ns)</th>
                    <th className="py-2 px-3 text-right">Slack (ns)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {rep.criticalPaths.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        {isPreflight
                          ? 'Pre-Flight check passed. Connect Local Bridge (ws://127.0.0.1:8765) for real nextpnr-ecp5 STA paths.'
                          : 'No hardware place & route paths recorded yet.'}
                      </td>
                    </tr>
                  ) : (
                    rep.criticalPaths.map((path, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-800">
                          {path.source}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-800">
                          {path.destination}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800">
                          {path.delayNs.toFixed(2)} ns
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono tabular-nums font-medium ${
                            path.slackNs >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {path.slackNs >= 0 ? '+' : ''}
                          {path.slackNs.toFixed(2)} ns
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* SQLite Build History */}
          <div>
            <div className="flex items-center gap-2 mb-2.5">
              <Clock className="w-4 h-4 text-[#00979D]" />
              <h4 className="text-[14px] font-semibold text-slate-900">
                Build &amp; Flash History (SQLite)
              </h4>
            </div>
            <div className="overflow-x-auto border border-[#E2E8F0] rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-slate-600 font-semibold">
                    <th className="py-2 px-3">Action</th>
                    <th className="py-2 px-3">Runner</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3 text-right">Fmax / Bytes</th>
                    <th className="py-2 px-3 text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {buildJobs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-5 text-center text-slate-500">
                        No build jobs recorded in SQLite yet.
                      </td>
                    </tr>
                  ) : (
                    buildJobs.slice(0, 8).map((job) => (
                      <tr key={job.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-mono font-semibold text-slate-800">
                          {job.action}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-600">
                          {job.runner}
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                              job.status === 'success'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {job.status === 'success' && <CheckCircle2 className="w-3 h-3" />}
                            {job.status}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                          {job.achievedFreqMhz
                            ? `${job.achievedFreqMhz.toFixed(1)} MHz`
                            : job.bitstreamBytes
                            ? `${job.bitstreamBytes.toLocaleString()} B`
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[11px] text-slate-500">
                          {job.createdAt.replace('T', ' ').slice(0, 19)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Tabbed Build Console & Logs */}
        <div className="xl:col-span-6 rounded-lg border border-[#DCE0E4] bg-white p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[15px] font-semibold text-slate-900">Build Console &amp; Logs</h3>
            <button
              onClick={() => downloadTextFile(`${project.name}_${logTab}.log`, activeLogLines.join('\n'))}
              className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Save Log
            </button>
          </div>

          <div className="flex items-center gap-4 border-b border-[#E2E8F0] mb-3 overflow-x-auto">
            {(
              [
                { id: 'yosys', label: 'Yosys / Pre-Flight' },
                { id: 'nextpnr', label: 'nextpnr-ecp5 (P&R)' },
                { id: 'ecppack', label: 'ecppack' },
                { id: 'openFPGALoader', label: 'openFPGALoader' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setLogTab(tab.id)}
                className={`pb-2 text-[12.5px] font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  logTab === tab.id
                    ? 'border-[#00979D] text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <pre
            ref={logPreRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
              stickToBottomRef.current = dist <= 48;
            }}
            className="flex-1 rounded-md border border-[#E2E8F0] bg-[#0F172A] p-3.5 font-mono text-[11.5px] text-slate-200 min-h-[300px] max-h-[460px] overflow-y-auto leading-relaxed whitespace-pre-wrap"
          >
            {activeLogLines.length > 0
              ? activeLogLines.join('\n')
              : logTab === 'openFPGALoader'
              ? "[INFO] No openFPGALoader output yet. Run Build (Yosys/P&R) then click 'Flash' (or run JTAG Detect inside Toolchain Bridge)."
              : `[INFO] No ${logTab} output yet. Click 'Verify (Pre-Flight)' or 'Build (Yosys/P&R)' in the toolbar.`}
          </pre>
        </div>
      </div>
    </div>
  );
};
