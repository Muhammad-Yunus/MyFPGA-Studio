import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Plus, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { COLORLIGHT_BOARDS, getDefaultPinsForRevision } from '../data/boards';
import { ColorlightBoardPinout } from '../components/ColorlightBoardPinout';
import { BoardRevision, FpgaProject, IoStandard, PinAssignment, PullMode } from '../types/fpga';
import { downloadTextFile, generateLpfContent } from '../utils/codeGenerators';

interface PinPlannerViewProps {
  project: FpgaProject;
  onUpdateProject: (updater: (prev: FpgaProject) => FpgaProject, logMsg?: string) => void;
}

export const PinPlannerView: React.FC<PinPlannerViewProps> = ({ project, onUpdateProject }) => {
  const board = COLORLIGHT_BOARDS[project.boardRevision];
  const [selectedPinSite, setSelectedPinSite] = useState<string | null>(null);
  const [copiedLpf, setCopiedLpf] = useState(false);

  const lpfContent = useMemo(() => generateLpfContent(project), [project]);

  const handleRevisionChange = (rev: BoardRevision) => {
    const updatedPins = getDefaultPinsForRevision(rev);
    onUpdateProject(
      (p) => ({
        ...p,
        boardRevision: rev,
        pins: updatedPins,
        pllConfig: { ...p.pllConfig, clkinPin: COLORLIGHT_BOARDS[rev].oscPin },
      }),
      `Switched board target to Colorlight 5A-75E ${rev} and updated pin constraints.`
    );
  };

  const handlePinFieldChange = (
    pinId: string,
    field: keyof PinAssignment,
    value: string
  ) => {
    onUpdateProject((p) => ({
      ...p,
      pins: p.pins.map((pin) => {
        if (pin.id !== pinId) return pin;
        // Enforce 74HC245 output-only direction if not bypassed
        if (field === 'direction' && pin.isHub75 && !p.hub75BufferBypassed && value !== 'OUTPUT') {
          return pin;
        }
        return { ...pin, [field]: value };
      }),
    }));
  };

  const handleAddPin = () => {
    const newPin: PinAssignment = {
      id: `pin_${Date.now()}`,
      signalName: `gpio_user_${project.pins.length}`,
      physicalPin: selectedPinSite && selectedPinSite !== 'GND' && selectedPinSite !== '3V3' ? selectedPinSite : 'G3',
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Direct',
      connector: 'J19',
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

  const copyLpf = () => {
    navigator.clipboard.writeText(lpfContent);
    setCopiedLpf(true);
    setTimeout(() => setCopiedLpf(false), 1800);
  };

  const [selectedPortId, setSelectedPortId] = useState<string>('J1');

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

    const newPin: PinAssignment = {
      id: `pin_${Date.now()}_${fpgaPin}`,
      signalName: normalizedSig,
      physicalPin: fpgaPin,
      ioStandard: 'LVCMOS33',
      direction: 'OUTPUT',
      pullMode: 'NONE',
      bufferType: 'Buffered (74HC245)',
      connector: `HUB75 ${portId}`,
      isHub75: true,
    };
    onUpdateProject(
      (p) => ({ ...p, pins: [...p.pins, newPin] }),
      `Assigned HUB75 ${portId}.${sigLabel} -> ${fpgaPin} in LPF.`
    );
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F8FAFC] p-5">
      {/* Top Board Revision & Safety Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#DCE0E4] bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[13px] font-semibold text-slate-800">PCB Revision:</span>
          <div className="flex items-center gap-1 rounded-md bg-[#F1F5F9] p-1">
            {(['v6.0', 'v7.1', 'v8.0', 'v8.2'] as BoardRevision[]).map((rev) => (
              <button
                key={rev}
                onClick={() => handleRevisionChange(rev)}
                className={`rounded px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                  project.boardRevision === rev
                    ? 'bg-[#00979D] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {rev}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500">{board.phyModel}</span>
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

      {/* Full-Width Interactive Vector Colorlight 5A-75E Board Pinout */}
      <div className="mb-5">
        <ColorlightBoardPinout
          board={board}
          selectedPortId={activeHubHeader.id}
          selectedPinSite={selectedPinSite}
          assignedPinsSet={assignedPinsSet}
          hub75BufferBypassed={project.hub75BufferBypassed}
          onSelectPort={setSelectedPortId}
          onSelectPinSite={setSelectedPinSite}
          onAssignHubPin={handleAssignHubPin}
        />
      </div>

      {/* Bottom Workspace: Selected Header Quick-Assign + LPF Pin Table & Live LPF */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left Card: Selected HUB75 Connector Matrix & Hardware Notes */}
        <div className="xl:col-span-5 rounded-lg border border-[#DCE0E4] bg-white p-4 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <span className="rounded bg-[#00979D] px-2 py-0.5 font-mono text-xs font-bold text-white">
                  {activeHubHeader.id}
                </span>
                <span className="text-[14px] font-semibold text-slate-900">
                  16-Pin HUB75 Connector Pinout
                </span>
              </div>
              <span className="text-[11px] text-slate-500">
                Click any pin on diagram or below to add to LPF
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { label: 'R0', pin: activeHubHeader.pins.r0, kind: 'rgb' },
                  { label: 'G0', pin: activeHubHeader.pins.g0, kind: 'rgb' },
                  { label: 'B0', pin: activeHubHeader.pins.b0, kind: 'rgb' },
                  { label: 'GND', pin: 'GND', kind: 'gnd' },
                  { label: 'R1', pin: activeHubHeader.pins.r1, kind: 'rgb' },
                  { label: 'G1', pin: activeHubHeader.pins.g1, kind: 'rgb' },
                  { label: 'B1', pin: activeHubHeader.pins.b1, kind: 'rgb' },
                  { label: 'E', pin: activeHubHeader.pins.e, kind: 'ctrl' },
                  { label: 'A', pin: activeHubHeader.pins.a, kind: 'ctrl' },
                  { label: 'B', pin: activeHubHeader.pins.b, kind: 'ctrl' },
                  { label: 'C', pin: activeHubHeader.pins.c, kind: 'ctrl' },
                  { label: 'D', pin: activeHubHeader.pins.d, kind: 'ctrl' },
                  { label: 'CLK', pin: activeHubHeader.pins.clk, kind: 'ctrl' },
                  { label: 'STB', pin: activeHubHeader.pins.lat, kind: 'ctrl' },
                  { label: 'OE', pin: activeHubHeader.pins.oe, kind: 'ctrl' },
                  { label: 'GND', pin: 'GND', kind: 'gnd' },
                ] as const
              ).map((cell, idx) => {
                const isAssigned = cell.pin !== 'GND' && assignedPinsSet.has(cell.pin);
                const isSelected = selectedPinSite === cell.pin;
                const badgeCls =
                  cell.kind === 'rgb'
                    ? 'bg-[#00979D] text-white'
                    : cell.kind === 'ctrl'
                    ? 'bg-[#3b5998] text-white'
                    : 'bg-slate-600 text-white';

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={cell.pin === 'GND'}
                    onClick={() => handleAssignHubPin(activeHubHeader.id, cell.label, cell.pin)}
                    className={`flex items-center justify-between rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                      isSelected
                        ? 'border-[#E47128] bg-[#E47128]/10 ring-1 ring-[#E47128]'
                        : 'border-[#DCE0E4] bg-[#F8FAFC] hover:border-[#00979D]/60'
                    } disabled:opacity-65 disabled:cursor-default`}
                  >
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold w-9 text-center ${badgeCls}`}>
                      {cell.label}
                    </span>
                    <span className="font-semibold text-slate-800">{cell.pin}</span>
                    <span
                      className={`text-[10px] font-medium w-12 text-right ${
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

          <p className="mt-3 pt-2.5 border-t border-[#E2E8F0] text-[11px] text-slate-500 leading-relaxed">
            {board.notes}
          </p>
        </div>

        {/* Right Card: Pin Assignment Table & Live LPF Preview */}
        <div className="xl:col-span-7 rounded-lg border border-[#DCE0E4] bg-white p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[15px] font-semibold text-slate-900">
                Pin Assignment &amp; LPF Configuration
              </h3>
              <button
                onClick={handleAddPin}
                className="inline-flex items-center gap-1 rounded bg-[#00979D] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#007F85]"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Signal Pin
              </button>
            </div>

            <div className="overflow-x-auto border border-[#E2E8F0] rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-slate-600 font-semibold">
                    <th className="py-2.5 px-3">Signal Name</th>
                    <th className="py-2.5 px-2.5">Physical Pin</th>
                    <th className="py-2.5 px-2.5">I/O Standard</th>
                    <th className="py-2.5 px-2.5">Direction</th>
                    <th className="py-2.5 px-2.5">Pull Mode</th>
                    <th className="py-2.5 px-2.5">Buffer Type</th>
                    <th className="py-2.5 px-2 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {project.pins.map((pin) => (
                    <tr key={pin.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={pin.signalName}
                          onChange={(e) => handlePinFieldChange(pin.id, 'signalName', e.target.value)}
                          className="w-full min-w-[100px] rounded border border-transparent hover:border-[#DCE0E4] focus:border-[#00979D] focus:outline-none px-1.5 py-0.5 font-mono text-xs text-slate-800"
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <input
                          type="text"
                          value={pin.physicalPin}
                          onChange={(e) =>
                            handlePinFieldChange(pin.id, 'physicalPin', e.target.value.toUpperCase())
                          }
                          className="w-16 rounded border border-transparent hover:border-[#DCE0E4] focus:border-[#00979D] focus:outline-none px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-800"
                        />
                      </td>
                      <td className="py-2 px-2.5">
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
                      <td className="py-2 px-2.5">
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
                      <td className="py-2 px-2.5">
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
                      <td className="py-2 px-2.5 text-slate-600 text-[11.5px] whitespace-nowrap">
                        {pin.bufferType}
                      </td>
                      <td className="py-2 px-2 text-right">
                        {!pin.locked && (
                          <button
                            onClick={() => handleDeletePin(pin.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="Delete pin"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Synchronized LPF Preview */}
          <div className="mt-4">
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-mono text-xs font-semibold text-slate-700">
                colorlight_5a75e.lpf (Live Synchronized)
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={copyLpf}
                  className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copiedLpf ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedLpf ? 'Copied' : 'Copy LPF'}
                </button>
                <button
                  onClick={() => downloadTextFile('colorlight_5a75e.lpf', lpfContent)}
                  className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download .lpf
                </button>
              </div>
            </div>
            <pre className="rounded-md border border-[#DCE0E4] bg-[#F8FAFC] p-3 font-mono text-[11px] text-slate-700 max-h-44 overflow-y-auto leading-relaxed">
              {lpfContent}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
