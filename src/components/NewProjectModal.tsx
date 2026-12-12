import React, { useState } from 'react';
import { Cpu, X } from 'lucide-react';
import { COLORLIGHT_BOARDS, getDefaultPinsForRevision } from '../data/boards';
import { createIdleBuildReport } from '../data/sampleProjects';
import { BlockColorTheme, BoardRevision, FpgaProject } from '../types/fpga';

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (project: FpgaProject) => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({ open, onClose, onCreate }) => {
  const [name, setName] = useState('custom_ecp5_design');
  const [description, setDescription] = useState('Custom Lattice ECP5-25F schematic design for Colorlight 5A-75E');
  const [boardRevision, setBoardRevision] = useState<BoardRevision>('v8.2');
  const [targetFreq, setTargetFreq] = useState(50);
  const [accentTheme, setAccentTheme] = useState<BlockColorTheme>('orange');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim() || 'untitled_ecp5';
    const filename = cleanName.endsWith('.ice') ? cleanName : `${cleanName}.ice`;
    const board = COLORLIGHT_BOARDS[boardRevision];

    const newProj: FpgaProject = {
      id: `proj_${Date.now()}`,
      name: cleanName,
      filename,
      description: description.trim() || `Target ${board.label}`,
      boardRevision,
      hub75BufferBypassed: false,
      accentTheme,
      iconKey: 'chip',
      updatedAt: new Date().toISOString().slice(0, 10),
      pins: getDefaultPinsForRevision(boardRevision).slice(0, 5),
      pllConfig: {
        clkinFreqMhz: 25.0,
        clkinPin: board.oscPin,
        feedbackMode: 'CLKOP',
        outputs: [
          { id: 'CLKOP', label: 'CLKOP (Primary Output)', enabled: true, targetFreqMhz: targetFreq, phaseDeg: 0 },
          { id: 'CLKOS', label: 'CLKOS (Secondary Output)', enabled: true, targetFreqMhz: 25.0, phaseDeg: 0 },
          { id: 'CLKOS2', label: 'CLKOS2 (Output 2)', enabled: false, targetFreqMhz: 100.0, phaseDeg: 0 },
          { id: 'CLKOS3', label: 'CLKOS3 (Output 3)', enabled: false, targetFreqMhz: 12.5, phaseDeg: 0 },
        ],
      },
      nodes: [
        { id: `n-board-${Date.now()}`, blockId: 'board_colorlight_5a75e', instanceName: 'BOARD_5A75E', x: 60, y: 170, parameterValues: { OSC_FREQ_MHZ: 25 } },
        { id: `n-pll-${Date.now()}`, blockId: 'ecppll', instanceName: 'sys_clk_gen', x: 320, y: 150, parameterValues: { CLKI_DIV: 1, CLKFB_DIV: 24, CLKOP_DIV: 12 } },
        { id: `n-top-${Date.now()}`, blockId: 'top_logic_blinky_uart', instanceName: 'TOP_LOGIC', x: 620, y: 140, parameterValues: { CLK_FREQ_HZ: targetFreq * 1_000_000, BAUD_RATE: 115200 } },
        { id: `n-j20-${Date.now()}`, blockId: 'j20_outputs', instanceName: 'J20_OUT', x: 960, y: 170, parameterValues: {} },
      ],
      wires: [],
      buildReport: createIdleBuildReport(targetFreq),
    };

    onCreate(newProj);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-lg border border-[#DCE0E4] bg-white shadow-xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-[#DCE0E4] bg-[#F4F6F7] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[#00979D]" />
            <h2 className="text-[15px] font-semibold text-slate-800">New ECP5 Project</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-slate-200/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Project Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded border border-[#DCE0E4] px-3 py-2 font-mono text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
              placeholder="e.g. my_riscv_soc"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Board Revision</label>
              <select
                value={boardRevision}
                onChange={(e) => setBoardRevision(e.target.value as BoardRevision)}
                className="w-full rounded border border-[#DCE0E4] bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
              >
                <option value="v8.2">Colorlight 5A-75E v8.2</option>
                <option value="v8.0">Colorlight 5A-75E v8.0</option>
                <option value="v7.1">Colorlight 5A-75E v7.1</option>
                <option value="v6.0">Colorlight 5A-75E v6.0</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Clock (MHz)</label>
              <input
                type="number"
                min={10}
                max={200}
                value={targetFreq}
                onChange={(e) => setTargetFreq(Number(e.target.value) || 50)}
                className="w-full rounded border border-[#DCE0E4] px-3 py-2 font-mono text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded border border-[#DCE0E4] px-3 py-2 text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Card Accent Color</label>
            <div className="flex items-center gap-2.5">
              {(
                [
                  { id: 'brown', color: '#C86D3B', label: 'SoC' },
                  { id: 'orange', color: '#E47128', label: 'Logic' },
                  { id: 'gold', color: '#F3C65F', label: 'Clock/DSP' },
                  { id: 'teal', color: '#00979D', label: 'I/O & Net' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setAccentTheme(t.id)}
                  className={`flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs ${
                    accentTheme === t.id
                      ? 'border-slate-800 bg-slate-100 font-medium text-slate-900'
                      : 'border-[#DCE0E4] text-slate-600'
                  }`}
                >
                  <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: t.color }} />
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[#DCE0E4] bg-[#F4F6F7] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#DCE0E4] bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded bg-[#E47128] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#cf611c]"
          >
            Create Project
          </button>
        </div>
      </form>
    </div>
  );
};
