import React, { useState } from 'react';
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

interface HeaderGeometry {
  id: string;
  cx: number;
  cy: number;
  angle: number;
  length: number;
  width: number;
}

// Photo dimensions of /assets/aistudio/colorlight_5a_75e_0e234fb6.webp
const PCB_W = 2496;
const PCB_H = 1662;
const PCB_Y = 168;
const SVG_H = PCB_Y + PCB_H + 168; // 1998 total height with top/bottom port selector strips

// Calibrated directly against the PCB photo pixel coordinates (2496 × 1662) and visually verified.
// Top row silkscreen (left -> right): J8, J7, J6, J5, J4, J3, J2, J1
const TOP_HEADER_GEOM: HeaderGeometry[] = [
  { id: 'J8', cx: 606, cy: 315, angle: -44.6, length: 460, width: 138 },
  { id: 'J7', cx: 836, cy: 315, angle: -44.6, length: 460, width: 138 },
  { id: 'J6', cx: 1064, cy: 315, angle: -44.6, length: 460, width: 138 },
  { id: 'J5', cx: 1292, cy: 315, angle: -44.6, length: 460, width: 138 },
  { id: 'J4', cx: 1521, cy: 314, angle: -44.6, length: 460, width: 138 },
  { id: 'J3', cx: 1750, cy: 315, angle: -44.6, length: 460, width: 138 },
  { id: 'J2', cx: 1978, cy: 315, angle: -44.6, length: 460, width: 138 },
  { id: 'J1', cx: 2206, cy: 313, angle: -44.6, length: 460, width: 138 },
];

// Bottom row silkscreen (left -> right): J9, J10, J11, J14, J13, J12, J15, J16
const BOTTOM_HEADER_GEOM: HeaderGeometry[] = [
  { id: 'J9', cx: 606, cy: 1368, angle: 44.9, length: 452, width: 136 },
  { id: 'J10', cx: 834, cy: 1368, angle: 44.9, length: 452, width: 136 },
  { id: 'J11', cx: 1061, cy: 1368, angle: 44.9, length: 452, width: 136 },
  { id: 'J14', cx: 1291, cy: 1368, angle: 44.9, length: 452, width: 136 },
  { id: 'J13', cx: 1515, cy: 1368, angle: 44.9, length: 452, width: 136 },
  { id: 'J12', cx: 1747, cy: 1368, angle: 44.9, length: 452, width: 136 },
  { id: 'J15', cx: 1976, cy: 1366, angle: 44.9, length: 452, width: 136 },
  { id: 'J16', cx: 2202, cy: 1367, angle: 44.9, length: 452, width: 136 },
];

// Calibrated onboard interactive component regions in photo coordinates
const ONBOARD_REGIONS = {
  j28Key: { x: 104, y: 1232, w: 134, h: 110, cx: 171, cy: 1287 },
  led1: { cx: 126, cy: 1420, r: 36 },
  j19Header: { x: 294, y: 1488, w: 212, h: 88 },
  y1Crystal: { x: 874, y: 814, w: 96, h: 90, cx: 922, cy: 859 },
  j36Jtag: { x: 1118, y: 820, w: 94, h: 92, cx: 1165, cy: 866 },
  u31Flash: { x: 1262, y: 818, w: 96, h: 92 },
  ecp5Fpga: { x: 1422, y: 718, w: 232, h: 228 },
  esmtSdram: { x: 1694, y: 742, w: 376, h: 180 },
};

export const ColorlightBoardPinout: React.FC<ColorlightBoardPinoutProps> = ({
  board,
  selectedPortId,
  selectedPinSite,
  assignedPinsSet,
  hub75BufferBypassed,
  onSelectPort,
  onSelectPinSite,
}) => {
  const [hoveredPortId, setHoveredPortId] = useState<string | null>(null);
  const [hoveredComponent, setHoveredComponent] = useState<string | null>(null);

  const headerMap = new Map<string, Hub75Header>();
  for (const h of board.hub75Headers) {
    headerMap.set(h.id, h);
  }

  const topItems = TOP_HEADER_GEOM.map((geom) => ({ geom, hdr: headerMap.get(geom.id) })).filter(
    (item): item is { geom: HeaderGeometry; hdr: Hub75Header } => Boolean(item.hdr)
  );
  const bottomItems = BOTTOM_HEADER_GEOM.map((geom) => ({
    geom,
    hdr: headerMap.get(geom.id),
  })).filter((item): item is { geom: HeaderGeometry; hdr: Hub75Header } => Boolean(item.hdr));

  const getPortAssignedCount = (hdr: Hub75Header) => {
    const uniquePins = new Set(Object.values(hdr.pins).map((p) => p.toUpperCase()));
    let count = 0;
    for (const p of uniquePins) {
      if (assignedPinsSet.has(p)) count += 1;
    }
    return count;
  };

  const renderEdgeTab = (geom: HeaderGeometry, hdr: Hub75Header, edge: 'top' | 'bottom') => {
    const cx = geom.cx;
    const isSel = selectedPortId === hdr.id;
    const isHov = hoveredPortId === hdr.id;
    const assignedCount = getPortAssignedCount(hdr);

    const tabW = 158;
    const tabH = 88;
    const tabY = edge === 'top' ? 18 : PCB_Y + PCB_H + 62;
    const leaderY1 = edge === 'top' ? tabY + tabH : tabY;
    // Anchor line cleanly right onto the outer rim of the angled connector shroud
    const leaderY2 = edge === 'top' ? PCB_Y + geom.cy - 102 : PCB_Y + geom.cy + 102;

    return (
      <g
        key={`tab-${edge}-${hdr.id}`}
        role="button"
        aria-label={`Select HUB75 connector ${hdr.id}`}
        onClick={() => onSelectPort(hdr.id)}
        onMouseEnter={() => setHoveredPortId(hdr.id)}
        onMouseLeave={() => setHoveredPortId(null)}
        className="cursor-pointer"
      >
        <line
          x1={cx}
          y1={leaderY1}
          x2={cx}
          y2={leaderY2}
          stroke={isSel ? '#E47128' : assignedCount > 0 ? '#00979D' : isHov ? '#00979D' : '#94A3B8'}
          strokeWidth={isSel ? 8 : isHov ? 6 : 4}
          strokeDasharray={isSel ? undefined : '12,8'}
          strokeLinecap="round"
        />
        <circle
          cx={cx}
          cy={leaderY2}
          r={isSel ? 13 : 9}
          fill={isSel ? '#E47128' : assignedCount > 0 ? '#00979D' : '#64748B'}
          stroke="#FFFFFF"
          strokeWidth={3}
        />
        <rect
          x={cx - tabW / 2}
          y={tabY}
          width={tabW}
          height={tabH}
          rx={16}
          fill={isSel ? '#00979D' : assignedCount > 0 ? '#FFF7ED' : isHov ? '#ECFEFF' : '#F8FAFC'}
          stroke={isSel ? '#006D72' : assignedCount > 0 ? '#E47128' : isHov ? '#00979D' : '#CBD5E1'}
          strokeWidth={isSel ? 6 : 4}
        />
        <text
          x={cx}
          y={tabY + 58}
          textAnchor="middle"
          fontSize="40"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
          fill={isSel ? '#FFFFFF' : '#0F172A'}
        >
          {hdr.id}
        </text>
        {assignedCount > 0 && (
          <g>
            <circle
              cx={cx + tabW / 2 - 14}
              cy={tabY + 12}
              r={24}
              fill="#E47128"
              stroke="#FFFFFF"
              strokeWidth={4}
            />
            <text
              x={cx + tabW / 2 - 14}
              y={tabY + 23}
              textAnchor="middle"
              fontSize="28"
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

  const renderHeaderOverlay = (geom: HeaderGeometry, hdr: Hub75Header, edge: 'top' | 'bottom') => {
    const isSel = selectedPortId === hdr.id;
    const isHov = hoveredPortId === hdr.id;
    const assignedCount = getPortAssignedCount(hdr);
    const hasAssigned = assignedCount > 0;
    const cy = PCB_Y + geom.cy;

    // Translucent overlay frames around the real photographed black 2x8 IDC shroud
    const strokeColor = isSel
      ? '#F3C65F'
      : hasAssigned
      ? '#E47128'
      : isHov
      ? '#38BDF8'
      : 'transparent';
    const fillColor = isSel
      ? '#00979D'
      : hasAssigned
      ? '#E47128'
      : isHov
      ? '#00979D'
      : 'transparent';
    const fillOpacity = isSel ? 0.24 : hasAssigned ? 0.14 : isHov ? 0.16 : 0;

    return (
      <g
        key={`overlay-${hdr.id}`}
        role="button"
        aria-label={`Physical HUB75 connector ${hdr.id}`}
        onClick={() => onSelectPort(hdr.id)}
        onMouseEnter={() => setHoveredPortId(hdr.id)}
        onMouseLeave={() => setHoveredPortId(null)}
        className="cursor-pointer"
      >
        <title>
          {`HUB75 ${hdr.id} (${edge === 'top' ? 'Top' : 'Bottom'} row) — ${assignedCount} assigned pin${assignedCount === 1 ? '' : 's'}`}
        </title>
        <g transform={`translate(${geom.cx}, ${cy}) rotate(${geom.angle})`}>
          {/* Outer crisp halo when selected for contrast on dark plastic */}
          {isSel && (
            <rect
              x={-geom.length / 2 - 12}
              y={-geom.width / 2 - 12}
              width={geom.length + 24}
              height={geom.width + 24}
              rx={24}
              fill="none"
              stroke="#E47128"
              strokeWidth={14}
              strokeOpacity={0.9}
            />
          )}
          <rect
            x={-geom.length / 2 - 4}
            y={-geom.width / 2 - 4}
            width={geom.length + 8}
            height={geom.width + 8}
            rx={18}
            fill={fillColor}
            fillOpacity={fillOpacity}
            stroke={strokeColor}
            strokeWidth={isSel ? 9 : hasAssigned ? 7 : 6}
          />
          {/* Subtle inner tag badge when active or assigned */}
          {(isSel || isHov) && (
            <g transform={`rotate(${-geom.angle})`}>
              <rect
                x={-54}
                y={-28}
                width={108}
                height={56}
                rx={10}
                fill={isSel ? '#0F172A' : '#0F172A'}
                fillOpacity={0.86}
                stroke={isSel ? '#F3C65F' : '#38BDF8'}
                strokeWidth={4}
              />
              <text
                x={0}
                y={13}
                textAnchor="middle"
                fontSize="36"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
                fill={isSel ? '#F3C65F' : '#FFFFFF'}
              >
                {hdr.id}
              </text>
            </g>
          )}
        </g>
      </g>
    );
  };

  const renderCalloutTag = (
    x: number,
    y: number,
    label: string,
    active: boolean,
    assigned: boolean,
    anchor: 'start' | 'middle' | 'end' = 'middle'
  ) => {
    const padX = 18;
    const estW = label.length * 20 + padX * 2;
    const boxX = anchor === 'middle' ? x - estW / 2 : anchor === 'end' ? x - estW : x;
    return (
      <g className="pointer-events-none">
        <rect
          x={boxX}
          y={y - 30}
          width={estW}
          height={44}
          rx={8}
          fill="#0F172A"
          fillOpacity={0.88}
          stroke={active ? '#E47128' : assigned ? '#F3C65F' : '#38BDF8'}
          strokeWidth={active ? 4 : 3}
        />
        <text
          x={boxX + estW / 2}
          y={y + 2}
          textAnchor="middle"
          fontSize="26"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
          fill={active ? '#FDBA74' : assigned ? '#F3C65F' : '#FFFFFF'}
        >
          {label}
        </text>
      </g>
    );
  };

  const oscAssigned = assignedPinsSet.has(board.oscPin.toUpperCase());
  const ledAssigned = assignedPinsSet.has(board.led1Pin.toUpperCase());
  const keyAssigned = assignedPinsSet.has(board.key1Pin.toUpperCase());

  const oscSel = selectedPinSite?.toUpperCase() === board.oscPin.toUpperCase();
  const ledSel = selectedPinSite?.toUpperCase() === board.led1Pin.toUpperCase();
  const keySel = selectedPinSite?.toUpperCase() === board.key1Pin.toUpperCase();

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

      {/* Real PCB Photo with Pixel-Calibrated Interactive SVG Overlay */}
      <div className="w-full">
        <svg
          viewBox={`0 0 ${PCB_W} ${SVG_H}`}
          className="w-full h-auto select-none block"
          role="img"
          aria-label={`${board.label} physical board pinout photo with interactive overlays`}
        >
          {/* Real Colorlight 5A-75E PCB Photograph (2496 × 1662) */}
          <image
            href="/assets/aistudio/colorlight_5a_75e_0e234fb6.webp"
            x={0}
            y={PCB_Y}
            width={PCB_W}
            height={PCB_H}
            preserveAspectRatio="none"
          />

          {/* Top Edge Selectable Connector Tabs: J8 -> J1 */}
          {topItems.map(({ geom, hdr }) => renderEdgeTab(geom, hdr, 'top'))}

          {/* Bottom Edge Selectable Connector Tabs: J9, J10, J11, J14, J13, J12, J15, J16 */}
          {bottomItems.map(({ geom, hdr }) => renderEdgeTab(geom, hdr, 'bottom'))}

          {/* 16 Calibrated Angled HUB75 Header Overlays */}
          {topItems.map(({ geom, hdr }) => renderHeaderOverlay(geom, hdr, 'top'))}
          {bottomItems.map(({ geom, hdr }) => renderHeaderOverlay(geom, hdr, 'bottom'))}

          {/* ============================================================== */}
          {/* ONBOARD INTERACTIVE PIN OVERLAYS (Calibrated to PCB Photo)     */}
          {/* ============================================================== */}

          {/* J28 Tactile Pushbutton (KEY+) */}
          <g
            role="button"
            aria-label={`KEY+ button FPGA pin ${board.key1Pin}`}
            onClick={() => onSelectPinSite(board.key1Pin)}
            onMouseEnter={() => setHoveredComponent('key')}
            onMouseLeave={() => setHoveredComponent(null)}
            className="cursor-pointer"
          >
            <title>{`J28 KEY+ Pushbutton — FPGA Pin ${board.key1Pin}`}</title>
            <rect
              x={ONBOARD_REGIONS.j28Key.x}
              y={PCB_Y + ONBOARD_REGIONS.j28Key.y}
              width={ONBOARD_REGIONS.j28Key.w}
              height={ONBOARD_REGIONS.j28Key.h}
              rx={14}
              fill={keySel ? '#E47128' : keyAssigned ? '#F3C65F' : '#00979D'}
              fillOpacity={keySel ? 0.24 : keyAssigned ? 0.16 : hoveredComponent === 'key' ? 0.2 : 0}
              stroke={keySel ? '#E47128' : keyAssigned ? '#F3C65F' : hoveredComponent === 'key' ? '#38BDF8' : '#F3C65F'}
              strokeWidth={keySel ? 9 : hoveredComponent === 'key' || keyAssigned ? 6 : 4}
              strokeOpacity={keySel || keyAssigned || hoveredComponent === 'key' ? 1 : 0.72}
            />
            {(keySel || keyAssigned || hoveredComponent === 'key') &&
              renderCalloutTag(
                ONBOARD_REGIONS.j28Key.x,
                PCB_Y + ONBOARD_REGIONS.j28Key.y - 26,
                `KEY+ [${board.key1Pin}]`,
                keySel,
                keyAssigned,
                'start'
              )}
          </g>

          {/* Onboard Status LED1 */}
          <g
            role="button"
            aria-label={`Onboard DATA_LED- FPGA pin ${board.led1Pin}`}
            onClick={() => onSelectPinSite(board.led1Pin)}
            onMouseEnter={() => setHoveredComponent('led')}
            onMouseLeave={() => setHoveredComponent(null)}
            className="cursor-pointer"
          >
            <title>{`Status LED1 (DATA_LED-) — FPGA Pin ${board.led1Pin}`}</title>
            <circle
              cx={ONBOARD_REGIONS.led1.cx}
              cy={PCB_Y + ONBOARD_REGIONS.led1.cy}
              r={ONBOARD_REGIONS.led1.r}
              fill={ledSel ? '#E47128' : ledAssigned ? '#F3C65F' : '#00979D'}
              fillOpacity={ledSel ? 0.25 : ledAssigned ? 0.16 : hoveredComponent === 'led' ? 0.22 : 0}
              stroke={ledSel ? '#E47128' : ledAssigned ? '#F3C65F' : hoveredComponent === 'led' ? '#38BDF8' : '#F3C65F'}
              strokeWidth={ledSel ? 9 : 6}
              strokeOpacity={ledSel || ledAssigned || hoveredComponent === 'led' ? 1 : 0.8}
            />
            {(ledSel || ledAssigned || hoveredComponent === 'led') &&
              renderCalloutTag(
                ONBOARD_REGIONS.led1.cx + 50,
                PCB_Y + ONBOARD_REGIONS.led1.cy + 2,
                `LED1 [${board.led1Pin}]`,
                ledSel,
                ledAssigned,
                'start'
              )}
          </g>

          {/* J19 5-Pin White JST Header */}
          <g
            role="button"
            aria-label="J19 5-pin DATA_LED and KEY header"
            onClick={() => onSelectPinSite(board.led1Pin)}
            onMouseEnter={() => setHoveredComponent('j19')}
            onMouseLeave={() => setHoveredComponent(null)}
            className="cursor-pointer"
          >
            <title>
              {`J19 5-Pin Header — ${board.j19Pins.map((p) => `${p.note}`).join(' | ')}`}
            </title>
            <rect
              x={ONBOARD_REGIONS.j19Header.x}
              y={PCB_Y + ONBOARD_REGIONS.j19Header.y}
              width={ONBOARD_REGIONS.j19Header.w}
              height={ONBOARD_REGIONS.j19Header.h}
              rx={12}
              fill={hoveredComponent === 'j19' ? '#00979D' : 'transparent'}
              fillOpacity={hoveredComponent === 'j19' ? 0.18 : 0}
              stroke={hoveredComponent === 'j19' ? '#38BDF8' : 'transparent'}
              strokeWidth={6}
            />
            {hoveredComponent === 'j19' &&
              renderCalloutTag(
                ONBOARD_REGIONS.j19Header.x + ONBOARD_REGIONS.j19Header.w / 2,
                PCB_Y + ONBOARD_REGIONS.j19Header.y - 24,
                `J19 (5-Pin) [${board.led1Pin}]`,
                false,
                false,
                'middle'
              )}
          </g>

          {/* Y1 25 MHz Crystal Oscillator */}
          <g
            role="button"
            aria-label={`25MHz crystal Y1 FPGA pin ${board.oscPin}`}
            onClick={() => onSelectPinSite(board.oscPin)}
            onMouseEnter={() => setHoveredComponent('osc')}
            onMouseLeave={() => setHoveredComponent(null)}
            className="cursor-pointer"
          >
            <title>{`Y1 25 MHz Oscillator — FPGA Pin ${board.oscPin}`}</title>
            <rect
              x={ONBOARD_REGIONS.y1Crystal.x}
              y={PCB_Y + ONBOARD_REGIONS.y1Crystal.y}
              width={ONBOARD_REGIONS.y1Crystal.w}
              height={ONBOARD_REGIONS.y1Crystal.h}
              rx={12}
              fill={oscSel ? '#E47128' : oscAssigned ? '#F3C65F' : '#00979D'}
              fillOpacity={oscSel ? 0.24 : oscAssigned ? 0.16 : hoveredComponent === 'osc' ? 0.2 : 0}
              stroke={oscSel ? '#E47128' : oscAssigned ? '#F3C65F' : hoveredComponent === 'osc' ? '#38BDF8' : '#F3C65F'}
              strokeWidth={oscSel ? 9 : hoveredComponent === 'osc' || oscAssigned ? 6 : 4}
              strokeOpacity={oscSel || oscAssigned || hoveredComponent === 'osc' ? 1 : 0.85}
            />
            {(oscSel || oscAssigned || hoveredComponent === 'osc') &&
              renderCalloutTag(
                ONBOARD_REGIONS.y1Crystal.cx,
                PCB_Y + ONBOARD_REGIONS.y1Crystal.y - 24,
                `Y1 25MHz [${board.oscPin}]`,
                oscSel,
                oscAssigned,
                'middle'
              )}
          </g>

          {/* J36 2x2 JTAG Header Reference Highlight */}
          <g
            onMouseEnter={() => setHoveredComponent('jtag')}
            onMouseLeave={() => setHoveredComponent(null)}
            className="cursor-help"
          >
            <title>
              {`JTAG 2×2 (${board.jtagPins.map((jp) => `${jp.header}:${jp.signal}`).join(', ')})`}
            </title>
            <rect
              x={ONBOARD_REGIONS.j36Jtag.x}
              y={PCB_Y + ONBOARD_REGIONS.j36Jtag.y}
              width={ONBOARD_REGIONS.j36Jtag.w}
              height={ONBOARD_REGIONS.j36Jtag.h}
              rx={12}
              fill={hoveredComponent === 'jtag' ? '#F3C65F' : 'transparent'}
              fillOpacity={hoveredComponent === 'jtag' ? 0.2 : 0}
              stroke="#F3C65F"
              strokeWidth={hoveredComponent === 'jtag' ? 7 : 4}
              strokeOpacity={hoveredComponent === 'jtag' ? 1 : 0.72}
            />
            {hoveredComponent === 'jtag' &&
              renderCalloutTag(
                ONBOARD_REGIONS.j36Jtag.cx,
                PCB_Y + ONBOARD_REGIONS.j36Jtag.y + ONBOARD_REGIONS.j36Jtag.h + 44,
                'JTAG 2×2 (J36)',
                false,
                true,
                'middle'
              )}
          </g>

          {/* Subtle Informational Hover Targets for Main ICs (No visual clutter at rest) */}
          <g
            onMouseEnter={() => setHoveredComponent('flash')}
            onMouseLeave={() => setHoveredComponent(null)}
          >
            <title>U31 Winbond 25Q32JV SPI Configuration Flash</title>
            <rect
              x={ONBOARD_REGIONS.u31Flash.x}
              y={PCB_Y + ONBOARD_REGIONS.u31Flash.y}
              width={ONBOARD_REGIONS.u31Flash.w}
              height={ONBOARD_REGIONS.u31Flash.h}
              rx={10}
              fill="transparent"
              stroke={hoveredComponent === 'flash' ? '#38BDF8' : 'transparent'}
              strokeWidth={5}
            />
          </g>
          <g
            onMouseEnter={() => setHoveredComponent('fpga')}
            onMouseLeave={() => setHoveredComponent(null)}
          >
            <title>{`Lattice ${board.fpgaPart} (${board.package})`}</title>
            <rect
              x={ONBOARD_REGIONS.ecp5Fpga.x}
              y={PCB_Y + ONBOARD_REGIONS.ecp5Fpga.y}
              width={ONBOARD_REGIONS.ecp5Fpga.w}
              height={ONBOARD_REGIONS.ecp5Fpga.h}
              rx={12}
              fill="transparent"
              stroke={hoveredComponent === 'fpga' ? '#38BDF8' : 'transparent'}
              strokeWidth={6}
            />
          </g>
          <g
            onMouseEnter={() => setHoveredComponent('sdram')}
            onMouseLeave={() => setHoveredComponent(null)}
          >
            <title>{`SDRAM — ${board.sdramModel}`}</title>
            <rect
              x={ONBOARD_REGIONS.esmtSdram.x}
              y={PCB_Y + ONBOARD_REGIONS.esmtSdram.y}
              width={ONBOARD_REGIONS.esmtSdram.w}
              height={ONBOARD_REGIONS.esmtSdram.h}
              rx={12}
              fill="transparent"
              stroke={hoveredComponent === 'sdram' ? '#38BDF8' : 'transparent'}
              strokeWidth={6}
            />
          </g>
        </svg>
      </div>

      {/* Interactive Onboard & JTAG Reference Strip */}
      <div className="mt-3 pt-3 border-t border-[#E2E8F0] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSelectPinSite(board.oscPin)}
              className={`rounded border px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                oscSel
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
                ledSel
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
                keySel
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
          {board.notes} Bottom HUB75 overlay follows the photo silkscreen order (J9, J10, J11, J14, J13, J12, J15, J16).
        </p>
      </div>
    </div>
  );
};
