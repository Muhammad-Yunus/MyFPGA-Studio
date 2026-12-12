import React, { useMemo, useState } from 'react';
import { ArrowRight, Cpu, FolderUp, Plus, Search, Trash2 } from 'lucide-react';
import { BlockColorTheme, FpgaProject } from '../types/fpga';
import { HardwareSymbol } from '../components/HardwareSymbol';

interface ProjectsViewProps {
  projects: FpgaProject[];
  activeProjectId: string;
  onOpenProject: (projectId: string) => void;
  onDeleteProject?: (projectId: string) => void;
  onOpenNewModal: () => void;
  onGoToImporter: () => void;
}

const THEME_HEADER_BG: Record<BlockColorTheme, string> = {
  brown: '#C86D3B',
  orange: '#E47128',
  gold: '#F3C65F',
  teal: '#00979D',
};

const ICON_MAP: Record<string, string> = {
  cpu: 'riscv_cpu',
  matrix: 'led_matrix',
  hub75: 'led_matrix',
  sine: 'sine_pll',
  display: 'video_sync',
  ethernet: 'rj45_eth',
  ice_graph: 'crossbar_matrix',
  chip: 'chip_logic',
};

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  activeProjectId,
  onOpenProject,
  onDeleteProject,
  onOpenNewModal,
  onGoToImporter,
}) => {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.boardRevision.toLowerCase().includes(q)
    );
  }, [projects, search]);

  return (
    <div className="h-full flex flex-col bg-[#F8FAFC] overflow-y-auto">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DCE0E4] bg-white px-6 py-3.5">
        <div className="flex items-center gap-2 text-[14px]">
          <span className="text-slate-500">Workspace</span>
          <span className="text-slate-400">/</span>
          <span className="font-semibold text-slate-800">My Projects &amp; Templates</span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects..."
              className="w-56 rounded-md border border-[#DCE0E4] bg-white pl-8 pr-3 py-1.5 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-[#00979D] focus:outline-none"
            />
          </div>

          <button
            onClick={onOpenNewModal}
            className="flex items-center gap-1.5 rounded-md bg-[#E47128] px-3.5 py-1.5 text-[13px] font-medium text-white hover:bg-[#cf611c] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New ECP5 Project
          </button>

          <button
            onClick={onGoToImporter}
            className="flex items-center gap-1.5 rounded-md border border-[#DCE0E4] bg-white px-3.5 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderUp className="w-4 h-4 text-slate-600" />
            Import .ice File
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="p-6 max-w-[1380px] w-full mx-auto">
        <div className="mb-5">
          <h2 className="text-[18px] font-semibold text-slate-900">
            Recent Projects &amp; FPGA Templates
          </h2>
          <p className="text-[13px] text-slate-500 mt-0.5 tabular-nums">
            {filtered.length} {filtered.length === 1 ? 'Project' : 'Projects'} stored in SQLite · Target Device: Lattice LFE5U-25F-6BG256C
          </p>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-white p-10 text-center">
            <Cpu className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700">No matching FPGA projects found</p>
            <p className="text-xs text-slate-500 mt-1">
              Clear your search filter or create a new ECP5 schematic project.
            </p>
            <button
              onClick={() => setSearch('')}
              className="mt-3 rounded border border-[#DCE0E4] bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((proj) => {
              const headerColor = THEME_HEADER_BG[proj.accentTheme] || '#E47128';
              const isGold = proj.accentTheme === 'gold';
              const isActive = proj.id === activeProjectId;
              const rep = proj.buildReport;
              const hasRealBuild = rep.status === 'success' && rep.achievedFreqMhz > 0;
              const hasPreflightPass = rep.status === 'success' && rep.runner === 'preflight';
              const lutPct = Math.round((rep.lutsUsed / rep.lutsTotal) * 100);
              const ebrPct = Math.round((rep.ebrUsed / rep.ebrTotal) * 100);

              const summaryLine = hasRealBuild
                ? `${lutPct}% LUTs · ${ebrPct}% EBR · ${rep.achievedFreqMhz.toFixed(1)} MHz`
                : hasPreflightPass
                ? `Pre-Flight OK · ${proj.nodes.length} Blocks · ${proj.pins.length} Pins`
                : `${proj.nodes.length} Blocks · ${proj.wires.length} Nets · Not built`;

              return (
                <div
                  key={proj.id}
                  onClick={() => onOpenProject(proj.id)}
                  className={`group cursor-pointer rounded-lg border bg-white overflow-hidden transition-all hover:shadow-md hover:-translate-y-0.5 flex flex-col ${
                    isActive ? 'border-[#00979D] ring-1 ring-[#00979D]/30' : 'border-[#DCE0E4]'
                  }`}
                >
                  <div className="h-[3px] w-full shrink-0" style={{ backgroundColor: headerColor }} />

                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                    <div>
                      <div className="flex items-start gap-2.5">
                        <div
                          className="w-9 h-9 rounded-md flex items-center justify-center shrink-0 border border-black/10"
                          style={{ backgroundColor: headerColor }}
                        >
                          <HardwareSymbol
                            symbolKey={ICON_MAP[proj.iconKey] || 'chip_logic'}
                            stroke={isGold ? '#1E293B' : '#FFFFFF'}
                            className="w-5 h-5"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <h3 className="text-[13.5px] font-semibold text-slate-900 font-mono truncate">
                              {proj.name}
                            </h3>
                            <div className="flex items-center gap-1 shrink-0">
                              {isActive && (
                                <span className="rounded bg-[#00979D]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#007B80]">
                                  Active
                                </span>
                              )}
                              {onDeleteProject && projects.length > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteProject(proj.id);
                                  }}
                                  title="Delete project from SQLite"
                                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            Colorlight 5A-75E {proj.boardRevision}
                          </div>
                        </div>
                      </div>

                      <p className="text-[12px] text-slate-600 mt-2.5 leading-snug line-clamp-2">
                        {proj.description}
                      </p>
                    </div>

                    <div className="pt-2.5 border-t border-[#F1F5F9] flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums truncate">
                        {summaryLine}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#00979D] group-hover:translate-x-0.5 transition-transform shrink-0">
                        Open
                        <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
