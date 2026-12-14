import React, { useMemo, useState } from 'react';
import { Code2, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { CATALOG_BLOCKS_ONLY, IP_COLLECTION_META, getBlockCollection } from '../data/ipCatalog';
import { BlockCategory, BlockColorTheme, IpBlockCollection, IpBlockDefinition } from '../types/fpga';
import { HardwareSymbol } from '../components/HardwareSymbol';
import { VerilogCodeEditor } from '../components/VerilogCodeEditor';
import { CreateIpBlockModal } from '../components/CreateIpBlockModal';

interface IpLibraryViewProps {
  customIpBlocks: IpBlockDefinition[];
  onAddBlockToCanvas: (block: IpBlockDefinition) => void;
  onSaveCustomIp: (block: IpBlockDefinition) => Promise<void>;
  onDeleteCustomIp: (blockId: string) => Promise<void>;
}

const THEME_STYLES: Record<
  BlockColorTheme,
  { accent: string; iconText: string; portSquare: string }
> = {
  gold: {
    accent: '#F3C65F',
    iconText: '#1E293B',
    portSquare: '#D9A73E',
  },
  brown: {
    accent: '#C86D3B',
    iconText: '#FFFFFF',
    portSquare: '#C86D3B',
  },
  orange: {
    accent: '#E47128',
    iconText: '#FFFFFF',
    portSquare: '#E47128',
  },
  teal: {
    accent: '#00979D',
    iconText: '#FFFFFF',
    portSquare: '#00979D',
  },
};

const CATEGORY_TABS: Array<{ id: 'all' | 'custom' | BlockCategory; label: string }> = [
  { id: 'all', label: 'All Categories' },
  { id: 'custom', label: 'My Custom IPs' },
  { id: 'clock-system', label: 'Clock & System' },
  { id: 'memory', label: 'Memory & Data' },
  { id: 'dsp', label: 'DSP & Math' },
  { id: 'processor-bus', label: 'Processors & Bus' },
  { id: 'networking', label: 'Networking' },
  { id: 'display-io', label: 'Video & Real-World I/O' },
  { id: 'board-io', label: 'Buffers' },
  { id: 'debug', label: 'Debug' },
];

export const IpLibraryView: React.FC<IpLibraryViewProps> = ({
  customIpBlocks,
  onAddBlockToCanvas,
  onSaveCustomIp,
  onDeleteCustomIp,
}) => {
  const [collectionFilter, setCollectionFilter] = useState<'all' | IpBlockCollection>('all');
  const [category, setCategory] = useState<'all' | 'custom' | BlockCategory>('all');
  const [search, setSearch] = useState('');
  const [inspectBlock, setInspectBlock] = useState<IpBlockDefinition | null>(null);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<IpBlockDefinition | null>(null);

  const allBlocks = useMemo(() => {
    const customMarked = customIpBlocks.map((b) => ({ ...b, isCustom: true }));
    const seen = new Set<string>();
    return [...customMarked, ...CATALOG_BLOCKS_ONLY].filter((b) => {
      if (seen.has(b.id)) return false;
      seen.add(b.id);
      return true;
    });
  }, [customIpBlocks]);

  const collectionCounts = useMemo(() => {
    const counts = new Map<IpBlockCollection, number>();
    for (const b of allBlocks) {
      const col = getBlockCollection(b);
      counts.set(col, (counts.get(col) || 0) + 1);
    }
    return counts;
  }, [allBlocks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allBlocks.filter((b) => {
      const colMatch =
        collectionFilter === 'all' ? true : getBlockCollection(b) === collectionFilter;
      const catMatch =
        category === 'all'
          ? true
          : category === 'custom'
          ? Boolean(b.isCustom)
          : b.category === category;
      const textMatch =
        !q ||
        b.name.toLowerCase().includes(q) ||
        b.title.toLowerCase().includes(q) ||
        b.subtitle.toLowerCase().includes(q) ||
        (b.collection || '').toLowerCase().includes(q) ||
        b.ports.some((p) => p.name.toLowerCase().includes(q));
      return colMatch && catMatch && textMatch;
    });
  }, [allBlocks, collectionFilter, category, search]);

  return (
    <div className="h-full flex flex-col bg-[#F8FAFC] overflow-y-auto">
      {/* Header & Category Bar */}
      <div className="border-b border-[#DCE0E4] bg-white px-6 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-[17px] font-semibold text-slate-900">
              FPGA IP Blocks Catalog — Lattice ECP5 &amp; Icestudio (Colorlight 5A-75E)
            </h2>
            <p className="text-[12px] text-slate-500 mt-0.5 tabular-nums">
              {allBlocks.length} IP modules ({customIpBlocks.length} custom in SQLite) with Verilog-2001 port widths &amp; parameters
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search IP blocks or ports..."
                className="w-56 rounded-md border border-[#DCE0E4] bg-white pl-8 pr-3 py-1.5 text-[12.5px] text-slate-800 placeholder:text-slate-400 focus:border-[#00979D] focus:outline-none"
              />
            </div>

            <button
              onClick={() => {
                setEditingBlock(null);
                setCreatorOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#E47128] px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#cf611c] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Create Custom IP
            </button>
          </div>
        </div>

        {/* Collection Filter Bar */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
            Collection
          </span>
          <button
            onClick={() => setCollectionFilter('all')}
            className={`rounded px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              collectionFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-[#F1F5F9] text-slate-600 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            All Collections ({allBlocks.length})
          </button>
          {IP_COLLECTION_META.map((col) => (
            <button
              key={col.id}
              onClick={() => setCollectionFilter(col.id)}
              className={`rounded px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                collectionFilter === col.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-[#F1F5F9] text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {col.label} ({collectionCounts.get(col.id) || 0})
            </button>
          ))}
        </div>

        {/* Functional Category Bar */}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
            Category
          </span>
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setCategory(tab.id)}
              className={`rounded px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                category === tab.id
                  ? 'bg-[#00979D] text-white'
                  : 'bg-[#F1F5F9] text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {tab.label}
              {tab.id === 'custom' ? ` (${customIpBlocks.length})` : ''}
            </button>
          ))}
        </div>
      </div>

      {/* Compact Block Grid */}
      <div className="p-5 max-w-[1480px] w-full mx-auto">
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-white p-10 text-center">
            <p className="text-sm font-medium text-slate-700">No matching IP blocks found</p>
            <p className="text-xs text-slate-500 mt-1">
              Adjust your category filter or create a new custom Verilog-2001 IP block.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {filtered.map((block) => {
              const theme = THEME_STYLES[block.colorTheme];
              const inputs = block.ports.filter((p) => p.direction === 'input');
              const outputs = block.ports.filter((p) => p.direction !== 'input');
              const visibleInputs = inputs.slice(0, 4);
              const visibleOutputs = outputs.slice(0, 4);
              const extraCount =
                Math.max(0, inputs.length - 4) + Math.max(0, outputs.length - 4);

              return (
                <div
                  key={block.id}
                  className="rounded-lg border border-[#DCE0E4] bg-white overflow-hidden shadow-xs flex flex-col justify-between transition-all hover:shadow-md hover:border-slate-300"
                >
                  {/* Slim Color Accent Bar */}
                  <div className="h-[3px] w-full shrink-0" style={{ backgroundColor: theme.accent }} />

                  {/* Compact Header */}
                  <div className="px-3 pt-2.5 pb-2 border-b border-[#F1F5F9] flex items-start gap-2.5">
                    <div
                      className="w-10 h-10 rounded-md flex items-center justify-center shrink-0 border border-black/10"
                      style={{ backgroundColor: theme.accent }}
                    >
                      <HardwareSymbol
                        symbolKey={block.symbolKey}
                        stroke={theme.iconText}
                        className="w-7 h-7"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <h3 className="font-mono text-[12.5px] font-semibold text-slate-900 truncate">
                          {block.title}
                        </h3>
                        <div className="flex items-center gap-1 shrink-0">
                          {block.isCustom && (
                            <span className="rounded bg-[#00979D]/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#007B80]">
                              Custom
                            </span>
                          )}
                          <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 tabular-nums">
                            ~{block.resources.luts} LUTs
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">{block.subtitle}</p>
                    </div>
                  </div>

                  {/* Clean 2-Column Port Summary */}
                  <div className="px-3 py-2 flex-1 flex flex-col justify-between gap-1.5">
                    <div className="grid grid-cols-2 gap-2 items-start">
                      <div className="space-y-1 min-w-0">
                        {visibleInputs.map((p) => (
                          <div key={p.id} className="flex items-center gap-1.5 min-w-0" title={p.name}>
                            <span
                              className="w-2 h-2 rounded-[2px] shrink-0 border border-black/15"
                              style={{ backgroundColor: theme.portSquare }}
                            />
                            <span className="font-mono text-[10.5px] text-slate-700 truncate">
                              {p.name}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-1 min-w-0">
                        {visibleOutputs.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-end gap-1.5 min-w-0"
                            title={p.name}
                          >
                            <span className="font-mono text-[10.5px] text-slate-700 truncate text-right">
                              {p.name}
                            </span>
                            <span
                              className="w-2 h-2 rounded-[2px] shrink-0 border border-black/15"
                              style={{ backgroundColor: theme.portSquare }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {extraCount > 0 && (
                      <div className="text-center font-mono text-[10px] text-slate-400 pt-0.5">
                        +{extraCount} more {extraCount === 1 ? 'port' : 'ports'}
                      </div>
                    )}
                  </div>

                  {/* Compact Footer Actions */}
                  <div className="px-3 py-2 bg-[#F8FAFC] border-t border-[#F1F5F9] flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setInspectBlock(block)}
                        className="inline-flex items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Code2 className="w-3 h-3 text-slate-500" />
                        RTL
                      </button>

                      {block.isCustom && (
                        <>
                          <button
                            onClick={() => {
                              setEditingBlock(block);
                              setCreatorOpen(true);
                            }}
                            title="Edit Custom IP"
                            className="rounded border border-[#DCE0E4] bg-white p-1 text-slate-600 hover:text-[#00979D]"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => onDeleteCustomIp(block.id)}
                            title="Delete Custom IP"
                            className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-600 hover:bg-rose-100"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>

                    <button
                      onClick={() => onAddBlockToCanvas(block)}
                      className="inline-flex items-center gap-1 rounded bg-[#00979D] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#007F85]"
                    >
                      <Plus className="w-3 h-3" />
                      Add to Canvas
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Inspect RTL Modal with Syntax Highlighting */}
      {inspectBlock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-3xl rounded-lg border border-[#DCE0E4] bg-white shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between border-b border-[#DCE0E4] bg-[#F4F6F7] px-5 py-3 shrink-0">
              <div>
                <h3 className="font-mono text-sm font-semibold text-slate-900">
                  {inspectBlock.name}.v
                </h3>
                <p className="text-xs text-slate-500">{inspectBlock.description}</p>
              </div>
              <button
                onClick={() => setInspectBlock(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-[#0F172A] flex-1 min-h-0 flex">
              <VerilogCodeEditor
                value={inspectBlock.verilogModule}
                readOnly
                heightClassName="h-[58vh] w-full"
                fontSize="md"
              />
            </div>
            <div className="flex items-center justify-between border-t border-[#DCE0E4] bg-[#F4F6F7] px-5 py-3 shrink-0">
              <div className="text-xs text-slate-600 font-mono tabular-nums">
                Est. Footprint: {inspectBlock.resources.luts} LUT4 · {inspectBlock.resources.ebrs} DP16KD ·{' '}
                {inspectBlock.resources.dsps} MULT18X18D
              </div>
              <button
                onClick={() => {
                  onAddBlockToCanvas(inspectBlock);
                  setInspectBlock(null);
                }}
                className="rounded bg-[#00979D] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#007F85]"
              >
                Add to Canvas Workspace
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom IP Block Creator / Editor */}
      <CreateIpBlockModal
        open={creatorOpen}
        initialBlock={editingBlock}
        onClose={() => {
          setCreatorOpen(false);
          setEditingBlock(null);
        }}
        onSave={onSaveCustomIp}
      />
    </div>
  );
};
