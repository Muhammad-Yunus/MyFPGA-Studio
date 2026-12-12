import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, FileCode2, FolderUp, Upload } from 'lucide-react';
import { BoardRevision, FpgaProject } from '../types/fpga';
import {
  IceMigrationOptions,
  ParsedIceSummary,
  SAMPLE_ICE_FILES,
  migrateIceToEcp5Project,
  parseIceFile,
} from '../utils/iceParser';
import { downloadProjectZip } from '../utils/codeGenerators';

interface IcestudioImporterViewProps {
  onImportProject: (project: FpgaProject) => void;
}

export const IcestudioImporterView: React.FC<IcestudioImporterViewProps> = ({
  onImportProject,
}) => {
  const defaultSample = SAMPLE_ICE_FILES['riscv_soc_v1.2.ice'];
  const [parsed, setParsed] = useState<ParsedIceSummary>(() =>
    parseIceFile(defaultSample.filename, JSON.stringify(defaultSample.json))
  );
  const [parseError, setParseError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [options, setOptions] = useState<IceMigrationOptions>({
    targetRevision: 'v8.2',
    clockMode: 'pll_50m',
    autoLpfHub75: true,
    groupHierarchy: true,
  });

  const handleFileLoad = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const res = parseIceFile(file.name, String(reader.result || ''));
        setParsed(res);
        setParseError(null);
      } catch (err) {
        setParseError(err instanceof Error ? err.message : 'Unable to parse .ice JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const previewProject = useMemo(
    () => migrateIceToEcp5Project(parsed, options),
    [parsed, options]
  );

  return (
    <div className="h-full overflow-y-auto bg-[#F8FAFC] p-5">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch max-w-[1440px] mx-auto">
        {/* Left Card: Import Icestudio Project (.ice) */}
        <div className="xl:col-span-6 rounded-lg border border-[#DCE0E4] bg-white p-5 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div>
              <h3 className="text-[16px] font-semibold text-slate-900">
                Import Icestudio Project (.ice)
              </h3>
              <p className="text-[13px] text-slate-500 mt-0.5">
                Convert Icestudio v1.1/v1.2 JSON schematics into Lattice ECP5 IP blocks &amp; LPF constraints
              </p>
            </div>

            {/* Sample Quick-Load Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Sample .ice files:</span>
              {Object.values(SAMPLE_ICE_FILES).map((sample) => (
                <button
                  key={sample.filename}
                  onClick={() => {
                    setParsed(parseIceFile(sample.filename, JSON.stringify(sample.json)));
                    setParseError(null);
                  }}
                  className={`rounded border px-2.5 py-1 font-mono text-[11.5px] transition-colors ${
                    parsed.filename === sample.filename
                      ? 'border-[#00979D] bg-[#00979D]/10 text-[#007B80] font-semibold'
                      : 'border-[#DCE0E4] bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {sample.filename}
                </button>
              ))}
            </div>

            {/* Drag-and-Drop Upload Zone */}
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFileLoad(f);
              }}
              className={`block cursor-pointer rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
                dragActive
                  ? 'border-[#00979D] bg-[#00979D]/5'
                  : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#00979D]/70'
              }`}
            >
              <input
                type="file"
                accept=".ice,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileLoad(f);
                }}
              />
              <FileCode2 className="w-9 h-9 text-slate-400 mx-auto mb-2" />
              <div className="font-mono text-[14px] font-semibold text-slate-900">
                {parsed.filename}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {parsed.fileSizeKb} KB · Click or drop another .ice file here
              </div>

              {!parseError && (
                <div className="mt-3 flex flex-col items-center gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    File Parsed Successfully (v{parsed.version})
                  </div>
                  <div className="text-[11.5px] font-mono text-slate-600">
                    {parsed.blockTypes.join(' · ')}
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums">
                    Blocks: {parsed.blockCount} | Wires: {parsed.wireCount} | Source target:{' '}
                    <span className="font-mono font-medium text-slate-800">
                      {parsed.sourceBoard}
                    </span>
                  </div>
                </div>
              )}

              {parseError && (
                <div className="mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
                  {parseError}
                </div>
              )}
            </label>

            {/* Migration Configuration */}
            <div className="space-y-3.5 pt-1">
              <div>
                <label className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                  Remap Target Board
                </label>
                <select
                  value={options.targetRevision}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, targetRevision: e.target.value as BoardRevision }))
                  }
                  className="w-full rounded-md border border-[#DCE0E4] bg-white px-3 py-2 text-[13px] text-slate-800 focus:border-[#00979D] focus:outline-none"
                >
                  <option value="v8.2">Colorlight 5A-75E v8.2 (Lattice ECP5-25F)</option>
                  <option value="v8.0">Colorlight 5A-75E v8.0 (Lattice ECP5-25F)</option>
                  <option value="v7.1">Colorlight 5A-75E v7.1 (Lattice ECP5-25F)</option>
                  <option value="v6.0">Colorlight 5A-75E v6.0 (Lattice ECP5-25F)</option>
                </select>
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-slate-800 mb-1.5">
                  Clock Source Mapping
                </label>
                <select
                  value={options.clockMode}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      clockMode: e.target.value as IceMigrationOptions['clockMode'],
                    }))
                  }
                  className="w-full rounded-md border border-[#DCE0E4] bg-white px-3 py-2 text-[13px] text-slate-800 focus:border-[#00979D] focus:outline-none"
                >
                  <option value="pll_50m">25MHz OSC [P6] → ecppll (50 MHz)</option>
                  <option value="pll_100m">25MHz OSC [P6] → ecppll (100 MHz)</option>
                  <option value="direct_25m">Direct 25MHz OSC [P6] (No PLL)</option>
                </select>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2.5 text-[13px] text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={options.autoLpfHub75}
                    onChange={(e) =>
                      setOptions((o) => ({ ...o, autoLpfHub75: e.target.checked }))
                    }
                    className="accent-[#00979D] w-4 h-4"
                  />
                  Auto-generate .lpf constraints for Colorlight HUB75 buffers
                </label>

                <label className="flex items-center gap-2.5 text-[13px] text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={options.groupHierarchy}
                    onChange={(e) =>
                      setOptions((o) => ({ ...o, groupHierarchy: e.target.checked }))
                    }
                    className="accent-[#00979D] w-4 h-4"
                  />
                  Group nested sub-modules into hierarchical IP cards
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Right Card: Auto-Layout & LPF Migration Preview */}
        <div className="xl:col-span-6 rounded-lg border border-[#DCE0E4] bg-white p-5 flex flex-col justify-between space-y-4">
          <div>
            <h3 className="text-[16px] font-semibold text-slate-900">
              Auto-Layout &amp; LPF Migration Preview
            </h3>
            <p className="text-[13px] text-slate-500 mt-0.5">
              Preview of generated blocks and Colorlight 5A-75E pin assignment
            </p>

            {/* Clean Migration Topology SVG Preview */}
            <div className="mt-4 rounded-md border border-[#E2E8F0] engineering-grid p-4">
              <svg viewBox="0 0 640 270" className="w-full h-auto">
                {/* Wires */}
                <path d="M135 100 H175 M135 125 H175 M275 105 H315 M275 130 H315 M430 100 H495 M430 120 H475 V200 H495 M370 155 V205 H315" fill="none" stroke="#475569" strokeWidth="2" />

                {/* BOARD */}
                <rect x="18" y="65" width="117" height="80" rx="6" fill="#C86D3B" stroke="#A9572B" strokeWidth="1.5" />
                <text x="28" y="86" fill="#FFFFFF" fontSize="11" fontWeight="700">BOARD:</text>
                <text x="28" y="100" fill="#FFFFFF" fontSize="10.5">Colorlight 5A-75E</text>
                <text x="78" y="122" fill="#FFFFFF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">clk_25m</text>
                <text x="86" y="136" fill="#FFFFFF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">rst_n</text>

                {/* ecppll */}
                {options.clockMode !== 'direct_25m' && (
                  <g>
                    <rect x="175" y="65" width="100" height="80" rx="6" fill="#F3C65F" stroke="#D5A235" strokeWidth="1.5" />
                    <text x="184" y="84" fill="#1E293B" fontSize="11" fontWeight="700">ecppll:</text>
                    <text x="184" y="98" fill="#1E293B" fontSize="10.5">System Clock</text>
                    <path d="M225 125c5-12 9-12 14 0s9 12 14 0" fill="none" stroke="#1E293B" strokeWidth="1.8" />
                  </g>
                )}

                {/* TOP_LOGIC */}
                <rect x="315" y="60" width="115" height="95" rx="6" fill="#E47128" stroke="#C65D1B" strokeWidth="1.5" />
                <text x="325" y="80" fill="#FFFFFF" fontSize="11" fontWeight="700">TOP_LOGIC:</text>
                <text x="325" y="95" fill="#FFFFFF" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
                  {parsed.filename.replace(/\.ice$/i, '').slice(0, 14)}
                </text>
                <text x="390" y="114" fill="#FFFFFF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">clk</text>
                <text x="382" y="128" fill="#FFFFFF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">uart_tx</text>
                <text x="382" y="142" fill="#FFFFFF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">led_out</text>

                {/* EBR */}
                <rect x="315" y="182" width="115" height="72" rx="6" fill="#F3C65F" stroke="#D5A235" strokeWidth="1.5" />
                <text x="325" y="202" fill="#1E293B" fontSize="10.5" fontWeight="700">DP16KD: EBR RAM</text>
                <text x="325" y="222" fill="#334155" fontSize="9.5" fontFamily="JetBrains Mono, monospace">addr[9:0]</text>
                <text x="325" y="236" fill="#334155" fontSize="9.5" fontFamily="JetBrains Mono, monospace">data_out[31:0]</text>

                {/* J19 Inputs */}
                <rect x="495" y="58" width="125" height="72" rx="6" fill="#00979D" stroke="#007A80" strokeWidth="1.5" />
                <text x="505" y="77" fill="#FFFFFF" fontSize="11" fontWeight="700">J19: Inputs</text>
                <text x="505" y="96" fill="#FFFFFF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">KEY1 [M13]</text>
                <text x="505" y="112" fill="#FFFFFF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">UART_RX [P11]</text>

                {/* J20 Outputs */}
                <rect x="495" y="165" width="125" height="72" rx="6" fill="#00979D" stroke="#007A80" strokeWidth="1.5" />
                <text x="505" y="184" fill="#FFFFFF" fontSize="11" fontWeight="700">J20: Outputs</text>
                <text x="505" y="203" fill="#FFFFFF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">LED1 [T6]</text>
                <text x="505" y="219" fill="#FFFFFF" fontSize="9.5" fontFamily="JetBrains Mono, monospace">UART_TX [P12]</text>
              </svg>
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-[13px] text-slate-700 leading-relaxed">
              <span className="font-semibold text-slate-900">Migration Summary:</span>{' '}
              {parsed.blockCount} Icestudio blocks and {parsed.wireCount} wires mapped to{' '}
              <span className="font-mono text-slate-900">
                Colorlight 5A-75E {options.targetRevision}
              </span>
              . {previewProject.pins.length} LPF pin constraints generated.{' '}
              {options.clockMode !== 'direct_25m' ? '1 EHXPLLL primitive instantiated.' : ''}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => onImportProject(previewProject)}
                className="inline-flex items-center gap-2 rounded-md bg-[#00979D] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#007F85] transition-colors"
              >
                <FolderUp className="w-4 h-4" />
                Convert &amp; Open in Canvas
              </button>

              <button
                onClick={() => downloadProjectZip(previewProject)}
                className="inline-flex items-center gap-2 rounded-md border border-[#DCE0E4] bg-white px-4 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Download className="w-4 h-4" />
                Export ECP5 .v &amp; .lpf Bundle (.zip)
              </button>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 ml-auto">
                <Upload className="w-3.5 h-3.5" />
                Upload .ice
                <input
                  type="file"
                  accept=".ice,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileLoad(f);
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
