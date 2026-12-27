import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Code2, Cpu, Upload, X } from 'lucide-react';
import { BlockCategory, BlockColorTheme, IpBlockDefinition } from '../types/fpga';
import { parseVerilogModule, sanitizeVerilogIdentifier } from '../utils/verilogParser';
import { lintVerilogSource } from '../utils/verilogLinter';
import { VerilogCodeEditor } from './VerilogCodeEditor';

interface CreateIpBlockModalProps {
  open: boolean;
  initialBlock?: IpBlockDefinition | null;
  prefillVerilog?: string;
  onClose: () => void;
  onSave: (block: IpBlockDefinition) => Promise<void> | void;
}

const VERILOG_TEMPLATES: Record<string, { label: string; code: string; theme: BlockColorTheme; category: BlockCategory }> = {
  counter: {
    label: 'Sync Counter / Blinker',
    category: 'clock-system',
    theme: 'orange',
    code: `module custom_pulse_counter #(
  parameter integer DIV_MAX = 25000000
) (
  input  wire        clk,
  input  wire        rst_n,
  input  wire        en,
  output reg         pulse_out,
  output reg  [15:0] count_val
);
  reg [31:0] div_cnt;

  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      div_cnt   <= 32'd0;
      pulse_out <= 1'b0;
      count_val <= 16'd0;
    end else if (en) begin
      if (div_cnt >= DIV_MAX - 1) begin
        div_cnt   <= 32'd0;
        pulse_out <= ~pulse_out;
        count_val <= count_val + 1'b1;
      end else begin
        div_cnt <= div_cnt + 1'b1;
      end
    end
  end
endmodule`,
  },
  comb: {
    label: 'Combinational Glue',
    category: 'display-io',
    theme: 'teal',
    code: `module custom_bus_mux #(
  parameter integer INVERT_OUT = 0
) (
  input  wire [7:0] a,
  input  wire [7:0] b,
  input  wire       sel,
  output wire [7:0] y
);
  wire [7:0] raw_y = sel ? b : a;
  assign y = INVERT_OUT ? ~raw_y : raw_y;
endmodule`,
  },
  fsm: {
    label: 'Debouncer + Edge Detector',
    category: 'board-io',
    theme: 'brown',
    code: `module key_debouncer #(
  parameter integer STABLE_CYCLES = 250000
) (
  input  wire clk,
  input  wire rst_n,
  input  wire key_in,
  output reg  key_clean,
  output reg  rising_pulse
);
  reg [1:0]  sync_r;
  reg [19:0] cnt;

  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      sync_r <= 2'b11;
      cnt <= 20'd0;
      key_clean <= 1'b1;
      rising_pulse <= 1'b0;
    end else begin
      sync_r <= {sync_r[0], key_in};
      rising_pulse <= 1'b0;
      if (sync_r[1] == key_clean) begin
        cnt <= 20'd0;
      end else if (cnt >= STABLE_CYCLES[19:0]) begin
        cnt <= 20'd0;
        key_clean <= sync_r[1];
        if (sync_r[1] == 1'b1) rising_pulse <= 1'b1;
      end else begin
        cnt <= cnt + 1'b1;
      end
    end
  end
endmodule`,
  },
};

export const CreateIpBlockModal: React.FC<CreateIpBlockModalProps> = ({
  open,
  initialBlock,
  prefillVerilog,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<BlockCategory>('display-io');
  const [colorTheme, setColorTheme] = useState<BlockColorTheme>('teal');
  const [symbolKey, setSymbolKey] = useState('chip_logic');
  const [estimatedLuts, setEstimatedLuts] = useState(24);
  const [verilogModule, setVerilogModule] = useState(VERILOG_TEMPLATES.counter.code);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    if (initialBlock) {
      setTitle(initialBlock.title);
      setSubtitle(initialBlock.subtitle);
      setDescription(initialBlock.description);
      setCategory(initialBlock.category);
      setColorTheme(initialBlock.colorTheme);
      setSymbolKey(initialBlock.symbolKey);
      setEstimatedLuts(initialBlock.resources.luts);
      setVerilogModule(initialBlock.verilogModule);
    } else {
      const code = prefillVerilog || VERILOG_TEMPLATES.counter.code;
      const parsed = parseVerilogModule(code);
      setTitle(parsed.moduleName || 'custom_ip_core');
      setSubtitle('Custom synthesizable Verilog-2001 module');
      setDescription('');
      setCategory('display-io');
      setColorTheme('teal');
      setSymbolKey('chip_logic');
      setEstimatedLuts(24);
      setVerilogModule(code);
    }
  }, [open, initialBlock, prefillVerilog]);

  const parsed = useMemo(() => parseVerilogModule(verilogModule), [verilogModule]);
  const lintErrors = useMemo(
    () => lintVerilogSource(verilogModule).filter((d) => d.severity === 'error'),
    [verilogModule]
  );

  if (!open) return null;

  const handleUploadVerilog = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      setVerilogModule(text);
      const p = parseVerilogModule(text);
      if (p.moduleName && !initialBlock) setTitle(p.moduleName);
    };
    reader.readAsText(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lintErrors.length > 0) {
      const first = lintErrors[0];
      setSubmitError(`Cannot save — Ln ${first.line}:${first.column}: ${first.message}`);
      return;
    }
    if (parsed.errors.length > 0 || !parsed.moduleName) {
      setSubmitError(parsed.errors[0] || 'Fix Verilog syntax errors before saving.');
      return;
    }

    setSaving(true);
    setSubmitError(null);
    try {
      const cleanId = initialBlock?.id || sanitizeVerilogIdentifier(parsed.moduleName, 'custom_ip');
      const block: IpBlockDefinition = {
        id: cleanId,
        name: parsed.moduleName,
        title: title.trim() || parsed.moduleName,
        subtitle: subtitle.trim() || `Custom IP (${parsed.ports.length} ports)`,
        category,
        colorTheme,
        symbolKey,
        description:
          description.trim() || `Custom Verilog-2001 module '${parsed.moduleName}' saved in SQLite.`,
        ports: parsed.ports,
        parameters: parsed.parameters,
        resources: {
          luts: Math.max(0, Number(estimatedLuts) || 0),
          ebrs: initialBlock?.resources.ebrs || 0,
          plls: initialBlock?.resources.plls || 0,
          dsps: initialBlock?.resources.dsps || 0,
        },
        verilogModule,
        isCustom: true,
      };
      await onSave(block);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save Custom IP block.');
    } finally {
      setSaving(false);
    }
  };

  const inputs = parsed.ports.filter((p) => p.direction === 'input');
  const outputs = parsed.ports.filter((p) => p.direction !== 'input');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-5">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-5xl rounded-lg border border-[#DCE0E4] bg-white shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="flex items-center justify-between border-b border-[#DCE0E4] bg-[#F4F6F7] px-5 py-3 shrink-0">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[#00979D]" />
            <h2 className="text-[15px] font-semibold text-slate-800">
              {initialBlock ? `Edit Custom IP: ${initialBlock.name}` : 'Create Custom Verilog-2001 IP Block'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-slate-200/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Metadata & Extracted Port Preview */}
          <div className="lg:col-span-5 space-y-3.5">
            {!initialBlock && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                  Starter RTL Templates
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(VERILOG_TEMPLATES).map(([key, tpl]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setVerilogModule(tpl.code);
                        const p = parseVerilogModule(tpl.code);
                        setTitle(p.moduleName || tpl.label);
                        setCategory(tpl.category);
                        setColorTheme(tpl.theme);
                      }}
                      className="rounded border border-[#DCE0E4] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-[#00979D] hover:text-[#007B80]"
                    >
                      {tpl.label}
                    </button>
                  ))}
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#DCE0E4] bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50">
                    <Upload className="w-3 h-3 text-[#00979D]" />
                    Load .v File
                    <input type="file" accept=".v,.sv" className="hidden" onChange={handleUploadVerilog} />
                  </label>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Display Title
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded border border-[#DCE0E4] px-2.5 py-1.5 font-mono text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as BlockCategory)}
                  className="w-full rounded border border-[#DCE0E4] bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
                >
                  <option value="clock-system">Clock &amp; System</option>
                  <option value="memory">Memory &amp; Data</option>
                  <option value="dsp">DSP &amp; Math</option>
                  <option value="processor-bus">Processors &amp; Bus</option>
                  <option value="networking">Networking</option>
                  <option value="display-io">Video &amp; Real-World I/O</option>
                  <option value="board-io">Buffers</option>
                  <option value="debug">Debug</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Subtitle
              </label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                className="w-full rounded border border-[#DCE0E4] px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
                placeholder="Brief hardware summary"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Color Theme
                </label>
                <select
                  value={colorTheme}
                  onChange={(e) => setColorTheme(e.target.value as BlockColorTheme)}
                  className="w-full rounded border border-[#DCE0E4] bg-white px-2 py-1.5 text-xs"
                >
                  <option value="teal">Teal (I/O)</option>
                  <option value="orange">Orange (Logic)</option>
                  <option value="gold">Gold (Clock)</option>
                  <option value="brown">Brown (CPU/Sys)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Symbol Icon
                </label>
                <select
                  value={symbolKey}
                  onChange={(e) => setSymbolKey(e.target.value)}
                  className="w-full rounded border border-[#DCE0E4] bg-white px-2 py-1.5 text-xs"
                >
                  <option value="chip_logic">IC Logic</option>
                  <option value="sine_pll">Clock / Sine</option>
                  <option value="riscv_cpu">CPU Core</option>
                  <option value="uart_serial">Serial / UART</option>
                  <option value="pwm_waves">PWM / Pulse</option>
                  <option value="bram_grid">Memory Grid</option>
                  <option value="led_matrix">LED / Video</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Est. LUT4s
                </label>
                <input
                  type="number"
                  min={0}
                  max={24288}
                  value={estimatedLuts}
                  onChange={(e) => setEstimatedLuts(Number(e.target.value) || 0)}
                  className="w-full rounded border border-[#DCE0E4] px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Description
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded border border-[#DCE0E4] px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#00979D] focus:outline-none"
                placeholder="Functional specification..."
              />
            </div>

            {/* Live Parsed Port & Parameter Summary */}
            <div className="rounded-md border border-[#DCE0E4] bg-[#F8FAFC] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  Live Verilog Parser
                </span>
                {parsed.errors.length === 0 ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    module {parsed.moduleName}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {parsed.errors.length} syntax error
                  </span>
                )}
              </div>

              {parsed.errors.length > 0 && (
                <div className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                  {parsed.errors.join(' · ')}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                <div>
                  <div className="text-[10px] font-sans font-semibold text-slate-500 mb-1">
                    Inputs ({inputs.length})
                  </div>
                  <div className="space-y-0.5 text-slate-700 max-h-24 overflow-y-auto">
                    {inputs.map((p) => (
                      <div key={p.id} className="truncate">
                        → {p.name}
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans font-semibold text-slate-500 mb-1">
                    Outputs ({outputs.length})
                  </div>
                  <div className="space-y-0.5 text-slate-700 max-h-24 overflow-y-auto">
                    {outputs.map((p) => (
                      <div key={p.id} className="truncate">
                        ← {p.name}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {parsed.parameters.length > 0 && (
                <div className="pt-1.5 border-t border-[#E2E8F0] text-[10.5px] font-mono text-slate-600">
                  Params: {parsed.parameters.map((p) => `${p.name}=${p.defaultValue}`).join(', ')}
                </div>
              )}
            </div>
          </div>

          {/* Right Verilog Code Editor */}
          <div className="lg:col-span-7 flex flex-col min-h-[360px]">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Code2 className="w-4 h-4 text-[#00979D]" />
                <span>Verilog-2001 RTL Module Source</span>
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                Auto-extracts ports &amp; parameters
              </span>
            </div>
            <VerilogCodeEditor
              value={verilogModule}
              onChange={setVerilogModule}
              heightClassName="flex-1 min-h-[340px]"
              fontSize="sm"
              showDiagnostics
              unsavedErrorMessage={
                lintErrors.length > 0 ? 'Fix syntax errors to save' : undefined
              }
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#DCE0E4] bg-[#F4F6F7] px-5 py-3 shrink-0">
          <div className="text-xs text-rose-600 font-medium">
            {submitError ||
              (lintErrors.length > 0
                ? `Cannot save: ${lintErrors.length} syntax ${lintErrors.length === 1 ? 'error' : 'errors'} (Ln ${lintErrors[0].line}: ${lintErrors[0].message})`
                : '')}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-[#DCE0E4] bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || parsed.errors.length > 0 || lintErrors.length > 0}
              className="rounded bg-[#00979D] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#007F85] disabled:opacity-50"
            >
              {saving ? 'Saving to SQLite...' : initialBlock ? 'Update Custom IP' : 'Save Custom IP'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
