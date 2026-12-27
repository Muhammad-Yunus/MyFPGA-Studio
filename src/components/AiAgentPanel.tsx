import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Loader2,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { BridgeState, FpgaProject, IpBlockDefinition, PipelineStageId } from '../types/fpga';
import {
  AgentChatMessage,
  AgentPipelineStageResult,
  AgentToolTrace,
  computeResourceSummary,
  runAgentLoop,
} from '../utils/aiAgentExecutor';
import { MarkdownNoteContent } from './MarkdownNoteContent';

interface AiAgentPanelProps {
  open: boolean;
  onClose: () => void;
  project: FpgaProject;
  customIpBlocks: IpBlockDefinition[];
  bridge: BridgeState;
  onReplaceProject: (next: FpgaProject, consoleMessage?: string) => void;
  onRunStageForAgent: (
    stage: PipelineStageId,
    projectOverride: FpgaProject
  ) => Promise<AgentPipelineStageResult>;
  onConfirmFlash: () => Promise<void>;
}

const QUICK_PROMPTS: Array<{ label: string; prompt: string }> = [
  {
    label: 'LED Blink 1 Hz (P6 → T6)',
    prompt:
      'Buatkan rangkaian LED blinking 1 Hz pakai clock onboard P6 dan output LED onboard T6, susun rapi dengan auto layout, verifikasi RTL/LPF, lalu jalankan synthesis sampai bitstream.',
  },
  {
    label: 'Button Toggle LED (R7 → T6)',
    prompt:
      'Buatkan rangkaian tombol onboard R7 dengan debouncer/button_tic untuk toggle LED onboard T6 (klik nyala, klik lagi mati). Gunakan blok yang ada di katalog, verifikasi sampai lolos.',
  },
  {
    label: '4-LED Ring Counter (HUB75 J1)',
    prompt:
      'Buatkan rangkaian 4 output LED berjalan (ring counter) yang semuanya ditempatkan rapi di pin HUB75 J1 (bukan campur T6), pakai clock P6, rapikan layout dan verifikasi.',
  },
  {
    label: 'Audit & Build Pipeline',
    prompt:
      'Inspect workspace saat ini, cek resource usage ECP5-25F, koneksi dan pin assignment. Kalau ada error perbaiki dulu, lalu jalankan verifikasi, synthesis, place & route, dan generate bitstream.',
  },
];

function ResourceBar({
  label,
  used,
  max,
  pct,
}: {
  label: string;
  used: number;
  max: number;
  pct: number;
}) {
  const clamped = Math.min(100, pct);
  const barColor =
    used > max
      ? 'bg-rose-500'
      : pct >= 80
      ? 'bg-amber-500'
      : 'bg-[#00979D]';
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-600 mb-0.5 tabular-nums">
        <span className="font-semibold text-slate-700">{label}</span>
        <span>
          {used}/{max}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${barColor}`}
          style={{ width: `${Math.max(used > 0 ? 4 : 0, clamped)}%` }}
        />
      </div>
    </div>
  );
}

function ToolTraceCard({ trace }: { trace: AgentToolTrace }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      className={`rounded border text-[11px] overflow-hidden ${
        trace.requiresConfirmation
          ? 'border-amber-300 bg-amber-50/70'
          : trace.ok
          ? 'border-slate-200 bg-slate-50'
          : 'border-rose-200 bg-rose-50/70'
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-2 py-1 flex items-center gap-1.5 text-left hover:bg-black/5 transition-colors"
      >
        {trace.requiresConfirmation ? (
          <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
        ) : trace.ok ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        ) : (
          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
        )}
        <span className="font-mono font-semibold text-slate-800 shrink-0">
          {trace.name}
        </span>
        <span className="text-slate-600 truncate flex-1">{trace.summary}</span>
        <span className="text-[10px] font-mono text-slate-400 shrink-0 tabular-nums">
          {trace.durationMs}ms
        </span>
        {expanded ? (
          <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
        ) : (
          <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-slate-200/80 bg-white px-2 py-1.5 space-y-1.5 font-mono text-[10px]">
          <div>
            <div className="text-[9.5px] uppercase tracking-wide text-slate-400 font-sans font-semibold mb-0.5">
              Arguments
            </div>
            <pre className="whitespace-pre-wrap break-all text-slate-700 bg-slate-50 rounded p-1.5 max-h-28 overflow-auto">
              {JSON.stringify(trace.args, null, 2)}
            </pre>
          </div>
          <div>
            <div className="text-[9.5px] uppercase tracking-wide text-slate-400 font-sans font-semibold mb-0.5">
              Result
            </div>
            <pre className="whitespace-pre-wrap break-all text-slate-700 bg-slate-50 rounded p-1.5 max-h-40 overflow-auto">
              {JSON.stringify(trace.result, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

export const AiAgentPanel: React.FC<AiAgentPanelProps> = ({
  open,
  onClose,
  project,
  customIpBlocks,
  bridge,
  onReplaceProject,
  onRunStageForAgent,
  onConfirmFlash,
}) => {
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [running, setRunning] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [liveTraces, setLiveTraces] = useState<AgentToolTrace[]>([]);
  const [allowAutoFlash, setAllowAutoFlash] = useState(false);
  const [flashingNow, setFlashingNow] = useState(false);

  const projectRef = useRef<FpgaProject>(project);
  const conversationStepsRef = useRef<unknown[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const lastProjectIdRef = useRef<string>(project.id);

  useEffect(() => {
    projectRef.current = project;
    // Reset conversation history when user switches to a different project
    if (lastProjectIdRef.current !== project.id) {
      lastProjectIdRef.current = project.id;
      conversationStepsRef.current = [];
      setMessages([]);
      setLiveTraces([]);
    }
  }, [project]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveTraces, statusText, running]);

  const resources = useMemo(
    () => computeResourceSummary(project, customIpBlocks),
    [project, customIpBlocks]
  );

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleClear = () => {
    if (running) return;
    conversationStepsRef.current = [];
    setMessages([]);
    setLiveTraces([]);
    setStatusText('');
  };

  const handleSend = async (promptOverride?: string) => {
    const prompt = (promptOverride ?? inputText).trim();
    if (!prompt || running) return;
    setInputText('');

    const userMsg: AgentChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: prompt,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setLiveTraces([]);
    setRunning(true);
    setStatusText('Starting agentic loop...');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await runAgentLoop({
        userPrompt: prompt,
        priorConversationSteps: conversationStepsRef.current,
        maxSteps: 12,
        signal: controller.signal,
        ctx: {
          getProject: () => projectRef.current,
          setProject: (next) => {
            projectRef.current = next;
            onReplaceProject(next);
          },
          customIpBlocks,
          bridgeConnected: bridge.connected,
          hostToolchainAvailable: Boolean(bridge.hostToolchainAvailable),
          allowAutoFlash,
          runPipelineStage: onRunStageForAgent,
        },
        callbacks: {
          onTracesUpdate: (t) => setLiveTraces(t),
          onStatusText: (s) => setStatusText(s),
        },
      });

      conversationStepsRef.current = result.conversationSteps;

      const assistantMsg: AgentChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: result.error ? '' : result.text,
        traces: result.traces,
        error: result.error,
        requiresFlashConfirmation: result.requiresFlashConfirmation,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const aborted = (err as { name?: string })?.name === 'AbortError';
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: aborted ? 'Agent stopped by user.' : '',
          traces: liveTraces,
          error: aborted ? undefined : err instanceof Error ? err.message : 'Unexpected agent error.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      abortRef.current = null;
      setRunning(false);
      setStatusText('');
      setLiveTraces([]);
    }
  };

  const handleConfirmFlashClick = async () => {
    if (flashingNow) return;
    setFlashingNow(true);
    try {
      await onConfirmFlash();
    } finally {
      setFlashingNow(false);
    }
  };

  if (!open) return null;

  return (
    <aside
      aria-label="AI FPGA Agent Panel"
      className="w-[390px] max-w-[92vw] shrink-0 bg-white border-l border-[#DCE0E4] flex flex-col min-h-0 shadow-lg z-20"
    >
      {/* Header */}
      <div className="h-[46px] bg-[#008184] text-white px-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 shrink-0" />
          <div className="min-w-0">
            <div className="text-[12.5px] font-semibold leading-tight truncate">
              AI FPGA Agent
            </div>
            <div className="text-[10px] text-white/80 leading-tight truncate">
              Agentic loop · max 12 steps · zero-hallucination
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleClear}
            disabled={running || messages.length === 0}
            title="Clear chat history"
            className="p-1.5 rounded hover:bg-white/15 disabled:opacity-40 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close AI Agent panel"
            className="p-1.5 rounded hover:bg-white/15 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live ECP5-25F Resource Meter & Auto-Flash Toggle */}
      <div className="px-3 py-2 bg-[#F4F6F7] border-b border-[#DCE0E4] space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2 text-[10.5px]">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
            <Cpu className="w-3.5 h-3.5 text-[#008184]" />
            LFE5U-25F ({project.boardRevision})
          </span>
          <label
            className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[10.5px] text-slate-700"
            title="When disabled, the agent pauses before hardware flash and asks you to click Confirm Flash."
          >
            <input
              type="checkbox"
              checked={allowAutoFlash}
              onChange={(e) => setAllowAutoFlash(e.target.checked)}
              className="accent-[#008184] w-3.5 h-3.5"
            />
            <span>Allow Auto-Flash</span>
          </label>
        </div>
        <div className="grid grid-cols-4 gap-2">
          <ResourceBar label="LUT" used={resources.luts} max={resources.lutsMax} pct={resources.lutsPct} />
          <ResourceBar label="EBR" used={resources.ebrs} max={resources.ebrsMax} pct={resources.ebrsPct} />
          <ResourceBar label="PLL" used={resources.plls} max={resources.pllsMax} pct={resources.pllsPct} />
          <ResourceBar label="DSP" used={resources.dsps} max={resources.dspsMax} pct={resources.dspsPct} />
        </div>
      </div>

      {/* Chat Body */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 min-h-0">
        {messages.length === 0 && !running && (
          <div className="space-y-3">
            <div className="rounded-lg border border-[#008184]/25 bg-[#008184]/5 p-3 text-[12px] text-slate-700 leading-relaxed">
              <div className="font-semibold text-[#00696B] mb-1">
                Asisten FPGA Agentic (Colorlight 5A-75E)
              </div>
              <p className="text-[11.5px] text-slate-600">
                Saya bisa memilih blok asli dari katalog, menghubungkan kabel, mengatur pin
                (P6/R7/T6/HUB75 J1), memantau resource ECP5-25F, memverifikasi RTL/LPF, dan
                menjalankan synthesis → place &amp; route → bitstream → flash dalam feedback loop.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                Prompt Cepat
              </div>
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => handleSend(q.prompt)}
                  className="w-full text-left px-2.5 py-2 rounded border border-[#DCE0E4] bg-white hover:border-[#00979D] hover:bg-[#00979D]/5 transition-colors"
                >
                  <div className="text-[11.5px] font-semibold text-slate-800">{q.label}</div>
                  <div className="text-[10.5px] text-slate-500 line-clamp-2 mt-0.5">{q.prompt}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col gap-1.5 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            {msg.traces && msg.traces.length > 0 && (
              <div className="w-full space-y-1">
                <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                  <Wrench className="w-3 h-3" />
                  Tool Trace ({msg.traces.length})
                </div>
                {msg.traces.map((t) => (
                  <ToolTraceCard key={t.id} trace={t} />
                ))}
              </div>
            )}

            {msg.error && (
              <div className="w-full rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11.5px] text-rose-700 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{msg.error}</span>
              </div>
            )}

            {msg.text && (
              <div
                className={`rounded-lg px-3 py-2 text-[12px] leading-relaxed max-w-[95%] ${
                  msg.role === 'user'
                    ? 'bg-[#008184] text-white'
                    : 'bg-[#F4F6F7] text-slate-800 border border-[#DCE0E4]'
                }`}
              >
                {msg.role === 'user' ? (
                  <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                ) : (
                  <MarkdownNoteContent markdown={msg.text} />
                )}
              </div>
            )}

            {msg.requiresFlashConfirmation && (
              <div className="w-full rounded-md border border-amber-300 bg-amber-50 p-2.5 flex items-center justify-between gap-2">
                <div className="text-[11px] text-amber-900">
                  <div className="font-semibold">Konfirmasi Hardware Flash</div>
                  <div className="text-amber-800/80">
                    Siap memprogram bitstream ke Colorlight 5A-75E.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleConfirmFlashClick}
                  disabled={flashingNow || running}
                  className="inline-flex items-center gap-1 rounded bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white px-2.5 py-1.5 text-[11px] font-semibold shrink-0"
                >
                  {flashingNow ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Zap className="w-3.5 h-3.5" />
                  )}
                  Confirm Flash
                </button>
              </div>
            )}

            <span className="text-[9.5px] text-slate-400 px-1">{msg.timestamp}</span>
          </div>
        ))}

        {/* Live in-progress feedback loop trace */}
        {running && (
          <div className="space-y-1.5">
            {liveTraces.length > 0 && (
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#008184] uppercase tracking-wide">
                  <Wrench className="w-3 h-3" />
                  Live Tool Execution ({liveTraces.length})
                </div>
                {liveTraces.map((t) => (
                  <ToolTraceCard key={t.id} trace={t} />
                ))}
              </div>
            )}
            <div className="inline-flex items-center gap-2 rounded-md border border-[#00979D]/30 bg-[#00979D]/10 px-2.5 py-1.5 text-[11.5px] text-[#00696B]">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span className="truncate">{statusText || 'Thinking...'}</span>
            </div>
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="border-t border-[#DCE0E4] bg-[#F4F6F7] p-2.5 space-y-2 shrink-0"
      >
        <textarea
          rows={2}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          disabled={running}
          placeholder="Deskripsikan logika FPGA yang ingin dibuat atau diperbaiki..."
          className="w-full resize-none rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-[12px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#00979D]/30 focus:border-[#00979D] disabled:opacity-60"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-slate-500">
            Enter kirim · Shift+Enter baris baru
          </span>
          {running ? (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white px-3 py-1 text-[11.5px] font-medium"
            >
              <Square className="w-3 h-3 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputText.trim()}
              className="inline-flex items-center gap-1 rounded-md bg-[#008184] hover:bg-[#006F72] disabled:opacity-45 text-white px-3 py-1 text-[11.5px] font-medium"
            >
              <Send className="w-3.5 h-3.5" />
              Kirim
            </button>
          )}
        </div>
      </form>
    </aside>
  );
};
