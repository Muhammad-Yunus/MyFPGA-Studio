import React, { useMemo, useState } from 'react';
import { Check, Copy, Plus, RotateCcw } from 'lucide-react';
import { FpgaProject, PllConfig } from '../types/fpga';
import { solveEcp5Pll } from '../utils/pllSolver';

interface PllWizardViewProps {
  project: FpgaProject;
  onUpdateProject: (updater: (prev: FpgaProject) => FpgaProject, logMsg?: string) => void;
  onAddPllBlockToCanvas: (pllVerilog: string, params: Record<string, number>) => void;
}

export const PllWizardView: React.FC<PllWizardViewProps> = ({
  project,
  onUpdateProject,
  onAddPllBlockToCanvas,
}) => {
  const [showLpf, setShowLpf] = useState(false);
  const [copied, setCopied] = useState(false);

  const pll = project.pllConfig;
  const solution = useMemo(() => solveEcp5Pll(pll), [pll]);

  const updatePll = (fn: (prev: PllConfig) => PllConfig) => {
    onUpdateProject((p) => ({
      ...p,
      pllConfig: fn(p.pllConfig),
    }));
  };

  const handleReset = () => {
    onUpdateProject(
      (p) => ({
        ...p,
        pllConfig: {
          clkinFreqMhz: 25.0,
          clkinPin: p.pllConfig.clkinPin || 'P6',
          feedbackMode: 'CLKOP',
          outputs: [
            { id: 'CLKOP', label: 'CLKOP (Primary Output)', enabled: true, targetFreqMhz: 50.0, phaseDeg: 0 },
            { id: 'CLKOS', label: 'CLKOS (Secondary Output)', enabled: true, targetFreqMhz: 25.0, phaseDeg: 0 },
            { id: 'CLKOS2', label: 'CLKOS2 (Output 2)', enabled: false, targetFreqMhz: 100.0, phaseDeg: 0 },
            { id: 'CLKOS3', label: 'CLKOS3 (Output 3)', enabled: false, targetFreqMhz: 12.5, phaseDeg: 0 },
          ],
        },
      }),
      'Reset EHXPLLL configurator to Colorlight 5A-75E defaults (25 -> 50 MHz).'
    );
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(showLpf ? solution.lpfHint : solution.verilog);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleAddToCanvas = () => {
    onAddPllBlockToCanvas(solution.verilog, {
      CLKI_DIV: solution.clkiDiv,
      CLKFB_DIV: solution.clkfbDiv,
      CLKOP_DIV: solution.outputs[0]?.divider || 12,
      CLKOS_DIV: solution.outputs[1]?.divider || 24,
      CLKOS2_DIV: solution.outputs[2]?.divider || 6,
    });
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F8FAFC] p-5">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch max-w-[1440px] mx-auto">
        {/* Left Card: EHXPLLL Frequency & Divider Configurator */}
        <div className="xl:col-span-6 rounded-lg border border-[#DCE0E4] bg-white p-5 flex flex-col justify-between">
          <div className="space-y-5">
            <h3 className="text-[16px] font-semibold text-slate-900">
              EHXPLLL Frequency &amp; Divider Configurator
            </h3>

            <div>
              <div className="text-[13px] font-semibold text-slate-800 mb-2">Input Reference Clock</div>
              <div className="flex items-center gap-3">
                <label className="text-[13px] text-slate-600">CLKIN Frequency:</label>
                <input
                  type="number"
                  step="0.5"
                  min={3.125}
                  max={400}
                  value={pll.clkinFreqMhz}
                  onChange={(e) =>
                    updatePll((c) => ({ ...c, clkinFreqMhz: Number(e.target.value) || 25 }))
                  }
                  className="w-24 rounded border border-[#CBD5E1] px-2.5 py-1 font-mono text-[13px] text-slate-900 focus:border-[#00979D] focus:outline-none"
                />
                <span className="text-[13px] text-slate-600 font-mono">
                  MHz <span className="text-slate-400">(Pin {pll.clkinPin || 'P6'})</span>
                </span>
              </div>
            </div>

            <div className="border-t border-[#E2E8F0] pt-4">
              <div className="text-[13px] font-semibold text-slate-800 mb-2">
                PLL Settings &amp; Multipliers
              </div>
              <div className="grid grid-cols-[140px_1fr] gap-y-1.5 text-[13px]">
                <span className="text-slate-500">VCO Target Range:</span>
                <span className="font-mono text-slate-800">400 - 800 MHz</span>

                <span className="text-slate-500">VCO Calculated:</span>
                <span className="font-mono text-slate-900 tabular-nums">
                  {solution.vcoFreqMhz.toFixed(1)} MHz{' '}
                  <span className="text-slate-300 mx-1">|</span>{' '}
                  <span className={solution.primaryErrorPct < 0.05 ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                    Error: {solution.primaryErrorPct.toFixed(2)}%{' '}
                    {solution.primaryErrorPct < 0.01 ? '(Exact)' : ''}
                  </span>
                </span>

                <span className="text-slate-500">Feedback Mode:</span>
                <span className="font-mono text-slate-800">Internal ({pll.feedbackMode})</span>
              </div>
            </div>

            {/* Output Dividers Table */}
            <div className="border-t border-[#E2E8F0] pt-4 space-y-3">
              {pll.outputs.map((out, idx) => {
                const solved = solution.outputs[idx];
                const isPrimary = out.id === 'CLKOP';
                return (
                  <div
                    key={out.id}
                    className="grid grid-cols-12 items-center gap-2 pb-2.5 border-b border-[#F1F5F9] last:border-b-0"
                  >
                    <div className="col-span-5">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={out.enabled}
                          disabled={isPrimary}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            updatePll((c) => ({
                              ...c,
                              outputs: c.outputs.map((o) =>
                                o.id === out.id ? { ...o, enabled: checked } : o
                              ),
                            }));
                          }}
                          className="accent-[#00979D] w-4 h-4 rounded"
                        />
                        <span className="text-[12.5px] font-semibold text-slate-800">
                          {out.label}
                        </span>
                      </label>
                      <div className="mt-1.5 pl-6 flex items-center gap-2">
                        <input
                          type="number"
                          step="0.5"
                          min={3.5}
                          max={400}
                          disabled={!out.enabled}
                          value={out.targetFreqMhz}
                          onChange={(e) => {
                            const freq = Number(e.target.value) || 25;
                            updatePll((c) => ({
                              ...c,
                              outputs: c.outputs.map((o) =>
                                o.id === out.id ? { ...o, targetFreqMhz: freq } : o
                              ),
                            }));
                          }}
                          className="w-20 rounded border border-[#CBD5E1] px-2 py-1 font-mono text-xs text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 focus:border-[#00979D] focus:outline-none"
                        />
                        <span className="text-xs text-slate-500 font-mono">MHz</span>
                      </div>
                    </div>

                    <div className="col-span-3 font-mono text-[11.5px] text-slate-600 tabular-nums">
                      {isPrimary
                        ? `DIVD = ${solution.clkiDiv}, DIVOP = ${solved.divider}`
                        : `DIV${out.id.replace('CLK', '')} = ${solved.divider}`}
                      <div className="text-[10.5px] text-slate-400">
                        Actual: {solved.actualFreqMhz.toFixed(2)} MHz
                      </div>
                    </div>

                    <div className="col-span-2 text-center">
                      <span
                        className={`text-[11.5px] font-medium ${
                          out.enabled ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {out.enabled ? (isPrimary ? 'Active (Primary)' : 'Active') : 'Disabled'}
                      </span>
                    </div>

                    <div className="col-span-2 text-right">
                      <select
                        disabled={!out.enabled}
                        value={out.phaseDeg}
                        onChange={(e) => {
                          const deg = Number(e.target.value);
                          updatePll((c) => ({
                            ...c,
                            outputs: c.outputs.map((o) =>
                              o.id === out.id ? { ...o, phaseDeg: deg } : o
                            ),
                          }));
                        }}
                        className="rounded border border-[#DCE0E4] bg-white px-1.5 py-1 font-mono text-xs text-slate-700 disabled:opacity-50"
                      >
                        <option value={0}>0°</option>
                        <option value={90}>90°</option>
                        <option value={180}>180°</option>
                        <option value={270}>270°</option>
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[#E2E8F0] flex items-center gap-3">
            <button
              onClick={handleAddToCanvas}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#E47128] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#cf611c] transition-colors"
            >
              <Plus className="w-4 h-4" />
              Generate &amp; Add IP Block to Canvas
            </button>
            <button
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#DCE0E4] bg-white px-4 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Right Card: EHXPLLL Hardware Architecture & Generated Code */}
        <div className="xl:col-span-6 rounded-lg border border-[#DCE0E4] bg-white p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-[16px] font-semibold text-slate-900 mb-3">
              EHXPLLL Hardware Architecture &amp; Generated Code
            </h3>

            {/* Internal EHXPLLL Hardware Schematic Diagram SVG */}
            <div className="rounded-md border border-[#E2E8F0] bg-[#FAFBFD] p-4 mb-4">
              <svg viewBox="0 0 640 225" className="w-full h-auto">
                {/* Outer IP Box */}
                <rect x="92" y="14" width="430" height="190" rx="8" fill="#FFFFFF" stroke="#E47128" strokeWidth="2" />
                <path d="M92 22a8 8 0 018-8h414a8 8 0 018 8v24H92V22z" fill="#E47128" />
                <text x="108" y="36" fill="#FFFFFF" fontSize="14" fontWeight="600" fontFamily="Plus Jakarta Sans, sans-serif">
                  ecppll: System Clock
                </text>

                {/* Input Label */}
                <text x="14" y="84" fill="#334155" fontSize="12" fontFamily="JetBrains Mono, monospace">clk_in</text>
                <text x="14" y="100" fill="#64748B" fontSize="11" fontFamily="JetBrains Mono, monospace">
                  ({pll.clkinFreqMhz.toFixed(0)}MHz)
                </text>
                <line x1="65" y1="88" x2="92" y2="88" stroke="#475569" strokeWidth="1.8" />
                <circle cx="92" cy="88" r="4.5" fill="#FFFFFF" stroke="#475569" strokeWidth="1.8" />

                {/* Internal Blocks: PFD -> CP/LF -> VCO -> Divider */}
                <rect x="112" y="66" width="84" height="58" rx="5" fill="#F1F5F9" stroke="#64748B" strokeWidth="1.4" />
                <text x="154" y="85" textAnchor="middle" fill="#1E293B" fontSize="11.5" fontWeight="600">Phase</text>
                <text x="154" y="99" textAnchor="middle" fill="#1E293B" fontSize="11.5" fontWeight="600">Detector</text>
                <text x="154" y="113" textAnchor="middle" fill="#475569" fontSize="11">/ PFD</text>

                <line x1="97" y1="88" x2="112" y2="88" stroke="#475569" strokeWidth="1.6" />
                <line x1="196" y1="95" x2="218" y2="95" stroke="#475569" strokeWidth="1.6" />
                <polygon points="218,95 212,91 212,99" fill="#475569" />

                <rect x="218" y="66" width="80" height="58" rx="5" fill="#F1F5F9" stroke="#64748B" strokeWidth="1.4" />
                <text x="258" y="87" textAnchor="middle" fill="#1E293B" fontSize="11.5" fontWeight="600">Charge</text>
                <text x="258" y="101" textAnchor="middle" fill="#1E293B" fontSize="11.5" fontWeight="600">Pump</text>
                <text x="258" y="115" textAnchor="middle" fill="#475569" fontSize="11">&amp; LF</text>

                <line x1="298" y1="95" x2="320" y2="95" stroke="#475569" strokeWidth="1.6" />
                <polygon points="320,95 314,91 314,99" fill="#475569" />

                <rect x="320" y="66" width="90" height="58" rx="5" fill="#F1F5F9" stroke="#64748B" strokeWidth="1.4" />
                <text x="365" y="90" textAnchor="middle" fill="#1E293B" fontSize="12" fontWeight="700">VCO</text>
                <text x="365" y="108" textAnchor="middle" fill="#00979D" fontSize="11" fontFamily="JetBrains Mono, monospace">
                  ({solution.vcoFreqMhz.toFixed(0)} MHz)
                </text>

                <line x1="410" y1="95" x2="432" y2="95" stroke="#475569" strokeWidth="1.6" />
                <polygon points="432,95 426,91 426,99" fill="#475569" />

                <rect x="432" y="66" width="70" height="58" rx="5" fill="#F1F5F9" stroke="#64748B" strokeWidth="1.4" />
                <text x="467" y="90" textAnchor="middle" fill="#1E293B" fontSize="11.5" fontWeight="600">Divider</text>
                <text x="467" y="108" textAnchor="middle" fill="#334155" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
                  /{solution.outputs[0]?.divider || 12}
                </text>

                {/* Feedback loop */}
                <path d="M502 95h10v68H154v-39" fill="none" stroke="#64748B" strokeWidth="1.5" />
                <polygon points="154,124 150,130 158,130" fill="#64748B" />

                {/* Outputs */}
                <circle cx="522" cy="80" r="4.5" fill="#FFFFFF" stroke="#475569" strokeWidth="1.8" />
                <text x="534" y="78" fill="#1E293B" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
                  clk_out ({solution.outputs[0]?.actualFreqMhz.toFixed(0)}MHz)
                </text>
                <path d="M585 95c4-9 7-9 11 0s7 9 11 0 7-9 11 0" fill="none" stroke="#D9A73E" strokeWidth="1.8" />

                <circle cx="522" cy="126" r="4.5" fill="#FFFFFF" stroke="#475569" strokeWidth="1.8" />
                <text x="534" y="124" fill="#1E293B" fontSize="11.5" fontFamily="JetBrains Mono, monospace">
                  clkos ({solution.outputs[1]?.enabled ? `${solution.outputs[1].actualFreqMhz.toFixed(0)}MHz` : 'off'})
                </text>

                <circle cx="522" cy="186" r="4.5" fill="#FFFFFF" stroke="#475569" strokeWidth="1.8" />
                <text x="534" y="190" fill="#1E293B" fontSize="11.5" fontFamily="JetBrains Mono, monospace">locked</text>
              </svg>
            </div>
          </div>

          {/* Generated Verilog Module */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-[13px] font-semibold text-slate-800">
                {showLpf ? 'Generated LPF Clock Constraint' : 'Generated Verilog Module (ecppll.v)'}
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy to Clipboard'}
                </button>
                <button
                  onClick={() => setShowLpf((s) => !s)}
                  className="text-xs font-medium text-[#00979D] hover:underline"
                >
                  {showLpf ? 'View ecppll.v RTL' : 'View LPF Constraints'}
                </button>
              </div>
            </div>

            <pre className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 font-mono text-[11.5px] text-slate-800 max-h-60 overflow-y-auto leading-relaxed">
              {showLpf ? solution.lpfHint : solution.verilog}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
