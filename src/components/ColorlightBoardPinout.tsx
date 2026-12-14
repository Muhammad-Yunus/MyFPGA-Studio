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
}

export const ColorlightBoardPinout: React.FC<ColorlightBoardPinoutProps> = ({
  board,
  selectedPortId,
  selectedPinSite,
  assignedPinsSet,
  hub75BufferBypassed,
  onSelectPort,
  onSelectPinSite,
}) => {
  // Verified against q3k/chubby75 5a-75e hardware_V6.0.md & cl-5a-75e-v60-front.jpg
  // Top edge (L -> R when GbE/Power are on left): J8, J7, J6, J5, J4, J3, J2, J1
  const topHeaders = ['J8', 'J7', 'J6', 'J5', 'J4', 'J3', 'J2', 'J1']
    .map((id) => board.hub75Headers.find((h) => h.id === id))
    .filter((h): h is Hub75Header => Boolean(h));

  // Bottom edge (L -> R when GbE/J19/KEY+ are on left): J9, J10, J11, J12, J13, J14, J15, J16
  const bottomHeaders = ['J9', 'J10', 'J11', 'J12', 'J13', 'J14', 'J15', 'J16']
    .map((id) => board.hub75Headers.find((h) => h.id === id))
    .filter((h): h is Hub75Header => Boolean(h));

  // Compact side-by-side SVG geometry (no horizontal scroll needed)
  const pcbX = 24;
  const pcbY = 58;
  const pcbW = 712;
  const pcbH = 294;
  const headerXs = (i: number) => pcbX + 188 + i * 66;

  const getPortAssignedCount = (hdr: Hub75Header) => {
    const uniquePins = new Set(Object.values(hdr.pins).map((p) => p.toUpperCase()));
    let count = 0;
    for (const p of uniquePins) {
      if (assignedPinsSet.has(p)) count += 1;
    }
    return count;
  };

  const renderEdgeTab = (hdr: Hub75Header, colIdx: number, edge: 'top' | 'bottom') => {
    const cx = headerXs(colIdx);
    const isSel = selectedPortId === hdr.id;
    const assignedCount = getPortAssignedCount(hdr);
    const tabY = edge === 'top' ? 12 : pcbY + pcbH + 20;
    const leaderY1 = edge === 'top' ? 38 : pcbY + pcbH + 20;
    const leaderY2 = edge === 'top' ? pcbY + 12 : pcbY + pcbH - 12;

    return (
      <g
        key={`tab-${edge}-${hdr.id}`}
        role="button"
        aria-label={`Select HUB75 connector ${hdr.id}`}
        onClick={() => onSelectPort(hdr.id)}
        className="cursor-pointer"
      >
        <line
          x1={cx}
          y1={leaderY1}
          x2={cx}
          y2={leaderY2}
          stroke={isSel ? '#E47128' : assignedCount > 0 ? '#00979D' : '#94A3B8'}
          strokeWidth={isSel ? 2 : 1.1}
          strokeDasharray={isSel ? undefined : '2.5,2'}
        />
        <rect
          x={cx - 24}
          y={tabY}
          width={48}
          height={26}
          rx={4}
          fill={isSel ? '#00979D' : assignedCount > 0 ? '#FFF7ED' : '#F8FAFC'}
          stroke={isSel ? '#007B80' : assignedCount > 0 ? '#E47128' : '#CBD5E1'}
          strokeWidth={isSel ? 1.5 : 1}
        />
        <text
          x={cx}
          y={tabY + 16.5}
          textAnchor="middle"
          fontSize="11"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
          fill={isSel ? '#FFFFFF' : '#0F172A'}
        >
          {hdr.id}
        </text>
        {assignedCount > 0 && (
          <g>
            <circle cx={cx + 18} cy={tabY + 4} r={6.5} fill="#E47128" />
            <text
              x={cx + 18}
              y={tabY + 6.5}
              textAnchor="middle"
              fontSize="7.5"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
              fill="#FFFFFF"
            >
              {assignedCount}
            </text>
          </g>
        )}
      </g>
    );
  };

  const renderTiltedHubConnector = (hdr: Hub75Header, colIdx: number, edge: 'top' | 'bottom') => {
    const cx = headerXs(colIdx);
    const cy = edge === 'top' ? pcbY + 38 : pcbY + pcbH - 38;
    const angle = edge === 'top' ? -42 : 42;
    const isSel = selectedPortId === hdr.id;
    const assignedCount = getPortAssignedCount(hdr);
    const hasAssigned = assignedCount > 0;

    return (
      <g
        key={`conn-${hdr.id}`}
        role="button"
        aria-label={`Physical HUB75 connector ${hdr.id}`}
        onClick={() => onSelectPort(hdr.id)}
        className="cursor-pointer"
      >
        <g transform={`translate(${cx}, ${cy}) rotate(${angle})`}>
          {/* Shrouded 2x8 HUB75 IDC Box Header */}
          <rect
            x={-26}
            y={-11}
            width={52}
            height={22}
            rx={2.5}
            fill={isSel ? '#E47128' : '#0F172A'}
            stroke={isSel ? '#F3C65F' : hasAssigned ? '#F3C65F' : '#1E293B'}
            strokeWidth={isSel ? 2.2 : 1.2}
          />
          <rect x={-21.5} y={-7.5} width={43} height={15} rx={1.2} fill="#1E293B" />
          {/* Polarization Key Notch */}
          <rect
            x={-4}
            y={edge === 'top' ? 7.5 : -11}
            width={8}
            height={3.5}
            fill={isSel ? '#E47128' : '#0F172A'}
          />
          {/* 8x2 Gold IDC Pins */}
          {Array.from({ length: 8 }).map((_, px) => (
            <g key={px}>
              <rect x={-18.8 + px * 5} y={-4.6} width={2.3} height={2.3} rx={0.4} fill="#F3C65F" />
              <rect x={-18.8 + px * 5} y={2} width={2.3} height={2.3} rx={0.4} fill="#F3C65F" />
            </g>
          ))}
          {/* Pin 1 Triangle Marker */}
          <polygon
            points={edge === 'top' ? '22,-7 25,-9 25,-5' : '-22,-7 -25,-9 -25,-5'}
            fill="#F8FAFC"
          />
        </g>

        {/* PCB Silkscreen Label */}
        <text
          x={cx - 19}
          y={edge === 'top' ? pcbY + 15 : pcbY + pcbH - 8}
          textAnchor="middle"
          fontSize="9"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
          fill={isSel ? '#F3C65F' : '#FFFFFF'}
        >
          {hdr.id}
        </text>
        {hasAssigned && (
          <circle
            cx={cx - 5}
            cy={edge === 'top' ? pcbY + 12 : pcbY + pcbH - 11}
            r={2.5}
            fill="#F3C65F"
          />
        )}
      </g>
    );
  };

  const oscAssigned = assignedPinsSet.has(board.oscPin.toUpperCase());
  const ledAssigned = assignedPinsSet.has(board.led1Pin.toUpperCase());
  const keyAssigned = assignedPinsSet.has(board.key1Pin.toUpperCase());

  return (
    <div className="w-full rounded-lg border border-[#DCE0E4] bg-white p-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <h3 className="text-[15px] font-semibold text-slate-900">
            {board.label}
          </h3>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="font-mono text-xs text-[#007B80] font-medium">
            {board.fpgaPart} ({board.package})
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#00979D]" /> Active Port
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#E47128]" /> Assigned LPF
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#F3C65F]" /> JTAG / OSC
          </span>
        </div>
      </div>

      {/* Responsive Interactive PCB Vector (Zero Horizontal Scroll) */}
      <div className="w-full">
        <svg
          viewBox="0 0 760 412"
          className="w-full h-auto select-none block"
          role="img"
          aria-label={`${board.label} accurate physical board pinout`}
        >
          {/* Top Edge Selectable Connector Tabs: J8 -> J1 */}
          {topHeaders.map((hdr, idx) => renderEdgeTab(hdr, idx, 'top'))}

          {/* ================================================================ */}
          {/* COLORLIGHT 5A-75E PCB SUBSTRATE (#00979D)                        */}
          {/* Physical layout matches q3k/chubby75 hardware_V6.0.md + PCB photo*/}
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

            {/* Subtle PCB Trace Routing Bus */}
            <g stroke="#006D72" strokeOpacity={0.4} strokeWidth={1.1} fill="none">
              {topHeaders.map((_, i) => (
                <path
                  key={`tt-${i}`}
                  d={`M ${headerXs(i)} ${pcbY + 62} L ${pcbX + 365 + (i - 3.5) * 8} ${pcbY + 114}`}
                />
              ))}
              {bottomHeaders.map((_, i) => (
                <path
                  key={`bt-${i}`}
                  d={`M ${headerXs(i)} ${pcbY + pcbH - 62} L ${pcbX + 365 + (i - 3.5) * 8} ${pcbY + pcbH - 114}`}
                />
              ))}
            </g>

            {/* 4 Corner Mounting Holes */}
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

            {/* Top-Left: J18 Power Screw Terminal (+5V/GND), C132 470uF Cap & J17 4-pin Power JST */}
            <g>
              <rect
                x={pcbX + 26}
                y={pcbY + 12}
                width={38}
                height={52}
                rx={3}
                fill="#1E293B"
                stroke="#0F172A"
                strokeWidth={1.2}
              />
              <rect x={pcbX + 31} y={pcbY + 16} width={28} height={20} rx={1.5} fill="#334155" />
              <rect x={pcbX + 31} y={pcbY + 40} width={28} height={20} rx={1.5} fill="#334155" />
              {[pcbY + 26, pcbY + 50].map((sy, i) => (
                <g key={i}>
                  <circle cx={pcbX + 45} cy={sy} r={6} fill="#E2E8F0" stroke="#475569" strokeWidth={1} />
                  <line x1={pcbX + 41} y1={sy - 2} x2={pcbX + 49} y2={sy + 2} stroke="#475569" strokeWidth={1.5} />
                </g>
              ))}
              <text x={pcbX + 23} y={pcbY + 29} textAnchor="end" fontSize="6.8" fontFamily="JetBrains Mono, monospace" fill="#F3C65F" fontWeight="700">+5V</text>
              <text x={pcbX + 23} y={pcbY + 53} textAnchor="end" fontSize="6.8" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF" fontWeight="700">GND</text>
              <text x={pcbX + 45} y={pcbY + 73} textAnchor="middle" fontSize="6.5" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF" fontWeight="700">J18</text>

              {/* C132 470uF Cap */}
              <circle cx={pcbX + 84} cy={pcbY + 32} r={13} fill="#E2E8F0" stroke="#334155" strokeWidth={1.2} />
              <path d={`M ${pcbX + 74} ${pcbY + 23} A 13 13 0 0 1 ${pcbX + 94} ${pcbY + 23} L ${pcbX + 74} ${pcbY + 23} Z`} fill="#0F172A" />
              <text x={pcbX + 84} y={pcbY + 36} textAnchor="middle" fontSize="6.2" fontFamily="JetBrains Mono, monospace" fill="#0F172A" fontWeight="700">470uF</text>

              {/* J17 4-pin D5V/GND Power Header */}
              <rect x={pcbX + 104} y={pcbY + 14} width={44} height={14} rx={2} fill="#F8FAFC" stroke="#334155" strokeWidth={1} />
              {[0, 1, 2, 3].map((p) => (
                <circle key={p} cx={pcbX + 112 + p * 9.5} cy={pcbY + 21} r={1.8} fill="#334155" />
              ))}
              <text x={pcbX + 126} y={pcbY + 38} textAnchor="middle" fontSize="6.5" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF" fontWeight="700">J17 D5V</text>
            </g>

            {/* Mid-Left: Dual RJ45 Gigabit Ethernet Jacks */}
            {[pcbY + 84, pcbY + 148].map((ry, idx) => (
              <g key={`rj45-${idx}`}>
                <rect x={pcbX - 4} y={ry} width={72} height={54} rx={2.5} fill="#475569" stroke="#1E293B" strokeWidth={1.3} />
                <rect x={pcbX} y={ry + 5} width={58} height={44} rx={1.5} fill="#1E293B" stroke="#64748B" />
                <rect x={pcbX + 3} y={ry + 11} width={30} height={32} rx={1} fill="#0F172A" />
                <rect x={pcbX + 59} y={ry + 8} width={5.5} height={5.5} rx={1} fill="#F3C65F" />
                <rect x={pcbX + 59} y={ry + 40} width={5.5} height={5.5} rx={1} fill="#10B981" />
                <text
                  x={pcbX + 35}
                  y={ry + 30}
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

            {/* Bottom-Left: J28 Tactile Pushbutton (KEY+) & J19 5-Pin LED/KEY JST Header */}
            <g>
              {/* J28 KEY+ Button */}
              <g
                role="button"
                aria-label={`KEY+ button FPGA pin ${board.key1Pin}`}
                onClick={() => onSelectPinSite(board.key1Pin)}
                className="cursor-pointer"
              >
                <rect
                  x={pcbX + 18}
                  y={pcbY + 218}
                  width={30}
                  height={28}
                  rx={3}
                  fill="#F8FAFC"
                  stroke={selectedPinSite === board.key1Pin ? '#E47128' : keyAssigned ? '#F3C65F' : '#334155'}
                  strokeWidth={selectedPinSite === board.key1Pin ? 2.2 : 1.2}
                />
                <circle cx={pcbX + 33} cy={pcbY + 232} r={7} fill="#0F172A" stroke="#334155" strokeWidth={1.2} />
                <text x={pcbX + 33} y={pcbY + 258} textAnchor="middle" fontSize="7.2" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                  KEY+ [{board.key1Pin}]
                </text>
              </g>

              {/* J19 5-pin LED/KEY Header (verified on cl-5a-75e-v60-back.jpg) */}
              <g
                role="button"
                aria-label="J19 5-pin DATA_LED and KEY header"
                onClick={() => onSelectPinSite(board.led1Pin)}
                className="cursor-pointer"
              >
                <rect x={pcbX + 64} y={pcbY + 266} width={64} height={16} rx={2} fill="#F8FAFC" stroke="#334155" strokeWidth={1} />
                {[0, 1, 2, 3, 4].map((p) => (
                  <circle
                    key={p}
                    cx={pcbX + 74 + p * 11}
                    cy={pcbY + 274}
                    r={2.3}
                    fill={p === 0 || p === 3 ? '#E47128' : p === 1 ? '#38BDF8' : '#334155'}
                  >
                    <title>{board.j19Pins[p]?.note}</title>
                  </circle>
                ))}
                <text x={pcbX + 96} y={pcbY + 261} textAnchor="middle" fontSize="7" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                  J19 (5-Pin)
                </text>
              </g>
            </g>

            {/* Right of RJ45: J24/J25 2x8 Footprint & T1 Ethernet Magnetics Module */}
            <g>
              <rect x={pcbX + 76} y={pcbY + 92} width={22} height={110} rx={2} fill="#0F172A" fillOpacity={0.65} stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={0.9} />
              <text x={pcbX + 87} y={pcbY + 87} textAnchor="middle" fontSize="6.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                J24/J25
              </text>
              {Array.from({ length: 8 }).map((_, r) => (
                <g key={`j24-${r}`}>
                  <circle cx={pcbX + 82.5} cy={pcbY + 102 + r * 12.5} r={2.1} fill="#94A3B8" />
                  <circle cx={pcbX + 91.5} cy={pcbY + 102 + r * 12.5} r={2.1} fill="#94A3B8" />
                </g>
              ))}

              {/* T1 Ethernet Transformer Package */}
              <rect x={pcbX + 105} y={pcbY + 96} width={34} height={102} rx={2.5} fill="#0F172A" stroke="#334155" strokeWidth={1.2} />
              <text
                x={pcbX + 122}
                y={pcbY + 150}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
                fill="#CBD5E1"
                transform={`rotate(-90 ${pcbX + 122} ${pcbY + 147})`}
              >
                T1 MAG
              </text>
            </g>

            {/* Dual GbE PHYs (U40 & U32), Y1 25MHz Crystal [P6], J33/J34 (3.3V/GND) */}
            <g>
              {/* PHY1 U40 */}
              <rect x={pcbX + 148} y={pcbY + 98} width={24} height={24} rx={2} fill="#0F172A" stroke="#334155" />
              <text x={pcbX + 160} y={pcbY + 112.5} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#CBD5E1">U40</text>

              {/* Y1 25MHz Crystal Oscillator [P6] */}
              <g
                role="button"
                aria-label={`25MHz crystal Y1 FPGA pin ${board.oscPin}`}
                onClick={() => onSelectPinSite(board.oscPin)}
                className="cursor-pointer"
              >
                <rect
                  x={pcbX + 148}
                  y={pcbY + 132}
                  width={26}
                  height={20}
                  rx={2}
                  fill="#E2E8F0"
                  stroke={selectedPinSite === board.oscPin ? '#E47128' : oscAssigned ? '#F3C65F' : '#0F172A'}
                  strokeWidth={selectedPinSite === board.oscPin ? 2.2 : 1.2}
                />
                <text x={pcbX + 161} y={pcbY + 144.5} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#0F172A">25M</text>
                <text x={pcbX + 161} y={pcbY + 161} textAnchor="middle" fontSize="6.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">Y1 [{board.oscPin}]</text>
              </g>

              {/* PHY0 U32 */}
              <rect x={pcbX + 148} y={pcbY + 168} width={24} height={24} rx={2} fill="#0F172A" stroke="#334155" />
              <text x={pcbX + 160} y={pcbY + 182.5} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#CBD5E1">U32</text>

              {/* J33 / J34 2-pin 3.3V / GND Header near Ethernet Magnetics */}
              <rect x={pcbX + 146} y={pcbY + 202} width={34} height={18} rx={2.5} fill="#0F172A" stroke="#F3C65F" strokeWidth={1.1} />
              <rect x={pcbX + 153} y={pcbY + 208} width={4} height={4} fill="#38BDF8" />
              <rect x={pcbX + 169} y={pcbY + 208} width={4} height={4} fill="#94A3B8" />
              <text x={pcbX + 163} y={pcbY + 230} textAnchor="middle" fontSize="6.5" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                J33/J34
              </text>
            </g>

            {/* 2x2 JTAG Header (J27 TCK, J30 TDO, J31 TMS, J32 TDI) & U31 SPI Flash */}
            <g>
              {/* JTAG 2x2 Header per hardware_V6.0.md */}
              <rect x={pcbX + 186} y={pcbY + 104} width={66} height={60} rx={4} fill="#0F172A" fillOpacity={0.82} stroke="#F3C65F" strokeWidth={1.4} />
              <text x={pcbX + 219} y={pcbY + 114} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">JTAG 2×2</text>
              <rect x={pcbX + 207} y={pcbY + 120} width={24} height={24} rx={2} fill="#1E293B" stroke="#F3C65F" strokeWidth={0.9} />
              <rect x={pcbX + 212} y={pcbY + 124} width={4} height={4} fill="#F3C65F" />
              <rect x={pcbX + 222} y={pcbY + 124} width={4} height={4} fill="#F3C65F" />
              <rect x={pcbX + 212} y={pcbY + 135} width={4} height={4} fill="#F3C65F" />
              <rect x={pcbX + 222} y={pcbY + 135} width={4} height={4} fill="#F3C65F" />
              <text x={pcbX + 196} y={pcbY + 127} textAnchor="middle" fontSize="6.4" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TDO</text>
              <text x={pcbX + 241} y={pcbY + 127} textAnchor="middle" fontSize="6.4" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TCK</text>
              <text x={pcbX + 196} y={pcbY + 141} textAnchor="middle" fontSize="6.4" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TDI</text>
              <text x={pcbX + 241} y={pcbY + 141} textAnchor="middle" fontSize="6.4" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">TMS</text>
              <text x={pcbX + 219} y={pcbY + 157} textAnchor="middle" fontSize="6" fontFamily="JetBrains Mono, monospace" fill="#CBD5E1">J27/30/31/32</text>

              {/* U31 Winbond 25Q32JV SPI Flash */}
              <rect x={pcbX + 262} y={pcbY + 114} width={30} height={36} rx={2} fill="#0F172A" stroke="#334155" strokeWidth={1.1} />
              <text x={pcbX + 277} y={pcbY + 130} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#E2E8F0">U31</text>
              <text x={pcbX + 277} y={pcbY + 141} textAnchor="middle" fontSize="6" fontFamily="JetBrains Mono, monospace" fill="#94A3B8">25Q32</text>

              {/* DATA_LED- [T6 / P11] */}
              <g
                role="button"
                aria-label={`Onboard DATA_LED- FPGA pin ${board.led1Pin}`}
                onClick={() => onSelectPinSite(board.led1Pin)}
                className="cursor-pointer"
              >
                <rect
                  x={pcbX + 260}
                  y={pcbY + 162}
                  width={34}
                  height={16}
                  rx={2}
                  fill="#0F172A"
                  stroke={selectedPinSite === board.led1Pin ? '#E47128' : ledAssigned ? '#F3C65F' : '#FFFFFF'}
                  strokeWidth={selectedPinSite === board.led1Pin ? 1.8 : 0.9}
                />
                <circle cx={pcbX + 267} cy={pcbY + 170} r={3} fill="#E47128" />
                <text x={pcbX + 281} y={pcbY + 172.5} textAnchor="middle" fontSize="6.8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                  {board.led1Pin}
                </text>
                <text x={pcbX + 277} y={pcbY + 188} textAnchor="middle" fontSize="6.4" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#FFFFFF">
                  LED1
                </text>
              </g>
            </g>

            {/* Center Main FPGA Package: U33 Lattice ECP5-25F (CABGA256) */}
            <g>
              <rect x={pcbX + 306} y={pcbY + 98} width={96} height={96} rx={4} fill="#0F172A" stroke="#1E293B" strokeWidth={1.6} />
              <rect x={pcbX + 311} y={pcbY + 103} width={86} height={86} rx={2.5} fill="#1E293B" stroke="#00979D" strokeOpacity={0.7} strokeWidth={1} />
              <circle cx={pcbX + 319} cy={pcbY + 111} r={2.5} fill="#94A3B8" />
              <text x={pcbX + 354} y={pcbY + 134} textAnchor="middle" fontSize="10" fontWeight="800" fontFamily="Inter, sans-serif" fill="#FFFFFF">
                LATTICE
              </text>
              <text x={pcbX + 354} y={pcbY + 149} textAnchor="middle" fontSize="11" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#38BDF8">
                ECP5-25F
              </text>
              <text x={pcbX + 354} y={pcbY + 163} textAnchor="middle" fontSize="8" fontFamily="JetBrains Mono, monospace" fill="#CBD5E1">
                CABGA256
              </text>
              <text x={pcbX + 354} y={pcbY + 177} textAnchor="middle" fontSize="8" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#F3C65F">
                5A-75E {board.revision.toUpperCase()}
              </text>
            </g>

            {/* ESMT SDRAM IC Package (right of FPGA) */}
            <g>
              {Array.from({ length: 12 }).map((_, p) => (
                <g key={`sdram-p-${p}`}>
                  <rect x={pcbX + 426 + p * 8.6} y={pcbY + 112} width={3.4} height={5} fill="#E2E8F0" />
                  <rect x={pcbX + 426 + p * 8.6} y={pcbY + 174} width={3.4} height={5} fill="#E2E8F0" />
                </g>
              ))}
              <rect x={pcbX + 420} y={pcbY + 117} width={114} height={57} rx={2.5} fill="#0F172A" stroke="#334155" strokeWidth={1.4} />
              <text x={pcbX + 477} y={pcbY + 142} textAnchor="middle" fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#E2E8F0">
                ESMT SDRAM
              </text>
              <text x={pcbX + 477} y={pcbY + 157} textAnchor="middle" fontSize="7.5" fontFamily="JetBrains Mono, monospace" fill="#94A3B8">
                {board.revision === 'v7.1' ? '2× M12L16161A' : 'M12L64322A-5T'}
              </text>
            </g>

            {/* Far-Right Dual Buck DC-DC Power Inductors (2R2) & Regulators */}
            <g>
              {[pcbY + 106, pcbY + 150].map((iy, idx) => (
                <g key={`ind-${idx}`}>
                  <rect x={pcbX + 556} y={iy} width={36} height={28} rx={3} fill="#334155" stroke="#0F172A" strokeWidth={1.2} />
                  <rect x={pcbX + 560} y={iy + 3} width={28} height={22} rx={1.5} fill="#1E293B" />
                  <text x={pcbX + 574} y={iy + 17} textAnchor="middle" fontSize="9" fontWeight="700" fontFamily="JetBrains Mono, monospace" fill="#E2E8F0">
                    2R2
                  </text>
                </g>
              ))}
              <rect x={pcbX + 602} y={pcbY + 112} width={30} height={17} rx={2} fill="#0F172A" stroke="#334155" />
              <rect x={pcbX + 602} y={pcbY + 156} width={30} height={17} rx={2} fill="#0F172A" stroke="#334155" />
              <text x={pcbX + 617} y={pcbY + 123} textAnchor="middle" fontSize="7.2" fontFamily="JetBrains Mono, monospace" fill="#E2E8F0">3.3V</text>
              <text x={pcbX + 617} y={pcbY + 167} textAnchor="middle" fontSize="7.2" fontFamily="JetBrains Mono, monospace" fill="#E2E8F0">1.1V</text>
            </g>

            {/* Top & Bottom 74HC245 Level-Shifter Banks */}
            {Array.from({ length: 8 }).map((_, i) => (
              <g key={`buf-${i}`}>
                <rect x={pcbX + 186 + i * 62} y={pcbY + 72} width={28} height={10} rx={1.2} fill="#0F172A" stroke="#334155" strokeWidth={0.7} />
                <rect x={pcbX + 186 + i * 62} y={pcbY + pcbH - 82} width={28} height={10} rx={1.2} fill="#0F172A" stroke="#334155" strokeWidth={0.7} />
              </g>
            ))}

            {/* 16 Physical HUB75 Headers: Top (J8..J1) & Bottom (J9..J16) */}
            {topHeaders.map((hdr, idx) => renderTiltedHubConnector(hdr, idx, 'top'))}
            {bottomHeaders.map((hdr, idx) => renderTiltedHubConnector(hdr, idx, 'bottom'))}
          </g>

          {/* Bottom Edge Selectable Connector Tabs: J9 -> J16 */}
          {bottomHeaders.map((hdr, idx) => renderEdgeTab(hdr, idx, 'bottom'))}
        </svg>
      </div>

      {/* Interactive Onboard & JTAG Reference Strip (hardware_V6.0.md) */}
      <div className="mt-3 pt-3 border-t border-[#E2E8F0] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSelectPinSite(board.oscPin)}
              className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                selectedPinSite === board.oscPin
                  ? 'border-[#E47128] bg-[#FFF7ED] text-[#C65D1B]'
                  : 'border-[#DCE0E4] bg-[#F8FAFC] text-slate-700 hover:border-[#00979D]'
              }`}
            >
              Y1 25MHz [{board.oscPin}]
            </button>
            <button
              type="button"
              onClick={() => onSelectPinSite(board.led1Pin)}
              className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                selectedPinSite === board.led1Pin
                  ? 'border-[#E47128] bg-[#FFF7ED] text-[#C65D1B]'
                  : 'border-[#DCE0E4] bg-[#F8FAFC] text-slate-700 hover:border-[#00979D]'
              }`}
            >
              LED1 [{board.led1Pin}]
            </button>
            <button
              type="button"
              onClick={() => onSelectPinSite(board.key1Pin)}
              className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                selectedPinSite === board.key1Pin
                  ? 'border-[#E47128] bg-[#FFF7ED] text-[#C65D1B]'
                  : 'border-[#DCE0E4] bg-[#F8FAFC] text-slate-700 hover:border-[#00979D]'
              }`}
            >
              J28 KEY+ [{board.key1Pin}]
            </button>
          </div>
          <span className="font-mono text-[11px] text-slate-500">
            {hub75BufferBypassed ? '74HC245 Bypassed (Unbuffered)' : '23× 74HC245 Output-Only'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 font-mono">
          <span className="font-semibold text-slate-700">JTAG (2×2):</span>
          {board.jtagPins.map((jp) => (
            <span key={jp.header}>
              {jp.header}:{jp.signal}
            </span>
          ))}
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          {board.notes}
        </p>
      </div>
    </div>
  );
};
