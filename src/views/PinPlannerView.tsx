import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Plus, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { COLORLIGHT_BOARDS, getDefaultPinsForRevision } from '../data/boards';
import { ColorlightBoardPinout } from '../components/ColorlightBoardPinout';
import { BoardPinSelect } from '../components/BoardPinSelect';
import { BoardRevision, FpgaProject, IoStandard, PinAssignment, PullMode } from '../types/fpga';
import { downloadTextFile, generateLpfContent } from '../utils/codeGenerators';
import {
  describeBoardPin,
  getUnusedPins,
  switchBoardRevisionSynced,
  updatePinAssignmentSynced,
} from '../utils/pinSync';

interface PinPlannerViewProps {
  project: FpgaProject;
  onUpdateProject: (updater: (prev: FpgaProject) => FpgaProject, logMsg?: string) => void;
}

export const PinPlannerView: React.FC<PinPlannerViewProps> = ({ project, onUpdateProject }) => {
  const board = COLORLIGHT_BOARDS[project.boardRevision];
  const [selectedPortId, setSelectedPortId] = useState<string>('J1');
  const [selectedPinSite, setSelectedPinSite] = useState<string | null>(null);
  const [copiedLpf, setCopiedLpf] = useState(false);

  const lpfContent = useMemo(() => generateLpfContent(project), [project]);

  const handleRevisionChange = (rev: BoardRevision) => {
    const updatedPins = getDefaultPinsForRevision(rev);
    onUpdateProject(
      (p) => switchBoardRevisionSynced(p, rev, updatedPins),
      `Switched board target to Colorlight 5A-75E ${rev} and synchronized pin constraints with canvas.`
    );
  };

  const handlePinFieldChange = (
    pinId: string,
    field: keyof PinAssignment,
    value: string
  ) => {
    onUpdateProject((p) => updatePinAssignmentSynced(p, pinId, field, value));
  };

  const handleAddPin = () => {
    const fallbackPin =
      selectedPinSite && !['GND', '3V3', 'PWR'].includes(selectedPinSite.toUpperCase())
        ? selectedPinSite
        : board.hub75Headers[0].pins.g0;
    const meta = describeBoardPin(project.boardRevision, fallbackPin, 'OUTPUT');
    const newPin: PinAssignment = {
      id: `pin_${Date.now()}`,
      signalName: `gpio_user_${project.pins.length}`,
      physicalPin: fallbackPin,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: meta.bufferType,
      connector: meta.connector,
      isHub75: meta.isHub75,
    };
    onUpdateProject(
      (p) => ({ ...p, pins: [...p.pins, newPin] }),
      `Added LPF pin assignment '${newPin.signalName}' -> ${newPin.physicalPin}.`
    );
  };

  const handleDeletePin = (pinId: string) => {
    onUpdateProject(
      (p) => ({ ...p, pins: p.pins.filter((pin) => pin.id !== pinId) }),
      'Removed pin assignment from LPF.'
    );
  };

  const unusedPins = useMemo(() => getUnusedPins(project), [project]);

  const handleRemoveUnusedPins = () => {
    if (unusedPins.length === 0) return;
    const removeIds = new Set(unusedPins.map((pin) => pin.id));
    onUpdateProject(
      (p) => ({ ...p, pins: p.pins.filter((pin) => !removeIds.has(pin.id)) }),
      `Removed ${removeIds.size} unused pin constraint${removeIds.size === 1 ? '' : 's'} from LPF.`
    );
  };

  const copyLpf = () => {
    navigator.clipboard.writeText(lpfContent);
    setCopiedLpf(true);
    setTimeout(() => setCopiedLpf(false), 1800);
  };

  const activeHubHeader =
    board.hub75Headers.find((h) => h.id === selectedPortId) || board.hub75Headers[0];

  const assignedPinsSet = useMemo(
    () => new Set(project.pins.map((p) => p.physicalPin.toUpperCase())),
    [project.pins]
  );

  const handleAssignHubPin = (
    portId: string,
    sigLabel: string,
    fpgaPin: string
  ) => {
    setSelectedPinSite(fpgaPin);
    if (fpgaPin === 'GND') return;
    const normalizedSig = `${portId.toLowerCase()}_${sigLabel.toLowerCase()}`;
    const exists = project.pins.some(
      (p) => p.physicalPin.toUpperCase() === fpgaPin.toUpperCase()
    );
    if (exists) return;

    const meta = describeBoardPin(project.boardRevision, fpgaPin, 'OUTPUT');
    const newPin: PinAssignment = {
      id: `pin_${Date.now()}_${fpgaPin}`,
      signalName: normalizedSig,
      physicalPin: fpgaPin,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: meta.bufferType,
      connector: meta.connector,
      isHub75: meta.isHub75,
    };
    onUpdateProject(
      (p) => ({ ...p, pins: [...p.pins, newPin] }),
      `Assigned HUB75 ${portId}.${sigLabel} -> ${fpgaPin} in LPF.`
    );
  };

  // Exact 16-Pin HUB75 IDC connector mapping per q3k/chubby75 hardware_V6.0.md
  const hub16PinCells = [
    { pinNum: 1, label: 'R0', pin: activeHubHeader.pins.r0, kind: 'rgb' as const },
    { pinNum: 2, label: 'G0', pin: activeHubHeader.pins.g0, kind: 'rgb' as const },
    { pinNum: 3, label: 'B0', pin: activeHubHeader.pins.b0, kind: 'rgb' as const },
    { pinNum: 4, label: 'GND', pin: 'GND', kind: 'gnd' as const },
    { pinNum: 5, label: 'R1', pin: activeHubHeader.pins.r1, kind: 'rgb' as const },
    { pinNum: 6, label: 'G1', pin: activeHubHeader.pins.g1, kind: 'rgb' as const },
    { pinNum: 7, label: 'B1', pin: activeHubHeader.pins.b1, kind: 'rgb' as const },
    { pinNum: 8, label: 'E', pin: activeHubHeader.pins.e, kind: 'ctrl' as const },
    { pinNum: 9, label: 'A', pin: activeHubHeader.pins.a, kind: 'ctrl' as const },
    { pinNum: 10, label: 'B', pin: activeHubHeader.pins.b, kind: 'ctrl' as const },
    { pinNum: 11, label: 'C', pin: activeHubHeader.pins.c, kind: 'ctrl' as const },
    { pinNum: 12, label: 'D', pin: activeHubHeader.pins.d, kind: 'ctrl' as const },
    { pinNum: 13, label: 'CLK', pin: activeHubHeader.pins.clk, kind: 'ctrl' as const },
    { pinNum: 14, label: 'STB', pin: activeHubHeader.pins.lat, kind: 'ctrl' as const },
    { pinNum: 15, label: 'OE', pin: activeHubHeader.pins.oe, kind: 'ctrl' as const },
    { pinNum: 16, label: 'GND', pin: 'GND', kind: 'gnd' as const },
  ];

  const topPortIds = ['J8', 'J7', 'J6', 'J5', 'J4', 'J3', 'J2', 'J1'];
  const bottomPortIds = ['J9', 'J10', 'J11', 'J14', 'J13', 'J12', 'J15', 'J16'];

  return (
    <div className="h-full overflow-y-auto bg-[#F8FAFC] p-4">
      {/* Top Board Revision & Buffer Safety Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#DCE0E4] bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[13px] font-semibold text-slate-800">PCB Revision:</span>
          <div className="flex items-center gap-1 rounded-md bg-[#F1F5F9] p-1">
            {(['v6.0', 'v7.1', 'v8.0', 'v8.2'] as BoardRevision[]).map((rev) => (
              <button
                key={rev}
                type="button"
                onClick={() => handleRevisionChange(rev)}
                className={`rounded px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  project.boardRevision === rev
                    ? 'bg-[#00979D] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {rev}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500">
            {board.phyModel} <span aria-hidden="true">·</span> {board.sdramModel}
          </span>
        </div>

        <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={project.hub75BufferBypassed}
            onChange={(e) =>
              onUpdateProject(
                (p) => ({ ...p, hub75BufferBypassed: e.target.checked }),
                e.target.checked
                  ? '74HC245 buffer guard bypassed: HUB75 J1-J16 pins unlocked for bidirectional I/O.'
                  : '74HC245 Output-Only guard enabled for HUB75 J1-J16.'
              )
            }
            className="accent-[#E47128]"
          />
          {project.hub75BufferBypassed ? (
            <span className="inline-flex items-center gap-1 text-amber-700">
              <ShieldAlert className="w-3.5 h-3.5" />
              74HC245 Bypassed (Unbuffered Hardware Mod)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[#00979D]">
              <ShieldCheck className="w-3.5 h-3.5" />
              74HC245 Output-Only Guard Active
            </span>
          )}
        </label>
      </div>

      {/* Side-by-Side Split: Left = Board View, Right = Pin Selector & LPF Configuration */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: Interactive Colorlight 5A-75E Board View */}
        <div className="lg:col-span-6">
          <ColorlightBoardPinout
            board={board}
            selectedPortId={activeHubHeader.id}
            selectedPinSite={selectedPinSite}
            assignedPinsSet={assignedPinsSet}
            hub75BufferBypassed={project.hub75BufferBypassed}
            onSelectPort={setSelectedPortId}
            onSelectPinSite={setSelectedPinSite}
          />
        </div>

        {/* RIGHT COLUMN: Port & 16-Pin HUB75 Pin Selector + LPF Assignments */}
        <div className="lg:col-span-6 flex flex-col gap-4">
          {/* Card 1: Port Quick Switcher & 16-Pin HUB75 Selector */}
          <div className="rounded-lg border border-[#DCE0E4] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <span className="rounded bg-[#00979D] px-2 py-0.5 font-mono text-xs font-bold text-white">
                  {activeHubHeader.id}
                </span>
                <h3 className="text-[14px] font-semibold text-slate-900">
                  16-Pin HUB75 Pin Selector
                </h3>
              </div>
              <span className="text-[11px] text-slate-500">
                Click a pin below to add or highlight in LPF
              </span>
            </div>

            {/* Physical-Order Connector Switcher (Top: J8..J1, Bottom: J9..J16) */}
            <div className="mb-3 space-y-1">
              <div className="grid grid-cols-8 gap-1">
                {topPortIds.map((id) => {
                  const isSel = activeHubHeader.id === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSelectedPortId(id)}
                      className={`rounded py-1 font-mono text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                        isSel
                          ? 'bg-[#00979D] border-[#007B80] text-white'
                          : 'bg-[#F8FAFC] border-[#DCE0E4] text-slate-700 hover:border-[#00979D]/60'
                      }`}
                    >
                      {id}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-8 gap-1">
                {bottomPortIds.map((id) => {
                  const isSel = activeHubHeader.id === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSelectedPortId(id)}
                      className={`rounded py-1 font-mono text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                        isSel
                          ? 'bg-[#00979D] border-[#007B80] text-white'
                          : 'bg-[#F8FAFC] border-[#DCE0E4] text-slate-700 hover:border-[#00979D]/60'
                      }`}
                    >
                      {id}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 16-Pin IDC Pinout Matrix (1..16) */}
            <div className="grid grid-cols-2 gap-1.5">
              {hub16PinCells.map((cell) => {
                const isAssigned = cell.pin !== 'GND' && assignedPinsSet.has(cell.pin.toUpperCase());
                const isSelected = selectedPinSite?.toUpperCase() === cell.pin.toUpperCase();
                const badgeCls =
                  cell.kind === 'rgb'
                    ? 'bg-[#00979D] text-white'
                    : cell.kind === 'ctrl'
                    ? 'bg-[#3b5998] text-white'
                    : 'bg-slate-600 text-white';

                return (
                  <button
                    key={cell.pinNum}
                    type="button"
                    disabled={cell.pin === 'GND'}
                    onClick={() => handleAssignHubPin(activeHubHeader.id, cell.label, cell.pin)}
                    className={`flex items-center justify-between gap-1.5 rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                      isSelected
                        ? 'border-[#E47128] bg-[#E47128]/10 ring-1 ring-[#E47128]'
                        : 'border-[#DCE0E4] bg-[#F8FAFC] hover:border-[#00979D]/60'
                    } disabled:opacity-65 disabled:cursor-default`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="w-4 text-[10px] text-slate-400 tabular-nums text-right">
                        {cell.pinNum}
                      </span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold w-8 text-center ${badgeCls}`}>
                        {cell.label}
                      </span>
                    </span>
                    <span className="font-semibold text-slate-800">{cell.pin}</span>
                    <span
                      className={`text-[10px] font-medium w-11 text-right ${
                        isAssigned ? 'text-[#E47128]' : 'text-slate-500'
                      }`}
                    >
                      {isAssigned ? 'LPF ✓' : cell.pin === 'GND' ? '—' : '+ Add'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Card 2: Pin Assignment Table & Live Synchronized LPF Preview */}
          <div className="rounded-lg border border-[#DCE0E4] bg-white p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <h3 className="text-[14px] font-semibold text-slate-900">
                  Pin Assignment &amp; LPF Configuration
                </h3>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  ({project.pins.length})
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {unusedPins.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRemoveUnusedPins}
                    className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 whitespace-nowrap shrink-0"
                    title="Remove pin constraints not connected to any Canvas I/O block"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove Unused ({unusedPins.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAddPin}
                  className="inline-flex items-center gap-1 rounded bg-[#00979D] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#007F85] whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Signal Pin
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[250px] overflow-y-auto border border-[#E2E8F0] rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-[#F8FAFC] border-b border-[#E2E8F0] text-slate-600 font-semibold">
                  <tr>
                    <th className="py-2 px-2.5">Signal Name</th>
                    <th className="py-2 px-2">Pin</th>
                    <th className="py-2 px-2">I/O Std</th>
                    <th className="py-2 px-2">Direction</th>
                    <th className="py-2 px-2">Pull</th>
                    <th className="py-2 px-2">Buffer</th>
                    <th className="py-2 px-1.5 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {project.pins.map((pin) => {
                    const isPinHighlighted =
                      selectedPinSite !== null &&
                      pin.physicalPin.toUpperCase() === selectedPinSite.toUpperCase();
                    return (
                      <tr
                        key={pin.id}
                        className={
                          isPinHighlighted
                            ? 'bg-[#FFF7ED]'
                            : 'hover:bg-slate-50/70'
                        }
                      >
                        <td className="py-1.5 px-2.5">
                          <input
                            type="text"
                            value={pin.signalName}
                            onChange={(e) => handlePinFieldChange(pin.id, 'signalName', e.target.value)}
                            className="w-full min-w-[90px] rounded border border-transparent hover:border-[#DCE0E4] focus:border-[#00979D] focus:outline-none px-1 py-0.5 font-mono text-xs text-slate-800 bg-transparent"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <BoardPinSelect
                            revision={project.boardRevision}
                            value={pin.physicalPin}
                            compact
                            ariaLabel={`Pin location for ${pin.signalName}`}
                            onChange={(nextPin) =>
                              handlePinFieldChange(pin.id, 'physicalPin', nextPin)
                            }
                            className="w-[148px] rounded border border-transparent hover:border-[#DCE0E4] focus:border-[#00979D] focus:outline-none px-1 py-0.5 font-mono text-[11px] font-semibold text-slate-800 bg-transparent"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={pin.ioStandard}
                            onChange={(e) =>
                              handlePinFieldChange(pin.id, 'ioStandard', e.target.value as IoStandard)
                            }
                            className="rounded border border-transparent hover:border-[#DCE0E4] bg-transparent py-0.5 font-mono text-xs text-slate-700 focus:outline-none"
                          >
                            <option value="LVCMOS33">LVCMOS33</option>
                            <option value="LVCMOS25">LVCMOS25</option>
                            <option value="LVCMOS18">LVCMOS18</option>
                            <option value="LVDS">LVDS</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={pin.direction}
                            disabled={Boolean(pin.isHub75 && !project.hub75BufferBypassed)}
                            onChange={(e) => handlePinFieldChange(pin.id, 'direction', e.target.value)}
                            className="rounded border border-transparent hover:border-[#DCE0E4] bg-transparent py-0.5 font-mono text-xs text-slate-700 focus:outline-none disabled:opacity-75"
                          >
                            <option value="INPUT">INPUT</option>
                            <option value="OUTPUT">OUTPUT</option>
                            <option value="INOUT">INOUT</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={pin.pullMode}
                            onChange={(e) =>
                              handlePinFieldChange(pin.id, 'pullMode', e.target.value as PullMode)
                            }
                            className="rounded border border-transparent hover:border-[#DCE0E4] bg-transparent py-0.5 font-mono text-xs text-slate-700 focus:outline-none"
                          >
                            <option value="NONE">NONE</option>
                            <option value="UP">PULLUP</option>
                            <option value="DOWN">PULLDOWN</option>
                            <option value="KEEPER">KEEPER</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2 text-slate-600 text-[11px] whitespace-nowrap">
                          {pin.bufferType}
                        </td>
                        <td className="py-1.5 px-1.5 text-right">
                          {!pin.locked && (
                            <button
                              type="button"
                              onClick={() => handleDeletePin(pin.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Delete pin"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Live Synchronized LPF Preview */}
            <div className="mt-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="font-mono text-xs font-semibold text-slate-700">
                  colorlight_5a75e.lpf (Live Synchronized)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={copyLpf}
                    className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    {copiedLpf ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedLpf ? 'Copied' : 'Copy LPF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile('colorlight_5a75e.lpf', lpfContent)}
                    className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download .lpf
                  </button>
                </div>
              </div>
              <pre className="rounded-md border border-[#DCE0E4] bg-[#F8FAFC] p-2.5 font-mono text-[11px] text-slate-700 max-h-36 overflow-y-auto leading-relaxed">
                {lpfContent}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
