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

  const colStartX = 18;
  const colStep = 156;
  const colW = 148;
  const headerXs = (i: number) => 314 + i * 119;

  const renderCalloutTable = (hdr: Hub75Header, colIdx: number, edge: 'top' | 'bottom') => {
    const x0 = colStartX + colIdx * colStep;
    const cx = x0 + colW / 2;
    const isPortSel = selectedPortId === hdr.id;
    const rows = getHubRows(hdr);

    const titleY = edge === 'top' ? 16 : 774;
    const rowsTopY = edge === 'top' ? 24 : 596;
    const tableEdgeY = edge === 'top' ? 186 : 592;
    const hdrX = headerXs(colIdx);
    const hdrPinEdgeY = edge === 'top' ? 248 : 532;
    const elbowY = edge === 'top' ? 204 : 574;

    const leaderColor = isPortSel ? '#E47128' : '#00979D';

    return (
      <g key={`${edge}-${hdr.id}`}>
        {/* Callout Leader Line connecting Pin Table <-> Physical Tilted Connector */}
        <polyline
          points={`${cx},${tableEdgeY} ${cx},${elbowY} ${hdrX},${hdrPinEdgeY}`}
          fill="none"
          stroke={leaderColor}
          strokeWidth={isPortSel ? 2.4 : 1.5}
          strokeLinejoin="round"
        />
        <circle cx={hdrX} cy={hdrPinEdgeY} r={3} fill={leaderColor} />

        {/* Header Title Button (J8..J1 / J9..J16) */}
        <g
          role="button"
          aria-label={`Select header ${hdr.id}`}
          onClick={() => onSelectPort(hdr.id)}
          className="cursor-pointer"
        >
          <rect
            x={cx - 20}
            y={titleY - 12}
            width={40}
            height={16}
            rx={3}
            fill={isPortSel ? '#00979D' : '#F1F5F9'}
            stroke={isPortSel ? '#007B80' : '#CBD5E1'}
            strokeWidth={1}
          />
          <text
            x={cx}
            y={titleY}
            textAnchor="middle"
            fontSize="11"
            fontWeight="700"
            fontFamily="JetBrains Mono, monospace"
            fill={isPortSel ? '#FFFFFF' : '#0F172A'}
          >
            {hdr.id}
          </text>
        </g>

        {/* 8 Rows x 2 Pin Cells + Left/Right Ball Labels */}
        {rows.map((row, rIdx) => {
          const ry = rowsTopY + rIdx * 20;

          const renderCell = (
            side: 'left' | 'right',
            label: string,
            pin: string,
            kind: 'rgb' | 'ctrl' | 'gnd'
          ) => {
            const isGnd = kind === 'gnd' || pin === 'GND';
            const isAssigned = !isGnd && assignedPinsSet.has(pin.toUpperCase());
            const isPinSel = !isGnd && selectedPinSite?.toUpperCase() === pin.toUpperCase();

            const cellX = side === 'left' ? x0 + 30 : x0 + 75;
            const cellW = 43;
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
                  height={18}
                  rx={2}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isPinSel ? 2 : 0.9}
                />
                <text
                  x={cellX + cellW / 2}
                  y={ry + 12.5}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill="#FFFFFF"
                >
                  {label}
                </text>
                {!isGnd && (
                  <text
                    x={side === 'left' ? x0 + 26 : x0 + 122}
                    y={ry + 12.5}
                    textAnchor={side === 'left' ? 'end' : 'start'}
                    fontSize="9.5"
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
    const cy = edge === 'top' ? 276 : 504;
    const angle = edge === 'top' ? -40 : 40;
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
            x={-34}
            y={-14}
            width={68}
            height={28}
            rx={3}
            fill={isSel ? '#E47128' : '#3b5998'}
            stroke={isSel ? '#F3C65F' : '#1E293B'}
            strokeWidth={isSel ? 2.2 : 1.4}
          />
          <rect x={-29} y={-10} width={58} height={20} rx={1.5} fill="#0F172A" />
          {/* Alignment Key Notch */}
          <rect x={-5} y={-14} width={10} height={4} fill="#0F172A" />
          {/* 8x2 Gold Header Pins */}
          {Array.from({ length: 8 }).map((_, px) => (
            <g key={px}>
              <rect x={-24 + px * 6.5} y={-6} width={3} height={3} rx={0.5} fill="#F3C65F" />
              <rect x={-24 + px * 6.5} y={2} width={3} height={3} rx={0.5} fill="#F3C65F" />
            </g>
          ))}
        </g>

        {/* PCB Silkscreen Label */}
        <text
          x={cx + (edge === 'top' ? 28 : -30)}
          y={edge === 'top' ? 255 : 529}
          textAnchor="middle"
          fontSize="10.5"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
          fill={isSel ? '#F3C65F' : '#CBD5E1'}
        >
          {hdr.id}
        </text>
        {hasAssigned && (
          <circle
            cx={cx + (edge === 'top' ? 42 : -16)}
            cy={edge === 'top' ? 251 : 525}
            r={3.2}
            fill="#E47128"
          />
        )}
      </g>
    );
  };

  return (
    <div className="w-full rounded-lg border border-[#DCE0E4] bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
        <div className="flex items-center gap-2">
          <h3 className="text-[14.5px] font-semibold text-slate-900">
            {board.label} — 16-Port Physical Board Pinout
          </h3>
          <span className="rounded bg-[#00979D]/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#007B80]">
            {board.fpgaPart} ({board.package})
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-600">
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
          viewBox="0 0 1280 786"
          className="w-full min-w-[920px] h-auto select-none"
          role="img"
          aria-label={`${board.label} interactive physical board pinout`}
        >
          {/* Top Edge Callout Tables: J8 -> J1 */}
          {topHeaders.map((hdr, idx) => renderCalloutTable(hdr, idx, 'top'))}

          {/* ================================================================ */}
          {/* CENTER PCB SUBSTRATE (Accurate Colorlight 5A-75E Vector Layout)  */}
          {/* ================================================================ */}
          <g>
            {/* Outer Board Silhouette */}
            <rect
              x={84}
              y={236}
              width={1158}
              height={308}
              rx={14}
              fill="#0F172A"
              stroke="#334155"
              strokeWidth={2.5}
            />
            {/* Inner Ground Plane Trace Ring */}
            <rect
              x={92}
              y={244}
              width={1142}
              height={292}
              rx={10}
              fill="#1E293B"
              stroke="#00979D"
              strokeOpacity={0.32}
              strokeWidth={1}
            />

            {/* Subtle Copper Trace Bus Motifs */}
            <g stroke="#00979D" strokeOpacity={0.14} strokeWidth={1.2} fill="none">
              <path d="M 314 298 L 620 358 M 433 298 L 625 358 M 552 298 L 635 358 M 671 298 L 664 358 M 790 298 L 680 358 M 909 298 L 690 358 M 1028 298 L 700 358 M 1147 298 L 705 358" />
              <path d="M 314 482 L 620 424 M 433 482 L 625 424 M 552 482 L 635 424 M 671 482 L 664 424 M 790 482 L 680 424 M 909 482 L 690 424 M 1028 482 L 700 424 M 1147 482 L 705 424" />
            </g>

            {/* 4 Corner Plated Mounting Holes */}
            {[
              [100, 252],
              [100, 528],
              [1224, 252],
              [1224, 528],
            ].map(([mx, my], idx) => (
              <g key={idx}>
                <circle cx={mx} cy={my} r={8.5} fill="#94A3B8" stroke="#475569" strokeWidth={1.5} />
                <circle cx={mx} cy={my} r={4.5} fill="#FFFFFF" />
              </g>
            ))}

            {/* 74HC245 Level-Shifter IC Rows (top & bottom rows between connectors & FPGA) */}
            {Array.from({ length: 8 }).map((_, i) => (
              <g key={`buf-${i}`}>
                <rect
                  x={320 + i * 96}
                  y={316}
                  width={34}
                  height={11}
                  rx={1.5}
                  fill="#0F172A"
                  stroke="#475569"
                  strokeWidth={0.8}
                />
                <rect
                  x={320 + i * 96}
                  y={453}
                  width={34}
                  height={11}
                  rx={1.5}
                  fill="#0F172A"
                  stroke="#475569"
                  strokeWidth={0.8}
                />
              </g>
            ))}

            {/* Top-Left: +5V Power Screw Terminal & Electrolytic Capacitor */}
            <g>
              <rect x={114} y={248} width={64} height={74} rx={4} fill="#334155" stroke="#64748B" strokeWidth={1.5} />
              <rect x={122} y={254} width={48} height={28} rx={2} fill="#1E293B" stroke="#475569" />
              <rect x={122} y={288} width={48} height={28} rx={2} fill="#1E293B" stroke="#475569" />
              {[268, 302].map((sy, i) => (
                <g key={i}>
                  <circle cx={146} cy={sy} r={9.5} fill="#CBD5E1" stroke="#64748B" strokeWidth={1.2} />
                  <line x1={139} y1={sy - 3} x2={153} y2={sy + 3} stroke="#475569" strokeWidth={2} />
                </g>
              ))}
              <text x={118} y={272} fontSize="8" fontFamily="JetBrains Mono, monospace" fill="#F3C65F" fontWeight="700">+5V</text>
              <text x={118} y={306} fontSize="8" fontFamily="JetBrains Mono, monospace" fill="#94A3B8" fontWeight="700">GND</text>
              {/* Electrolytic Decoupling Cap D5 */}
              <circle cx={206} cy={274} r={18} fill="#CBD5E1" stroke="#64748B" strokeWidth={1.5} />
              <path d="M 192 263 A 18 18 0 0 1 220 263 L 192 263 Z" fill="#1E293B" />
              <text x={206} y={281} textAnchor="middle" fontSize="8" fontFamily="JetBrains Mono, monospace" fill="#0F172A" fontWeight="700">470uF</text>
            </g>

            {/* Mid-Left: Dual RJ45 Gigabit Ethernet Jacks */}
            {[328, 398].map((ry, idx) => (
              <g key={`rj45-${idx}`}>
                <rect x={98} y={ry} width={96} height={62} rx={3} fill="#475569" stroke="#94A3B8" strokeWidth={1.5} />
                <rect x={103} y={ry + 6} width={78} height={50} rx={2} fill="#1E293B" stroke="#64748B" />
                <rect x={106} y={ry + 14} width={44} height={34} rx={1.5} fill="#0F172A" />
                {/* Link/Act LEDs */}
                <rect x={182} y={ry + 10} width={7} height={7} rx={1} fill="#F3C65F" />
                <rect x={182} y={ry + 45} width={7} height={7} rx={1} fill="#00979D" />
                <text
                  x={152}
                  y={ry + 34}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill="#CBD5E1"
                >
                  GbE {idx + 1}
                </text>
              </g>
            ))}

            {/* Bottom-Left: Tactile KEY1 Pushbutton & J24 4-pin Header */}
            <g onClick={() => onSelectPinSite(board.key1Pin)} className="cursor-pointer">
              <rect
                x={116}
                y={474}
                width={38}
                height={34}
                rx={4}
                fill="#E2E8F0"
                stroke={selectedPinSite === board.key1Pin ? '#E47128' : '#64748B'}
                strokeWidth={selectedPinSite === board.key1Pin ? 2.2 : 1.2}
              />
              <circle cx={135} cy={491} r={9} fill="#0F172A" stroke="#334155" strokeWidth={1.5} />
              <text x={135} y={520} textAnchor="middle" fontSize="8.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#00979D">
                KEY1 [{board.key1Pin}]
              </text>
              {/* J24 4-pin UART/Aux Header */}
              <rect x={164} y={506} width={48} height={16} rx={2} fill="#E2E8F0" stroke="#94A3B8" strokeWidth={1} />
              {[0, 1, 2, 3].map((p) => (
                <circle key={p} cx={173 + p * 10} cy={514} r={2.2} fill="#475569" />
              ))}
              <text x={188} y={502} textAnchor="middle" fontSize="8" fontFamily="JetBrains Mono, monospace" fill="#94A3B8">J24</text>
            </g>

            {/* Center-Left: J19/J20 GPIO 2x8 Header & GND/3.3V Callouts */}
            <g>
              <rect x={224} y={350} width={38} height={116} rx={3} fill="#0F172A" stroke="#00979D" strokeWidth={1.4} />
              <text x={243} y={343} textAnchor="middle" fontSize="9" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#00979D">
                J19 / J20
              </text>
              {Array.from({ length: 8 }).map((_, r) => {
                const leftPin = board.j19Pins[r % board.j19Pins.length];
                const rightPin = board.j20Pins[r % board.j20Pins.length];
                return (
                  <g key={`gpio-${r}`}>
                    <circle
                      cx={235}
                      cy={362 + r * 13}
                      r={3.5}
                      fill={leftPin.role === 'gnd' ? '#64748B' : selectedPinSite === leftPin.pin ? '#E47128' : '#00979D'}
                      className="cursor-pointer"
                      onClick={() => leftPin.role === 'io' && onSelectPinSite(leftPin.pin)}
                    >
                      <title>{`${leftPin.label}: ${leftPin.note || ''}`}</title>
                    </circle>
                    <circle
                      cx={251}
                      cy={362 + r * 13}
                      r={3.5}
                      fill={rightPin.role === 'vcc' ? '#F3C65F' : selectedPinSite === rightPin.pin ? '#E47128' : '#00979D'}
                      className="cursor-pointer"
                      onClick={() => rightPin.role === 'io' && onSelectPinSite(rightPin.pin)}
                    >
                      <title>{`${rightPin.label}: ${rightPin.note || ''}`}</title>
                    </circle>
                  </g>
                );
              })}

              {/* GND & 3.3V Power Callout Boxes (matching yellow lower-left callout in reference) */}
              <rect x={286} y={442} width={44} height={22} rx={3} fill="#F3C65F" stroke="#D5A235" strokeWidth={1.2} />
              <text x={308} y={457} textAnchor="middle" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#0F172A">GND</text>
              <rect x={334} y={442} width={48} height={22} rx={3} fill="#F3C65F" stroke="#D5A235" strokeWidth={1.2} />
              <text x={358} y={457} textAnchor="middle" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#0F172A">3.3V</text>
            </g>

            {/* JTAG 6-Pin Callout Box (matching central yellow JTAG overlay in reference photo) */}
            <g>
              <rect
                x={418}
                y={356}
                width={150}
                height={76}
                rx={5}
                fill="#F3C65F"
                fillOpacity={0.18}
                stroke="#F3C65F"
                strokeWidth={1.8}
              />
              {/* 2x3 Shrouded Pin Array */}
              <rect x={476} y={376} width={34} height={36} rx={3} fill="#0F172A" stroke="#F3C65F" strokeWidth={1.2} />
              {[0, 1, 2].map((col) => (
                <g key={col}>
                  <rect x={481 + col * 10} y={383} width={4.5} height={4.5} fill="#F3C65F" />
                  <rect x={481 + col * 10} y={400} width={4.5} height={4.5} fill="#F3C65F" />
                </g>
              ))}
              <text x={450} y={374} textAnchor="middle" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TDO</text>
              <text x={538} y={374} textAnchor="middle" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TCK</text>
              <text x={450} y={422} textAnchor="middle" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TDI</text>
              <text x={538} y={422} textAnchor="middle" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TMS</text>
              <text x={493} y={367} textAnchor="middle" fontSize="8.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">JTAG</text>
            </g>

            {/* Onboard 25 MHz Crystal Oscillator [P6] & LED1 [T6] */}
            <g onClick={() => onSelectPinSite(board.oscPin)} className="cursor-pointer">
              <rect
                x={576}
                y={346}
                width={32}
                height={24}
                rx={2}
                fill="#CBD5E1"
                stroke={selectedPinSite === board.oscPin ? '#E47128' : '#64748B'}
                strokeWidth={selectedPinSite === board.oscPin ? 2 : 1}
              />
              <text x={592} y={359} textAnchor="middle" fontSize="7.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#0F172A">25M</text>
              <text x={592} y={381} textAnchor="middle" fontSize="8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">
                OSC [{board.oscPin}]
              </text>
            </g>
            <g onClick={() => onSelectPinSite(board.led1Pin)} className="cursor-pointer">
              <rect
                x={576}
                y={404}
                width={32}
                height={18}
                rx={2}
                fill="#0F172A"
                stroke={selectedPinSite === board.led1Pin ? '#E47128' : '#E47128'}
                strokeWidth={1.2}
              />
              <circle cx={584} cy={413} r={3.5} fill="#E47128" />
              <text x={598} y={416} textAnchor="middle" fontSize="8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                {board.led1Pin}
              </text>
              <text x={592} y={434} textAnchor="middle" fontSize="8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#E47128">
                LED1
              </text>
            </g>

            {/* Center Main FPGA Package: LATTICE ECP5-25F (CABGA256) */}
            <g>
              <rect x={622} y={338} width={104} height={104} rx={5} fill="#0F172A" stroke="#475569" strokeWidth={2} />
              <rect x={628} y={344} width={92} height={92} rx={3} fill="#1E293B" stroke="#00979D" strokeOpacity={0.5} strokeWidth={1} />
              <circle cx={637} cy={353} r={3} fill="#64748B" />
              <text x={674} y={381} textAnchor="middle" fontSize="11.5" fontWeight="800" fontFamily="Inter, sans-serif" fill="#FFFFFF">
                LATTICE
              </text>
              <text x={674} y={397} textAnchor="middle" fontSize="12" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#00979D">
                ECP5-25F
              </text>
              <text x={674} y={413} textAnchor="middle" fontSize="8.5" fontFamily="JetBrains Mono, monospace" fill="#94A3B8">
                CABGA256
              </text>
              <text x={674} y={427} textAnchor="middle" fontSize="8.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">
                {board.revision.toUpperCase()}
              </text>
            </g>

            {/* ESMT SDRAM IC Package (right of FPGA, matching photo) */}
            <g>
              {/* Top & Bottom Gullwing IC Leads */}
              {Array.from({ length: 14 }).map((_, p) => (
                <g key={`sdram-p-${p}`}>
                  <rect x={762 + p * 8.5} y={352} width={4} height={6} fill="#CBD5E1" />
                  <rect x={762 + p * 8.5} y={424} width={4} height={6} fill="#CBD5E1" />
                </g>
              ))}
              <rect x={754} y={358} width={130} height={66} rx={3} fill="#0F172A" stroke="#475569" strokeWidth={1.6} />
              <text x={819} y={388} textAnchor="middle" fontSize="11.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#94A3B8">
                ESMT SDRAM
              </text>
              <text x={819} y={405} textAnchor="middle" fontSize="8.5" fontFamily="JetBrains Mono, monospace" fill="#64748B">
                M12L16161A · 16Mb
              </text>
            </g>

            {/* Far-Right Dual Buck DC-DC Power Inductors (2R2) & Regulators */}
            <g>
              {[352, 404].map((iy, idx) => (
                <g key={`ind-${idx}`}>
                  <rect x={1088} y={iy} width={44} height={34} rx={4} fill="#334155" stroke="#64748B" strokeWidth={1.4} />
                  <rect x={1094} y={iy + 4} width={32} height={26} rx={2} fill="#1E293B" />
                  <text x={1110} y={iy + 21} textAnchor="middle" fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#CBD5E1">
                    2R2
                  </text>
                </g>
              ))}
              <rect x={1152} y={362} width={30} height={20} rx={2} fill="#0F172A" stroke="#475569" />
              <rect x={1152} y={402} width={30} height={20} rx={2} fill="#0F172A" stroke="#475569" />
              <text x={1167} y={375} textAnchor="middle" fontSize="7.5" fontFamily="JetBrains Mono, monospace" fill="#94A3B8">3.3V</text>
              <text x={1167} y={415} textAnchor="middle" fontSize="7.5" fontFamily="JetBrains Mono, monospace" fill="#94A3B8">1.1V</text>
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
