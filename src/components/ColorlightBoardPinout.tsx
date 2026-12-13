import React from 'react';
import { ColorlightBoardSpec, Hub75Header } from '../data/boards';

interface ColorlightBoardPinoutProps {
  board: ColorlightBoardSpec;
  selectedPortId: string;
  selectedPinSite: string | null;
  assignedPinsSet: Set<string>;
  hub75BufferBypassed: boolean;
  onSelectPort: (portId: string) => void;
  onSelectPinSite: (pinSite: string) => void;
  onAssignHubPin: (portId: string, sigLabel: string, fpgaPin: string) => void;
}

interface PinRowSpec {
  leftLabel: string;
  leftPin: string;
  leftKind: 'rgb' | 'ctrl' | 'gnd';
  rightLabel: string;
  rightPin: string;
  rightKind: 'rgb' | 'ctrl' | 'gnd';
}

function getHubRows(hdr: Hub75Header): PinRowSpec[] {
  return [
    { leftLabel: 'R0', leftPin: hdr.pins.r0, leftKind: 'rgb', rightLabel: 'G0', rightPin: hdr.pins.g0, rightKind: 'rgb' },
    { leftLabel: 'B0', leftPin: hdr.pins.b0, leftKind: 'rgb', rightLabel: 'G', rightPin: 'GND', rightKind: 'gnd' },
    { leftLabel: 'R1', leftPin: hdr.pins.r1, leftKind: 'rgb', rightLabel: 'G1', rightPin: hdr.pins.g1, rightKind: 'rgb' },
    { leftLabel: 'B1', leftPin: hdr.pins.b1, leftKind: 'rgb', rightLabel: 'E', rightPin: hdr.pins.e, rightKind: 'ctrl' },
    { leftLabel: 'A', leftPin: hdr.pins.a, leftKind: 'ctrl', rightLabel: 'B', rightPin: hdr.pins.b, rightKind: 'ctrl' },
    { leftLabel: 'C', leftPin: hdr.pins.c, leftKind: 'ctrl', rightLabel: 'D', rightPin: hdr.pins.d, rightKind: 'ctrl' },
    { leftLabel: 'CLK', leftPin: hdr.pins.clk, leftKind: 'ctrl', rightLabel: 'STB', rightPin: hdr.pins.lat, rightKind: 'ctrl' },
    { leftLabel: 'OE', leftPin: hdr.pins.oe, leftKind: 'ctrl', rightLabel: 'G', rightPin: 'GND', rightKind: 'gnd' },
  ];
}

export const ColorlightBoardPinout: React.FC<ColorlightBoardPinoutProps> = ({
  board,
  selectedPortId,
  selectedPinSite,
  assignedPinsSet,
  hub75BufferBypassed,
  onSelectPort,
  onSelectPinSite,
  onAssignHubPin,
}) => {
  const topHeaders = ['J8', 'J7', 'J6', 'J5', 'J4', 'J3', 'J2', 'J1']
    .map((id) => board.hub75Headers.find((h) => h.id === id))
    .filter((h): h is Hub75Header => Boolean(h));

  const bottomHeaders = ['J9', 'J10', 'J11', 'J12', 'J13', 'J14', 'J15', 'J16']
    .map((id) => board.hub75Headers.find((h) => h.id === id))
    .filter((h): h is Hub75Header => Boolean(h));

  // Compact SVG layout geometry (real Colorlight 5A-75E ~2:1 PCB centered inside 1200x636 canvas)
  const colStartX = 16;
  const colStep = 148;
  const colW = 132;
  const pcbX = 300;
  const pcbY = 176;
  const pcbW = 600;
  const pcbH = 284;
  const headerXs = (i: number) => 448 + i * 56;

  const renderCalloutTable = (hdr: Hub75Header, colIdx: number, edge: 'top' | 'bottom') => {
    const x0 = colStartX + colIdx * colStep;
    const cx = x0 + colW / 2;
    const isPortSel = selectedPortId === hdr.id;
    const rows = getHubRows(hdr);

    const titleY = edge === 'top' ? 14 : 629;
    const rowsTopY = edge === 'top' ? 21 : 501;
    const tableEdgeY = edge === 'top' ? 137 : 499;
    const hdrX = headerXs(colIdx);
    const hdrPinEdgeY = edge === 'top' ? 196 : 440;
    const elbowY = edge === 'top' ? 153 : 483;

    const leaderColor = isPortSel ? '#E47128' : '#00979D';

    return (
      <g key={`${edge}-${hdr.id}`}>
        {/* Callout Leader Line connecting Pin Table <-> Physical Tilted Connector */}
        <polyline
          points={`${cx},${tableEdgeY} ${cx},${elbowY} ${hdrX},${hdrPinEdgeY}`}
          fill="none"
          stroke={leaderColor}
          strokeWidth={isPortSel ? 2.2 : 1.3}
          strokeLinejoin="round"
        />
        <circle cx={hdrX} cy={hdrPinEdgeY} r={2.6} fill={leaderColor} />

        {/* Header Title Button (J8..J1 / J9..J16) */}
        <g
          role="button"
          aria-label={`Select header ${hdr.id}`}
          onClick={() => onSelectPort(hdr.id)}
          className="cursor-pointer"
        >
          <rect
            x={cx - 19}
            y={titleY - 10.5}
            width={38}
            height={14}
            rx={2.5}
            fill={isPortSel ? '#00979D' : '#F1F5F9'}
            stroke={isPortSel ? '#007B80' : '#CBD5E1'}
            strokeWidth={1}
          />
          <text
            x={cx}
            y={titleY}
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
            fill={isPortSel ? '#FFFFFF' : '#0F172A'}
          >
            {hdr.id}
          </text>
        </g>

        {/* 8 Rows x 2 Pin Cells + Left/Right Ball Labels */}
        {rows.map((row, rIdx) => {
          const ry = rowsTopY + rIdx * 14.5;

          const renderCell = (
            side: 'left' | 'right',
            label: string,
            pin: string,
            kind: 'rgb' | 'ctrl' | 'gnd'
          ) => {
            const isGnd = kind === 'gnd' || pin === 'GND';
            const isAssigned = !isGnd && assignedPinsSet.has(pin.toUpperCase());
            const isPinSel = !isGnd && selectedPinSite?.toUpperCase() === pin.toUpperCase();

            const cellX = side === 'left' ? x0 + 25 : x0 + 67;
            const cellW = 40;
            const fill = isGnd
              ? '#64748B'
              : isAssigned
              ? '#E47128'
              : kind === 'rgb'
              ? '#00979D'
              : '#3b5998';
            const stroke = isPinSel ? '#F3C65F' : isPortSel ? '#0F172A' : 'rgba(15,23,42,0.18)';

            return (
              <g
                key={`${side}-${rIdx}`}
                role={isGnd ? undefined : 'button'}
                aria-label={isGnd ? undefined : `${hdr.id} ${label} FPGA pin ${pin}`}
                onClick={() => {
                  onSelectPort(hdr.id);
                  if (!isGnd) onAssignHubPin(hdr.id, label, pin);
                }}
                className={isGnd ? 'cursor-default' : 'cursor-pointer'}
              >
                <rect
                  x={cellX}
                  y={ry}
                  width={cellW}
                  height={13}
                  rx={1.8}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isPinSel ? 1.8 : 0.8}
                />
                <text
                  x={cellX + cellW / 2}
                  y={ry + 9.4}
                  textAnchor="middle"
                  fontSize="8.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill="#FFFFFF"
                >
                  {label}
                </text>
                {!isGnd && (
                  <text
                    x={side === 'left' ? x0 + 22 : x0 + 110}
                    y={ry + 9.4}
                    textAnchor={side === 'left' ? 'end' : 'start'}
                    fontSize="8.5"
                    fontWeight={isAssigned || isPinSel ? '700' : '600'}
                    fontFamily="JetBrains Mono, monospace"
                    fill={isAssigned ? '#C65D1B' : isPinSel ? '#007B80' : '#334155'}
                  >
                    {pin}
                  </text>
                )}
              </g>
            );
          };

          return (
            <g key={rIdx}>
              {renderCell('left', row.leftLabel, row.leftPin, row.leftKind)}
              {renderCell('right', row.rightLabel, row.rightPin, row.rightKind)}
            </g>
          );
        })}
      </g>
    );
  };

  const renderTiltedHubConnector = (hdr: Hub75Header, colIdx: number, edge: 'top' | 'bottom') => {
    const cx = headerXs(colIdx);
    const cy = edge === 'top' ? pcbY + 34 : pcbY + pcbH - 34;
    const angle = edge === 'top' ? -42 : 42;
    const isSel = selectedPortId === hdr.id;
    const hasAssigned = Object.values(hdr.pins).some((p) => assignedPinsSet.has(p.toUpperCase()));

    return (
      <g
        key={`conn-${hdr.id}`}
        role="button"
        aria-label={`Physical HUB75 connector ${hdr.id}`}
        onClick={() => onSelectPort(hdr.id)}
        className="cursor-pointer"
      >
        <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
          {/* Shrouded 2x8 HUB75 Box Header */}
          <rect
            x={-24}
            y={-10}
            width={48}
            height={20}
            rx={2.5}
            fill={isSel ? '#E47128' : '#0F172A'}
            stroke={isSel ? '#F3C65F' : '#1E293B'}
            strokeWidth={isSel ? 2 : 1.2}
          />
          <rect x={-20} y={-7} width={40} height={14} rx={1.2} fill="#1E293B" />
          {/* Alignment Key Notch */}
          <rect x={-3.5} y={-10} width={7} height={3} fill="#0F172A" />
          {/* 8x2 Gold Header Pins */}
          {Array.from({ length: 8 }).map((_, px) => (
            <g key={px}>
              <rect x={-17.5 + px * 4.6} y={-4.5} width={2.3} height={2.3} rx={0.4} fill="#F3C65F" />
              <rect x={-17.5 + px * 4.6} y={1.8} width={2.3} height={2.3} rx={0.4} fill="#F3C65F" />
            </g>
          ))}
        </g>

        {/* Crisp White PCB Silkscreen Label */}
        <text
          x={cx + (edge === 'top' ? -20 : -20)}
          y={edge === 'top' ? pcbY + 13 : pcbY + pcbH - 7}
          textAnchor="middle"
          fontSize="8.5"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
          fill={isSel ? '#F3C65F' : '#FFFFFF'}
        >
          {hdr.id}
        </text>
        {hasAssigned && (
          <circle
            cx={cx - 8}
            cy={edge === 'top' ? pcbY + 10 : pcbY + pcbH - 10}
            r={2.5}
            fill="#F3C65F"
          />
        )}
      </g>
    );
  };

  return (
    <div className="w-full rounded-lg border border-[#DCE0E4] bg-white p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 px-1">
        <div className="flex items-center gap-2">
          <h3 className="text-[14px] font-semibold text-slate-900">
            {board.label} — 16-Port Physical Board Pinout
          </h3>
          <span className="rounded bg-[#00979D]/10 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#007B80]">
            {board.fpgaPart} ({board.package})
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10.5px] font-mono text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#00979D]" /> RGB Data
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#3b5998]" /> Shared Scan / Ctrl
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#E47128]" /> Assigned in LPF
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#F3C65F]" /> JTAG / OSC
          </span>
          <span className="text-slate-400">
            ({hub75BufferBypassed ? '74HC245 Bypassed' : '74HC245 Buffered Output-Only'})
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 1200 636"
          className="w-full max-w-[1040px] min-w-[820px] mx-auto h-auto select-none block"
          role="img"
          aria-label={`${board.label} interactive physical board pinout`}
        >
          {/* Top Edge Callout Tables: J8 -> J1 */}
          {topHeaders.map((hdr, idx) => renderCalloutTable(hdr, idx, 'top'))}

          {/* ================================================================ */}
          {/* CENTER PCB SUBSTRATE (#00979D Proportional Colorlight 5A-75E)    */}
          {/* ================================================================ */}
          <g>
            {/* Outer Board Soldermask (#00979D) */}
            <rect
              x={pcbX}
              y={pcbY}
              width={pcbW}
              height={pcbH}
              rx={10}
              fill="#00979D"
              stroke="#006D72"
              strokeWidth={2}
            />
            {/* Inner Silkscreen Perimeter Outline */}
            <rect
              x={pcbX + 6}
              y={pcbY + 6}
              width={pcbW - 12}
              height={pcbH - 12}
              rx={7}
              fill="none"
              stroke="#FFFFFF"
              strokeOpacity={0.28}
              strokeWidth={1}
            />

            {/* Subtle Copper Trace Bus Motifs */}
            <g stroke="#006D72" strokeOpacity={0.38} strokeWidth={1.1} fill="none">
              {topHeaders.map((_, i) => (
                <path
                  key={`tt-${i}`}
                  d={`M ${headerXs(i)} ${pcbY + 54} L ${596 + (i - 3.5) * 7} ${pcbY + 106}`}
                />
              ))}
              {bottomHeaders.map((_, i) => (
                <path
                  key={`bt-${i}`}
                  d={`M ${headerXs(i)} ${pcbY + pcbH - 54} L ${596 + (i - 3.5) * 7} ${pcbY + pcbH - 106}`}
                />
              ))}
            </g>

            {/* 4 Corner Plated Mounting Holes */}
            {[
              [pcbX + 14, pcbY + 14],
              [pcbX + 14, pcbY + pcbH - 14],
              [pcbX + pcbW - 14, pcbY + 14],
              [pcbX + pcbW - 14, pcbY + pcbH - 14],
            ].map(([mx, my], idx) => (
              <g key={idx}>
                <circle cx={mx} cy={my} r={6.5} fill="#E2E8F0" stroke="#0F172A" strokeWidth={1.2} />
                <circle cx={mx} cy={my} r={3.5} fill="#FFFFFF" />
              </g>
            ))}

            {/* 74HC245 Level-Shifter IC Rows (top & bottom rows between connectors & FPGA) */}
            {Array.from({ length: 8 }).map((_, i) => (
              <g key={`buf-${i}`}>
                <rect
                  x={452 + i * 50}
                  y={pcbY + 68}
                  width={24}
                  height={9}
                  rx={1.2}
                  fill="#0F172A"
                  stroke="#334155"
                  strokeWidth={0.7}
                />
                <rect
                  x={452 + i * 50}
                  y={pcbY + pcbH - 77}
                  width={24}
                  height={9}
                  rx={1.2}
                  fill="#0F172A"
                  stroke="#334155"
                  strokeWidth={0.7}
                />
              </g>
            ))}

            {/* Top-Left: +5V Power Screw Terminal & Electrolytic Capacitor */}
            <g>
              <rect
                x={pcbX + 28}
                y={pcbY + 12}
                width={38}
                height={52}
                rx={3}
                fill="#1E293B"
                stroke="#0F172A"
                strokeWidth={1.2}
              />
              <rect x={pcbX + 33} y={pcbY + 16} width={28} height={20} rx={1.5} fill="#334155" />
              <rect x={pcbX + 33} y={pcbY + 40} width={28} height={20} rx={1.5} fill="#334155" />
              {[pcbY + 26, pcbY + 50].map((sy, i) => (
                <g key={i}>
                  <circle cx={pcbX + 47} cy={sy} r={6} fill="#E2E8F0" stroke="#475569" strokeWidth={1} />
                  <line x1={pcbX + 43} y1={sy - 2} x2={pcbX + 51} y2={sy + 2} stroke="#475569" strokeWidth={1.5} />
                </g>
              ))}
              <text x={pcbX + 25} y={pcbY + 31} textAnchor="end" fontSize="6.5" fontFamily="JetBrains Mono, monospace" fill="#F3C65F" fontWeight="700">+5V</text>
              <text x={pcbX + 25} y={pcbY + 53} textAnchor="end" fontSize="6.5" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF" fontWeight="700">GND</text>
              {/* Electrolytic Decoupling Cap */}
              <circle cx={pcbX + 86} cy={pcbY + 34} r={14} fill="#E2E8F0" stroke="#334155" strokeWidth={1.2} />
              <path d={`M ${pcbX + 75} ${pcbY + 25} A 14 14 0 0 1 ${pcbX + 97} ${pcbY + 25} L ${pcbX + 75} ${pcbY + 25} Z`} fill="#0F172A" />
              <text x={pcbX + 86} y={pcbY + 39} textAnchor="middle" fontSize="6.5" fontFamily="JetBrains Mono, monospace" fill="#0F172A" fontWeight="700">470uF</text>
            </g>

            {/* Mid-Left: Dual RJ45 Gigabit Ethernet Jacks (flush/overhanging left edge) */}
            {[pcbY + 78, pcbY + 144].map((ry, idx) => (
              <g key={`rj45-${idx}`}>
                <rect x={pcbX - 4} y={ry} width={74} height={56} rx={2.5} fill="#475569" stroke="#1E293B" strokeWidth={1.4} />
                <rect x={pcbX} y={ry + 5} width={60} height={46} rx={1.5} fill="#1E293B" stroke="#64748B" />
                <rect x={pcbX + 3} y={ry + 12} width={32} height={32} rx={1} fill="#0F172A" />
                {/* Link/Act LEDs */}
                <rect x={pcbX + 61} y={ry + 8} width={6} height={6} rx={1} fill="#F3C65F" />
                <rect x={pcbX + 61} y={ry + 42} width={6} height={6} rx={1} fill="#10B981" />
                <text
                  x={pcbX + 36}
                  y={ry + 31}
                  textAnchor="middle"
                  fontSize="8"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill="#E2E8F0"
                >
                  GbE{idx + 1}
                </text>
              </g>
            ))}

            {/* Bottom-Left: Tactile KEY1 Pushbutton & J24 4-pin Header */}
            <g onClick={() => onSelectPinSite(board.key1Pin)} className="cursor-pointer">
              <rect
                x={pcbX + 18}
                y={pcbY + 216}
                width={30}
                height={28}
                rx={3}
                fill="#F8FAFC"
                stroke={selectedPinSite === board.key1Pin ? '#E47128' : '#334155'}
                strokeWidth={selectedPinSite === board.key1Pin ? 2 : 1.1}
              />
              <circle cx={pcbX + 33} cy={pcbY + 230} r={7} fill="#0F172A" stroke="#334155" strokeWidth={1.2} />
              <text x={pcbX + 33} y={pcbY + 256} textAnchor="middle" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                KEY1 [{board.key1Pin}]
              </text>
              {/* J24 4-pin UART/Aux Header */}
              <rect x={pcbX + 58} y={pcbY + 236} width={38} height={13} rx={1.8} fill="#F8FAFC" stroke="#334155" strokeWidth={0.9} />
              {[0, 1, 2, 3].map((p) => (
                <circle key={p} cx={pcbX + 65 + p * 8} cy={pcbY + 242.5} r={1.8} fill="#334155" />
              ))}
              <text x={pcbX + 77} y={pcbY + 232} textAnchor="middle" fontSize="7" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                J24
              </text>
            </g>

            {/* Center-Left: J19/J20 GPIO 2x8 Header & GND/3.3V Callouts */}
            <g>
              <rect x={pcbX + 92} y={pcbY + 86} width={30} height={106} rx={2.5} fill="#0F172A" stroke="#FFFFFF" strokeOpacity={0.7} strokeWidth={1.1} />
              <text x={pcbX + 107} y={pcbY + 80} textAnchor="middle" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                J19/J20
              </text>
              {Array.from({ length: 8 }).map((_, r) => {
                const leftPin = board.j19Pins[r % board.j19Pins.length];
                const rightPin = board.j20Pins[r % board.j20Pins.length];
                return (
                  <g key={`gpio-${r}`}>
                    <circle
                      cx={pcbX + 101}
                      cy={pcbY + 97 + r * 12}
                      r={2.9}
                      fill={leftPin.role === 'gnd' ? '#64748B' : selectedPinSite === leftPin.pin ? '#E47128' : '#F3C65F'}
                      className="cursor-pointer"
                      onClick={() => leftPin.role === 'io' && onSelectPinSite(leftPin.pin)}
                    >
                      <title>{`${leftPin.label}: ${leftPin.note || ''}`}</title>
                    </circle>
                    <circle
                      cx={pcbX + 113}
                      cy={pcbY + 97 + r * 12}
                      r={2.9}
                      fill={rightPin.role === 'vcc' ? '#38BDF8' : selectedPinSite === rightPin.pin ? '#E47128' : '#F3C65F'}
                      className="cursor-pointer"
                      onClick={() => rightPin.role === 'io' && onSelectPinSite(rightPin.pin)}
                    >
                      <title>{`${rightPin.label}: ${rightPin.note || ''}`}</title>
                    </circle>
                  </g>
                );
              })}

              {/* GND & 3.3V Power Callout Boxes */}
              <rect x={pcbX + 136} y={pcbY + 174} width={36} height={18} rx={2.5} fill="#F3C65F" stroke="#0F172A" strokeWidth={1} />
              <text x={pcbX + 154} y={pcbY + 186.5} textAnchor="middle" fontSize="8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#0F172A">GND</text>
              <rect x={pcbX + 176} y={pcbY + 174} width={38} height={18} rx={2.5} fill="#F3C65F" stroke="#0F172A" strokeWidth={1} />
              <text x={pcbX + 195} y={pcbY + 186.5} textAnchor="middle" fontSize="8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#0F172A">3.3V</text>
            </g>

            {/* JTAG 6-Pin Callout Box */}
            <g>
              <rect
                x={pcbX + 134}
                y={pcbY + 98}
                width={84}
                height={62}
                rx={4}
                fill="#0F172A"
                fillOpacity={0.78}
                stroke="#F3C65F"
                strokeWidth={1.5}
              />
              {/* 2x3 Shrouded Pin Array */}
              <rect x={pcbX + 163} y={pcbY + 115} width={26} height={28} rx={2} fill="#1E293B" stroke="#F3C65F" strokeWidth={1} />
              {[0, 1, 2].map((col) => (
                <g key={col}>
                  <rect x={pcbX + 167 + col * 7.5} y={pcbY + 120} width={3.5} height={3.5} fill="#F3C65F" />
                  <rect x={pcbX + 167 + col * 7.5} y={pcbY + 133} width={3.5} height={3.5} fill="#F3C65F" />
                </g>
              ))}
              <text x={pcbX + 148} y={pcbY + 113} textAnchor="middle" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TDO</text>
              <text x={pcbX + 203} y={pcbY + 113} textAnchor="middle" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TCK</text>
              <text x={pcbX + 148} y={pcbY + 151} textAnchor="middle" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TDI</text>
              <text x={pcbX + 203} y={pcbY + 151} textAnchor="middle" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TMS</text>
              <text x={pcbX + 176} y={pcbY + 109} textAnchor="middle" fontSize="7" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">JTAG</text>
            </g>

            {/* Onboard 25 MHz Crystal Oscillator [P6] & LED1 [T6] */}
            <g onClick={() => onSelectPinSite(board.oscPin)} className="cursor-pointer">
              <rect
                x={pcbX + 225}
                y={pcbY + 98}
                width={26}
                height={18}
                rx={2}
                fill="#E2E8F0"
                stroke={selectedPinSite === board.oscPin ? '#E47128' : '#0F172A'}
                strokeWidth={selectedPinSite === board.oscPin ? 1.8 : 1}
              />
              <text x={pcbX + 238} y={pcbY + 109.5} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#0F172A">25M</text>
              <text x={pcbX + 238} y={pcbY + 126} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                OSC [{board.oscPin}]
              </text>
            </g>
            <g onClick={() => onSelectPinSite(board.led1Pin)} className="cursor-pointer">
              <rect
                x={pcbX + 225}
                y={pcbY + 146}
                width={26}
                height={15}
                rx={2}
                fill="#0F172A"
                stroke="#FFFFFF"
                strokeWidth={0.9}
              />
              <circle cx={pcbX + 231} cy={pcbY + 153.5} r={2.8} fill="#E47128" />
              <text x={pcbX + 242} y={pcbY + 156} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                {board.led1Pin}
              </text>
              <text x={pcbX + 238} y={pcbY + 170} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                LED1
              </text>
            </g>

            {/* Center Main FPGA Package: LATTICE ECP5-25F (CABGA256) */}
            <g>
              <rect x={pcbX + 258} y={pcbY + 96} width={86} height={86} rx={4} fill="#0F172A" stroke="#1E293B" strokeWidth={1.6} />
              <rect x={pcbX + 263} y={pcbY + 101} width={76} height={76} rx={2.5} fill="#1E293B" stroke="#00979D" strokeOpacity={0.65} strokeWidth={1} />
              <circle cx={pcbX + 270} cy={pcbY + 108} r={2.4} fill="#94A3B8" />
              <text x={pcbX + 301} y={pcbY + 131} textAnchor="middle" fontSize="9.5" fontWeight="800" fontFamily="Inter, sans-serif" fill="#FFFFFF">
                LATTICE
              </text>
              <text x={pcbX + 301} y={pcbY + 145} textAnchor="middle" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#38BDF8">
                ECP5-25F
              </text>
              <text x={pcbX + 301} y={pcbY + 158} textAnchor="middle" fontSize="7.5" fontFamily="JetBrains Mono, monospace" fill="#CBD5E1">
                CABGA256
              </text>
              <text x={pcbX + 301} y={pcbY + 170} textAnchor="middle" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">
                {board.revision.toUpperCase()}
              </text>
            </g>

            {/* ESMT SDRAM IC Package (right of FPGA) */}
            <g>
              {Array.from({ length: 12 }).map((_, p) => (
                <g key={`sdram-p-${p}`}>
                  <rect x={pcbX + 364 + p * 7.8} y={pcbY + 109} width={3.2} height={5} fill="#E2E8F0" />
                  <rect x={pcbX + 364 + p * 7.8} y={pcbY + 165} width={3.2} height={5} fill="#E2E8F0" />
                </g>
              ))}
              <rect x={pcbX + 358} y={pcbY + 114} width={104} height={51} rx={2.5} fill="#0F172A" stroke="#334155" strokeWidth={1.4} />
              <text x={pcbX + 410} y={pcbY + 137} textAnchor="middle" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#E2E8F0">
                ESMT SDRAM
              </text>
              <text x={pcbX + 410} y={pcbY + 151} textAnchor="middle" fontSize="7.2" fontFamily="JetBrains Mono, monospace" fill="#94A3B8">
                M12L16161A · 16Mb
              </text>
            </g>

            {/* Far-Right Dual Buck DC-DC Power Inductors (2R2) & Regulators */}
            <g>
              {[pcbY + 104, pcbY + 144].map((iy, idx) => (
                <g key={`ind-${idx}`}>
                  <rect x={pcbX + 482} y={iy} width={34} height={26} rx={3} fill="#334155" stroke="#0F172A" strokeWidth={1.2} />
                  <rect x={pcbX + 486} y={iy + 3} width={26} height={20} rx={1.5} fill="#1E293B" />
                  <text x={pcbX + 499} y={iy + 16} textAnchor="middle" fontSize="8.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#E2E8F0">
                    2R2
                  </text>
                </g>
              ))}
              <rect x={pcbX + 526} y={pcbY + 109} width={26} height={16} rx={2} fill="#0F172A" stroke="#334155" />
              <rect x={pcbX + 526} y={pcbY + 149} width={26} height={16} rx={2} fill="#0F172A" stroke="#334155" />
              <text x={pcbX + 539} y={pcbY + 119.5} textAnchor="middle" fontSize="6.8" fontFamily="JetBrains Mono, monospace" fill="#E2E8F0">3.3V</text>
              <text x={pcbX + 539} y={pcbY + 159.5} textAnchor="middle" fontSize="6.8" fontFamily="JetBrains Mono, monospace" fill="#E2E8F0">1.1V</text>
            </g>

            {/* 16 Angled Shrouded HUB75 Headers Along Top (J8..J1) & Bottom (J9..J16) Edges */}
            {topHeaders.map((hdr, idx) => renderTiltedHubConnector(hdr, idx, 'top'))}
            {bottomHeaders.map((hdr, idx) => renderTiltedHubConnector(hdr, idx, 'bottom'))}
          </g>

          {/* Bottom Edge Callout Tables: J9 -> J16 */}
          {bottomHeaders.map((hdr, idx) => renderCalloutTable(hdr, idx, 'bottom'))}
        </svg>
      </div>
    </div>
  );
};
