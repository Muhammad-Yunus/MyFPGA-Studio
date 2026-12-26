import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileCode2, FolderUp, Info, Upload } from 'lucide-react';
import { BoardRevision, FpgaProject } from '../types/fpga';
import {
  IceMigrationOptions,
  ParsedIceSummary,
  SAMPLE_ICE_FILES,
  migrateIceToEcp5WithReport,
  parseIceFile,
} from '../utils/iceParser';
import { downloadProjectZip } from '../utils/codeGenerators';
import { getIpBlock } from '../data/ipCatalog';
import { HardwareSymbol } from '../components/HardwareSymbol';
import {
  SCHEMATIC_BODY_PAD_TOP,
  SCHEMATIC_GRID_SIZE,
  SCHEMATIC_HEADER_HEIGHT,
  SCHEMATIC_NODE_WIDTH,
  SCHEMATIC_PORT_ROW_HEIGHT,
  SCHEMATIC_PORT_STUB_LEN,
  getSchematicNodeHeight,
  routeSchematicWires,
} from '../utils/wireRouter';

interface IcestudioImporterViewProps {
  onImportProject: (project: FpgaProject) => void;
}

const PREVIEW_NODE_FILL: Record<string, { fill: string; stroke: string; text: string }> = {
  brown: { fill: '#C86D3B', stroke: '#A9572B', text: '#FFFFFF' },
  orange: { fill: '#E47128', stroke: '#C65D1B', text: '#FFFFFF' },
  gold: { fill: '#F3C65F', stroke: '#D5A235', text: '#1E293B' },
  teal: { fill: '#00979D', stroke: '#007A80', text: '#FFFFFF' },
};

export const IcestudioImporterView: React.FC<IcestudioImporterViewProps> = ({
  onImportProject,
}) => {
  const defaultSample = SAMPLE_ICE_FILES['03. Ring of four DFFs.ice'];
  const [parsed, setParsed] = useState<ParsedIceSummary>(() =>
    parseIceFile(defaultSample.filename, JSON.stringify(defaultSample.json))
  );
  const [parseError, setParseError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [options, setOptions] = useState<IceMigrationOptions>({
    targetRevision: 'v8.2',
    clockMode: 'direct_25m',
    autoLpfHub75: false,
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

  const report = useMemo(
    () => migrateIceToEcp5WithReport(parsed, options),
    [parsed, options]
  );
  const previewProject = report.project;

  // Compute dynamic SVG bounding box from REAL parsed/imported schematic nodes & grid-locked orthogonal wires
  const svgScene = useMemo(() => {
    const nodes = previewProject.nodes;
    if (nodes.length === 0) {
      return {
        viewBox: '0 0 640 240',
        gridRect: { x: 0, y: 0, w: 640, h: 240 },
        boxes: [],
        lines: [],
        junctions: [],
      };
    }
    const cardW = SCHEMATIC_NODE_WIDTH;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    const boxes = nodes.map((n) => {
      const def = getIpBlock(n.blockId);
      const theme = n.colorThemeOverride || def?.colorTheme || 'orange';
      const colors = PREVIEW_NODE_FILL[theme] || PREVIEW_NODE_FILL.orange;
      const ports = n.portsOverride && n.portsOverride.length > 0 ? n.portsOverride : def?.ports || [];
      const ins = ports.filter((p) => p.direction === 'input');
      const outs = ports.filter((p) => p.direction !== 'input');
      const h = getSchematicNodeHeight(ins.length, outs.length);
      minX = Math.min(minX, n.x - SCHEMATIC_PORT_STUB_LEN);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + cardW + SCHEMATIC_PORT_STUB_LEN);
      maxY = Math.max(maxY, n.y + h);
      return {
        id: n.id,
        x: n.x,
        y: n.y,
        w: cardW,
        h,
        title: (n.titleOverride || def?.title || n.instanceName).slice(0, 26),
        sub: n.instanceName.slice(0, 28),
        symbolKey: n.symbolKeyOverride || def?.symbolKey || 'chip_logic',
        ins,
        outs,
        colors,
      };
    });

    const boxMap = new Map(boxes.map((b) => [b.id, b]));
    const rects = boxes.map((b) => ({ id: b.id, x1: b.x, y1: b.y, x2: b.x + b.w, y2: b.y + b.h }));
    const routerInputs = previewProject.wires
      .map((w) => {
        const s = boxMap.get(w.sourceNodeId);
        const t = boxMap.get(w.targetNodeId);
        if (!s || !t) return null;
        const si = Math.max(0, s.outs.findIndex((p) => p.id === w.sourcePortId));
        const ti = Math.max(0, t.ins.findIndex((p) => p.id === w.targetPortId));
        const sPort = s.outs[si];
        return {
          id: w.id,
          netKey: `${w.sourceNodeId}:${w.sourcePortId}`,
          sourceNodeId: w.sourceNodeId,
          sourcePortId: w.sourcePortId,
          targetNodeId: w.targetNodeId,
          targetPortId: w.targetPortId,
          p1: {
            x: s.x + s.w + SCHEMATIC_PORT_STUB_LEN,
            y:
              s.y +
              SCHEMATIC_HEADER_HEIGHT +
              SCHEMATIC_BODY_PAD_TOP +
              si * SCHEMATIC_PORT_ROW_HEIGHT +
              SCHEMATIC_PORT_ROW_HEIGHT / 2,
            direction: 'output' as const,
          },
          p2: {
            x: t.x - SCHEMATIC_PORT_STUB_LEN,
            y:
              t.y +
              SCHEMATIC_HEADER_HEIGHT +
              SCHEMATIC_BODY_PAD_TOP +
              ti * SCHEMATIC_PORT_ROW_HEIGHT +
              SCHEMATIC_PORT_ROW_HEIGHT / 2,
            direction: 'input' as const,
          },
          isBus: Boolean(sPort && sPort.width > 1),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const routed = routeSchematicWires(routerInputs, rects, { autoRoute: true });
    const busById = new Map(routerInputs.map((r) => [r.id, r.isBus]));
    const lines = routed.wires.map((rw) => ({
      id: rw.id,
      d: rw.d,
      isBus: Boolean(busById.get(rw.id)),
    }));

    for (const rw of routed.wires) {
      for (const [px, py] of rw.pts) {
        minX = Math.min(minX, px);
        minY = Math.min(minY, py);
        maxX = Math.max(maxX, px);
        maxY = Math.max(maxY, py);
      }
    }

    const g = SCHEMATIC_GRID_SIZE;
    const vbX = Math.floor((minX - 60) / g) * g;
    const vbY = Math.floor((minY - 60) / g) * g;
    const vbMaxX = Math.ceil((maxX + 60) / g) * g;
    const vbMaxY = Math.ceil((maxY + 60) / g) * g;
    const vbW = Math.max(480, vbMaxX - vbX);
    const vbH = Math.max(240, vbMaxY - vbY);
    return {
      viewBox: `${vbX} ${vbY} ${vbW} ${vbH}`,
      gridRect: { x: vbX, y: vbY, w: vbW, h: vbH },
      boxes,
      lines,
      junctions: routed.junctions,
    };
  }, [previewProject.nodes, previewProject.wires]);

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
                1:1 real graph parser &amp; recursive dependency Verilog compiler for Colorlight 5A-75E (ECP5)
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
              className={`block cursor-pointer rounded-lg border-2 border-dashed p-5 text-center transition-colors ${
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
              <FileCode2 className="w-8 h-8 text-slate-400 mx-auto mb-1.5" />
              <div className="font-mono text-[13.5px] font-semibold text-slate-900">
                {parsed.filename}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {parsed.fileSizeKb} KB · Click or drop your .ice schematic file here
              </div>

              {!parseError && (
                <div className="mt-2.5 flex flex-col items-center gap-1.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    Parsed .ice v{parsed.version} ({parsed.sourceBoard})
                  </div>
                  <div className="text-[11px] font-mono text-slate-600">
                    Raw Blocks: {parsed.blockCount} | Wires: {parsed.wireCount} | Dependencies: {parsed.dependencyCount}
                  </div>
                  {parsed.dependencyNames.length > 0 && (
                    <div className="text-[11px] font-mono text-[#007B80]">
                      Modules: {parsed.dependencyNames.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {parseError && (
                <div className="mt-3 rounded border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
                  {parseError}
                </div>
              )}
            </label>

            {/* Migration Configuration */}
            <div className="space-y-3 pt-1">
              <div>
                <label className="block text-[13px] font-semibold text-slate-800 mb-1">
                  Target Colorlight 5A-75E Revision
                </label>
                <select
                  value={options.targetRevision}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, targetRevision: e.target.value as BoardRevision }))
                  }
                  className="w-full rounded-md border border-[#DCE0E4] bg-white px-3 py-1.5 text-[13px] text-slate-800 focus:border-[#00979D] focus:outline-none"
                >
                  <option value="v8.2">Colorlight 5A-75E v8.2 (Lattice ECP5-25F)</option>
                  <option value="v8.0">Colorlight 5A-75E v8.0 (Lattice ECP5-25F)</option>
                  <option value="v7.1">Colorlight 5A-75E v7.1 (Lattice ECP5-25F)</option>
                  <option value="v6.0">Colorlight 5A-75E v6.0 (Lattice ECP5-25F)</option>
                </select>
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-slate-800 mb-1">
                  System Clock Source (for implicit/global .ice clk pins)
                </label>
                <select
                  value={options.clockMode}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      clockMode: e.target.value as IceMigrationOptions['clockMode'],
                    }))
                  }
                  className="w-full rounded-md border border-[#DCE0E4] bg-white px-3 py-1.5 text-[13px] text-slate-800 focus:border-[#00979D] focus:outline-none"
                >
                  <option value="direct_25m">Faithful 1:1 — Direct 25MHz OSC [P6] (No Extra PLL)</option>
                  <option value="pll_50m">Inject EHXPLLL: 25MHz [P6] → 50 MHz</option>
                  <option value="pll_100m">Inject EHXPLLL: 25MHz [P6] → 100 MHz</option>
                </select>
              </div>

              <label className="flex items-center gap-2.5 text-[12.5px] text-slate-700 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={options.autoLpfHub75}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, autoLpfHub75: e.target.checked }))
                  }
                  className="accent-[#00979D] w-4 h-4"
                />
                Also append 10 spare HUB75 J1 pins to .lpf (not needed for simple button/LED projects)
              </label>
            </div>
          </div>
        </div>

        {/* Right Card: Real Dynamic Topology & Audit Report */}
        <div className="xl:col-span-6 rounded-lg border border-[#DCE0E4] bg-white p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[16px] font-semibold text-slate-900">
                  Real Extracted Schematic &amp; Audit
                </h3>
                <p className="text-[12.5px] text-slate-500 mt-0.5">
                  Actual topology extracted from <span className="font-mono">{parsed.filename}</span> — no dummy blocks added
                </p>
              </div>
              <span className="rounded bg-[#00979D]/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#007B80]">
                {previewProject.nodes.length} Blocks · {previewProject.wires.length} Nets
              </span>
            </div>

            {/* Dynamic Live Topology SVG rendered with world-aligned 20px grid, grid-locked wires, pin stubs & HardwareSymbols */}
            <div className="rounded-md border border-[#E2E8F0] bg-white p-2 h-[250px] flex items-center justify-center overflow-hidden">
              <svg viewBox={svgScene.viewBox} className="w-full h-full">
                <defs>
                  <pattern
                    id="ice-preview-grid-minor"
                    width={SCHEMATIC_GRID_SIZE}
                    height={SCHEMATIC_GRID_SIZE}
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d={`M ${SCHEMATIC_GRID_SIZE} 0 L 0 0 0 ${SCHEMATIC_GRID_SIZE}`}
                      fill="none"
                      stroke="rgba(0, 151, 157, 0.14)"
                      strokeWidth="1"
                    />
                  </pattern>
                  <pattern
                    id="ice-preview-grid-major"
                    width={SCHEMATIC_GRID_SIZE * 5}
                    height={SCHEMATIC_GRID_SIZE * 5}
                    patternUnits="userSpaceOnUse"
                  >
                    <rect
                      width={SCHEMATIC_GRID_SIZE * 5}
                      height={SCHEMATIC_GRID_SIZE * 5}
                      fill="url(#ice-preview-grid-minor)"
                    />
                    <path
                      d={`M ${SCHEMATIC_GRID_SIZE * 5} 0 L 0 0 0 ${SCHEMATIC_GRID_SIZE * 5}`}
                      fill="none"
                      stroke="rgba(100, 116, 139, 0.24)"
                      strokeWidth="1.2"
                    />
                  </pattern>
                </defs>
                <rect
                  x={svgScene.gridRect.x}
                  y={svgScene.gridRect.y}
                  width={svgScene.gridRect.w}
                  height={svgScene.gridRect.h}
                  fill="url(#ice-preview-grid-major)"
                />
                {svgScene.lines.map((line) => (
                  <path
                    key={line.id}
                    d={line.d}
                    fill="none"
                    stroke={line.isBus ? '#3b5998' : '#1e293b'}
                    strokeWidth={line.isBus ? '4' : '2.2'}
                    strokeLinecap="square"
                    strokeLinejoin="miter"
                  />
                ))}
                {svgScene.junctions.map((j, idx) => (
                  <rect
                    key={`${j.netKey}-${idx}`}
                    x={j.x - 4}
                    y={j.y - 4}
                    width={8}
                    height={8}
                    fill="#1e293b"
                  />
                ))}
                {svgScene.boxes.map((box) => (
                  <g key={box.id}>
                    <rect
                      x={box.x}
                      y={box.y}
                      width={box.w}
                      height={box.h}
                      rx={6}
                      fill={box.colors.fill}
                      stroke={box.colors.stroke}
                      strokeWidth="2"
                    />
                    <line
                      x1={box.x}
                      y1={box.y + SCHEMATIC_HEADER_HEIGHT}
                      x2={box.x + box.w}
                      y2={box.y + SCHEMATIC_HEADER_HEIGHT}
                      stroke="rgba(0,0,0,0.16)"
                      strokeWidth="1.5"
                    />
                    <text
                      x={box.x + 14}
                      y={box.y + 19}
                      fill={box.colors.text}
                      fontSize="13.5"
                      fontWeight="700"
                    >
                      {box.title}
                    </text>
                    <text
                      x={box.x + 14}
                      y={box.y + 33}
                      fill={box.colors.text}
                      opacity="0.82"
                      fontSize="10.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {box.sub}
                    </text>
                    <foreignObject
                      x={box.x + box.w / 2 - 22}
                      y={box.y + SCHEMATIC_HEADER_HEIGHT + (box.h - SCHEMATIC_HEADER_HEIGHT) / 2 - 22}
                      width={44}
                      height={44}
                    >
                      <div className="w-full h-full flex items-center justify-center rounded-lg border border-black/10 bg-black/10">
                        <HardwareSymbol symbolKey={box.symbolKey} stroke={box.colors.text} className="w-8 h-8" />
                      </div>
                    </foreignObject>
                    {/* Left Input Stubs & Grid-Snapped Pin Anchors */}
                    {box.ins.map((p, idx) => {
                      const py =
                        box.y +
                        SCHEMATIC_HEADER_HEIGHT +
                        SCHEMATIC_BODY_PAD_TOP +
                        idx * SCHEMATIC_PORT_ROW_HEIGHT +
                        SCHEMATIC_PORT_ROW_HEIGHT / 2;
                      const isBus = p.width > 1;
                      const pinColor = isBus ? '#3b5998' : '#1e293b';
                      return (
                        <g key={`in-${p.id}`}>
                          <line
                            x1={box.x - SCHEMATIC_PORT_STUB_LEN}
                            y1={py}
                            x2={box.x}
                            y2={py}
                            stroke={pinColor}
                            strokeWidth={isBus ? 3 : 2}
                          />
                          {isBus ? (
                            <rect
                              x={box.x - SCHEMATIC_PORT_STUB_LEN - 4}
                              y={py - 4}
                              width={8}
                              height={8}
                              fill="#FFFFFF"
                              stroke={pinColor}
                              strokeWidth="1.8"
                            />
                          ) : (
                            <circle
                              cx={box.x - SCHEMATIC_PORT_STUB_LEN}
                              cy={py}
                              r={4}
                              fill="#FFFFFF"
                              stroke={pinColor}
                              strokeWidth="1.8"
                            />
                          )}
                        </g>
                      );
                    })}
                    {/* Right Output Stubs & Grid-Snapped Pin Anchors */}
                    {box.outs.map((p, idx) => {
                      const py =
                        box.y +
                        SCHEMATIC_HEADER_HEIGHT +
                        SCHEMATIC_BODY_PAD_TOP +
                        idx * SCHEMATIC_PORT_ROW_HEIGHT +
                        SCHEMATIC_PORT_ROW_HEIGHT / 2;
                      const isBus = p.width > 1;
                      const pinColor = isBus ? '#3b5998' : '#1e293b';
                      return (
                        <g key={`out-${p.id}`}>
                          <line
                            x1={box.x + box.w}
                            y1={py}
                            x2={box.x + box.w + SCHEMATIC_PORT_STUB_LEN}
                            y2={py}
                            stroke={pinColor}
                            strokeWidth={isBus ? 3 : 2}
                          />
                          {isBus ? (
                            <rect
                              x={box.x + box.w + SCHEMATIC_PORT_STUB_LEN - 4}
                              y={py - 4}
                              width={8}
                              height={8}
                              fill="#FFFFFF"
                              stroke={pinColor}
                              strokeWidth="1.8"
                            />
                          ) : (
                            <circle
                              cx={box.x + box.w + SCHEMATIC_PORT_STUB_LEN}
                              cy={py}
                              r={4}
                              fill="#FFFFFF"
                              stroke={pinColor}
                              strokeWidth="1.8"
                            />
                          )}
                        </g>
                      );
                    })}
                  </g>
                ))}
              </svg>
            </div>

            {/* Transparent Audit & Pin Mapping Log */}
            <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[12px] text-slate-700 space-y-1.5 max-h-[168px] overflow-y-auto">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <Info className="w-3.5 h-3.5 text-[#00979D]" />
                <span>Real Import Audit ({previewProject.pins.length} Physical Pins)</span>
              </div>

              {parsed.infoNotes.length > 0 && (
                <div className="text-[11.5px] text-slate-600 italic">
                  Note: &ldquo;{parsed.infoNotes[0].replace(/\n+/g, ' ')}&rdquo;
                </div>
              )}

              {report.resolvedTunnels.length > 0 && (
                <div className="text-[11.5px] text-slate-700">
                  • Resolved wireless Icestudio tunnels into direct wires:{' '}
                  <span className="font-mono font-semibold text-[#007B80]">
                    {report.resolvedTunnels.join(', ')}
                  </span>
                </div>
              )}

              {report.implicitClockTargets > 0 && (
                <div className="text-[11.5px] text-slate-700">
                  • Added <span className="font-mono font-semibold">clk_25m [P6]</span>{' '}
                  {report.pllInjected ? '+ ecppll ' : ''}for {report.implicitClockTargets} block(s) using Icestudio&apos;s implicit global clock input.
                </div>
              )}

              {report.preservedPins.length > 0 && (
                <div className="text-[11.5px] text-emerald-700">
                  • Preserved from .ice: <span className="font-mono">{report.preservedPins.join(', ')}</span>
                </div>
              )}

              {report.remappedPins.length > 0 && (
                <div className="text-[11.5px] text-amber-800 space-y-0.5">
                  <div className="font-medium">
                    • Auto-assigned/remapped pins (edit anytime in Board Pin Planner):
                  </div>
                  {report.remappedPins.map((rp, i) => (
                    <div key={i} className="pl-3 font-mono text-[11px]">
                      {rp.signal}: {rp.fromPin} → {rp.toPin} ({rp.reason})
                    </div>
                  ))}
                </div>
              )}

              {report.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-1.5 text-[11.5px] text-rose-700">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              onClick={() => onImportProject(previewProject)}
              className="inline-flex items-center gap-2 rounded-md bg-[#00979D] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#007F85] transition-colors"
            >
              <FolderUp className="w-4 h-4" />
              Import &amp; Open in Canvas
            </button>

            <button
              onClick={() => downloadProjectZip(previewProject)}
              className="inline-flex items-center gap-2 rounded-md border border-[#DCE0E4] bg-white px-4 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <Download className="w-4 h-4" />
              Export .v &amp; .lpf Bundle (.zip)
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
  );
};
