import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Plus, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { COLORLIGHT_BOARDS, getDefaultPinsForRevision } from '../data/boards';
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

  const topRowHeaders = useMemo(
    () =>
      ['J8', 'J7', 'J6', 'J5', 'J4', 'J3', 'J2', 'J1']
        .map((id) => board.hub75Headers.find((h) => h.id === id))
        .filter((h): h is NonNullable<typeof h> => Boolean(h)),
    [board.hub75Headers]
  );

  const bottomRowHeaders = useMemo(
    () =>
      ['J9', 'J10', 'J11', 'J12', 'J13', 'J14', 'J15', 'J16']
        .map((id) => board.hub75Headers.find((h) => h.id === id))
        .filter((h): h is NonNullable<typeof h> => Boolean(h)),
    [board.hub75Headers]
  );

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

      {/* Split-Screen Pin Planner */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left Card: Physical Colorlight 5A-75E 16-Port PCB Pinout & Connectors */}
        <div className="xl:col-span-6 rounded-lg border border-[#DCE0E4] bg-white p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-[14.5px] font-semibold text-slate-900">
              {board.label} — 16-Port Physical Board Pinout
            </h3>
            <span className="font-mono text-[11px] text-slate-500">
              J1–J16 ({project.hub75BufferBypassed ? 'Bypassed' : '74HC245 Buffered'})
            </span>
          </div>

          {/* Board Layout Visual: Top J8..J1, Center Die/JTAG/I/O, Bottom J9..J16 */}
          <div className="rounded-lg border border-[#DCE0E4] bg-[#F8FAFC] p-3 space-y-3">
            {/* Top Row HUB75 Ports: J8 -> J1 (matches physical board layout) */}
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mb-1.5">
                Top Edge HUB75 Ports (J8 – J1)
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                {topRowHeaders.map((hdr) => {
                  const isSel = activeHubHeader.id === hdr.id;
                  const hasAssigned = Object.values(hdr.pins).some((p) =>
                    assignedPinsSet.has(p.toUpperCase())
                  );
                  return (
                    <button
                      key={hdr.id}
                      type="button"
                      onClick={() => setSelectedPortId(hdr.id)}
                      className={`rounded border px-1.5 py-1.5 text-center transition-all ${
                        isSel
                          ? 'border-[#007B80] bg-[#00979D] text-white shadow-sm ring-2 ring-[#00979D]/25'
                          : 'border-[#CBD5E1] bg-white text-slate-800 hover:border-[#00979D] hover:bg-[#00979D]/5'
                      }`}
                    >
                      <div className="font-mono text-[11px] font-bold leading-none flex items-center justify-center gap-1">
                        <span>{hdr.id}</span>
                        {hasAssigned && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isSel ? 'bg-[#F3C65F]' : 'bg-[#E47128]'
                            }`}
                          />
                        )}
                      </div>
                      <div
                        className={`font-mono text-[9px] mt-1 truncate ${
                          isSel ? 'text-white/85' : 'text-slate-500'
                        }`}
                      >
                        {hdr.pins.r0}·{hdr.pins.g0}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Center PCB Core: KEY1/LED1/OSC, ECP5 + JTAG, J19/J20 */}
            <div className="rounded-md border border-[#DCE0E4] bg-white p-3 grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
              {/* Onboard Pins */}
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedPinSite(board.oscPin)}
                  className={`w-full flex items-center justify-between rounded border px-2 py-1 font-mono text-[10.5px] transition-colors ${
                    selectedPinSite === board.oscPin
                      ? 'border-[#E47128] bg-[#E47128]/10 text-slate-900'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-700 hover:border-[#00979D]'
                  }`}
                >
                  <span className="font-medium">OSC 25MHz</span>
                  <span className="rounded bg-[#F3C65F] px-1.5 py-0.5 text-[10px] font-bold text-slate-900">
                    {board.oscPin}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPinSite(board.led1Pin)}
                  className={`w-full flex items-center justify-between rounded border px-2 py-1 font-mono text-[10.5px] transition-colors ${
                    selectedPinSite === board.led1Pin
                      ? 'border-[#E47128] bg-[#E47128]/10 text-slate-900'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-700 hover:border-[#00979D]'
                  }`}
                >
                  <span className="font-medium">LED1</span>
                  <span className="rounded bg-[#E47128] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {board.led1Pin}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPinSite(board.key1Pin)}
                  className={`w-full flex items-center justify-between rounded border px-2 py-1 font-mono text-[10.5px] transition-colors ${
                    selectedPinSite === board.key1Pin
                      ? 'border-[#E47128] bg-[#E47128]/10 text-slate-900'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-700 hover:border-[#00979D]'
                  }`}
                >
                  <span className="font-medium">KEY1</span>
                  <span className="rounded bg-[#00979D] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {board.key1Pin}
                  </span>
                </button>
              </div>

              {/* Center FPGA Die + JTAG */}
              <div className="flex flex-col items-center justify-center gap-1.5">
                <div className="w-24 h-14 rounded-md bg-[#1E293B] border-2 border-slate-600 flex flex-col items-center justify-center font-mono text-[10px] text-slate-100 shadow-xs">
                  <span className="font-bold text-[#F3C65F]">LATTICE</span>
                  <span>ECP5-25F</span>
                </div>
                <div
                  className="rounded border border-[#D5A235] bg-[#F3C65F]/25 px-2 py-0.5 font-mono text-[9.5px] font-medium text-slate-800 text-center"
                  title="JTAG Header: TDO, TCK, TDI, TMS, GND, 3.3V"
                >
                  JTAG: TDO · TCK · TDI · TMS
                </div>
              </div>

              {/* J19 & J20 Compact Headers */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-mono font-semibold text-slate-600">
                  J19 / J20 GPIO
                </div>
                <div className="flex flex-wrap gap-1">
                  {[...board.j19Pins, ...board.j20Pins]
                    .filter((jp) => jp.role !== 'gnd' && jp.role !== 'vcc')
                    .slice(0, 6)
                    .map((jp, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedPinSite(jp.pin)}
                        title={jp.note || jp.label}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                          selectedPinSite === jp.pin
                            ? 'bg-[#E47128] text-white'
                            : 'bg-[#00979D] text-white hover:bg-[#007B80]'
                        }`}
                      >
                        {jp.label}
                      </button>
                    ))}
                </div>
              </div>
            </div>

            {/* Bottom Row HUB75 Ports: J9 -> J16 */}
            <div>
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mb-1.5">
                Bottom Edge HUB75 Ports (J9 – J16)
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                {bottomRowHeaders.map((hdr) => {
                  const isSel = activeHubHeader.id === hdr.id;
                  const hasAssigned = Object.values(hdr.pins).some((p) =>
                    assignedPinsSet.has(p.toUpperCase())
                  );
                  return (
                    <button
                      key={hdr.id}
                      type="button"
                      onClick={() => setSelectedPortId(hdr.id)}
                      className={`rounded border px-1.5 py-1.5 text-center transition-all ${
                        isSel
                          ? 'border-[#007B80] bg-[#00979D] text-white shadow-sm ring-2 ring-[#00979D]/25'
                          : 'border-[#CBD5E1] bg-white text-slate-800 hover:border-[#00979D] hover:bg-[#00979D]/5'
                      }`}
                    >
                      <div className="font-mono text-[11px] font-bold leading-none flex items-center justify-center gap-1">
                        <span>{hdr.id}</span>
                        {hasAssigned && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isSel ? 'bg-[#F3C65F]' : 'bg-[#E47128]'
                            }`}
                          />
                        )}
                      </div>
                      <div
                        className={`font-mono text-[9px] mt-1 truncate ${
                          isSel ? 'text-white/85' : 'text-slate-500'
                        }`}
                      >
                        {hdr.pins.r0}·{hdr.pins.g0}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Selected HUB75 Connector 16-Pin (2x8) Pinout Matrix */}
          <div className="mt-3.5 rounded-md border border-[#DCE0E4] bg-[#F8FAFC] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <span className="rounded bg-[#00979D] px-2 py-0.5 font-mono text-xs font-bold text-white">
                  {activeHubHeader.id}
                </span>
                <span className="text-xs font-semibold text-slate-800">
                  16-Pin HUB75 Connector Pinout
                </span>
              </div>
              <span className="text-[11px] text-slate-500">
                Click any pin to select or add to LPF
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
                    ? 'bg-[#E47128] text-white'
                    : cell.kind === 'ctrl'
                    ? 'bg-[#00979D] text-white'
                    : 'bg-slate-600 text-white';

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={cell.pin === 'GND'}
                    onClick={() => handleAssignHubPin(activeHubHeader.id, cell.label, cell.pin)}
                    className={`flex items-center justify-between rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                      isSelected
                        ? 'border-[#00979D] bg-[#00979D]/10 ring-1 ring-[#00979D]'
                        : 'border-[#DCE0E4] bg-white hover:border-[#00979D]/60'
                    } disabled:opacity-65 disabled:cursor-default`}
                  >
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold w-9 text-center ${badgeCls}`}>
                      {cell.label}
                    </span>
                    <span className="font-semibold text-slate-800">{cell.pin}</span>
                    <span
                      className={`text-[10px] font-medium w-12 text-right ${
                        isAssigned ? 'text-[#00979D]' : 'text-slate-500'
                      }`}
                    >
                      {isAssigned ? 'LPF ✓' : cell.pin === 'GND' ? '—' : '+ Add'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="mt-2.5 text-[11px] text-slate-500 leading-relaxed">{board.notes}</p>
        </div>

        {/* Right Card: Pin Assignment Table & Live LPF Preview */}
        <div className="xl:col-span-6 rounded-lg border border-[#DCE0E4] bg-white p-5 flex flex-col justify-between">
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
