import JSZip from 'jszip';
import { COLORLIGHT_BOARDS } from '../data/boards';
import { getIpBlock } from '../data/ipCatalog';
import { CanvasNode, FpgaProject, IceProjectJson, IpBlockDefinition, PinAssignment } from '../types/fpga';
import { parsePortSliceId, resolvePortWithSlice } from './portSlice';
import {
  parseVerilogModule,
  rewriteVerilogModuleName,
  sanitizeVerilogIdentifier,
  sanitizeVerilogModuleSource,
  sanitizeVerilogZeroWidthLiterals,
  translateIce40PrimitivesForEcp5,
} from './verilogParser';

export const CONNECTOR_BLOCK_IDS = new Set([
  'board_colorlight_5a75e',
  'j19_inputs',
  'j20_outputs',
  'hub75_j1_output',
  'ice_input_pin',
  'ice_output_pin',
  'ice_constant',
  'basic_info',
]);

export function generateLpfContent(project: FpgaProject): string {
  const board = COLORLIGHT_BOARDS[project.boardRevision];
  const lines: string[] = [
    `# ==============================================================================`,
    `# MY FPGA STUDIO Auto-Generated LPF Constraints`,
    `# Target Device : ${board.fpgaPart} (${board.package})`,
    `# Board         : ${board.label}`,
    `# Project       : ${project.name}`,
    `# ==============================================================================`,
    ``,
    `SYSCONFIG CONFIG_IOVOLTAGE=3.3 COMPRESS_CONFIG=ON MCCLK_FREQ=62 MASTER_SPI_PORT=ENABLE;`,
    ``,
  ];

  const clkPin = project.pins.find((p) => p.signalName === 'clk_25m') || project.pins[0];
  if (clkPin) {
    lines.push(`FREQUENCY PORT "${sanitizeVerilogIdentifier(clkPin.signalName, 'clk')}" ${board.oscFreqMhz.toFixed(1)} MHZ;`);
    lines.push(``);
  }

  const seenSignals = new Set<string>();
  for (const pin of project.pins) {
    const sig = sanitizeVerilogIdentifier(pin.signalName, 'pin');
    if (seenSignals.has(sig)) continue;
    seenSignals.add(sig);

    const pullClause = pin.pullMode !== 'NONE' ? ` PULLMODE=${pin.pullMode}` : '';
    const comment = pin.isHub75
      ? ` # ${pin.connector || 'HUB75'} (${project.hub75BufferBypassed ? '74HC245 Bypassed' : '74HC245 Buffered Output-Only'})`
      : pin.connector
      ? ` # ${pin.connector} - ${pin.bufferType}`
      : '';
    lines.push(`LOCATE COMP "${sig}" SITE "${pin.physicalPin.toUpperCase()}";${comment}`);
    lines.push(`IOBUF PORT "${sig}" IO_TYPE=${pin.ioStandard}${pullClause};`);
  }

  return lines.join('\n');
}

function findMatchingPin(
  pins: PinAssignment[],
  preferredNames: string[],
  direction?: PinAssignment['direction']
): PinAssignment | undefined {
  for (const name of preferredNames) {
    const exact = pins.find(
      (p) =>
        p.signalName.toLowerCase() === name.toLowerCase() &&
        (!direction || p.direction === direction || p.direction === 'INOUT')
    );
    if (exact) return exact;
  }
  return undefined;
}

function resolveConnectorAssignments(
  node: CanvasNode,
  portId: string,
  netName: string,
  pins: PinAssignment[],
  drivenTopOutputs: Set<string>
): string[] {
  const stmts: string[] = [];
  const bid = node.blockId;

  if (bid === 'board_colorlight_5a75e') {
    if (portId === 'clk_25m') {
      const p = findMatchingPin(pins, ['clk_25m', 'clk', 'osc_clk'], 'INPUT');
      stmts.push(`  assign ${netName} = ${p ? sanitizeVerilogIdentifier(p.signalName) : "1'b0"};`);
    } else if (portId === 'rst_n') {
      const p = findMatchingPin(pins, ['rst_n', 'key1', 'reset_n'], 'INPUT');
      stmts.push(`  assign ${netName} = ${p ? sanitizeVerilogIdentifier(p.signalName) : "1'b1"};`);
    }
    return stmts;
  }

  if (bid === 'j19_inputs') {
    if (portId === 'uart_rx_pin') {
      const p = findMatchingPin(pins, ['uart_rx', 'rx'], 'INPUT');
      stmts.push(`  assign ${netName} = ${p ? sanitizeVerilogIdentifier(p.signalName) : "1'b1"};`);
    } else if (portId === 'key1_pin') {
      const p = findMatchingPin(pins, ['rst_n', 'key1'], 'INPUT');
      stmts.push(`  assign ${netName} = ${p ? sanitizeVerilogIdentifier(p.signalName) : "1'b1"};`);
    }
    return stmts;
  }

  if (bid === 'j20_outputs') {
    if (portId === 'led_in') {
      const p = findMatchingPin(pins, ['led_status', 'led1', 'led'], 'OUTPUT');
      if (p) {
        const sig = sanitizeVerilogIdentifier(p.signalName);
        drivenTopOutputs.add(sig);
        stmts.push(`  assign ${sig} = ${netName};`);
      }
    } else if (portId === 'uart_tx_in') {
      const p = findMatchingPin(pins, ['uart_tx', 'tx'], 'OUTPUT');
      if (p) {
        const sig = sanitizeVerilogIdentifier(p.signalName);
        drivenTopOutputs.add(sig);
        stmts.push(`  assign ${sig} = ${netName};`);
      }
    }
    return stmts;
  }

  if (bid === 'hub75_j1_output') {
    const rgbPinOrder = ['hub75_r0', 'hub75_g0', 'hub75_b0', 'hub75_r1', 'hub75_g1', 'hub75_b1'];
    const syncPinOrder = ['hub75_a', 'hub75_clk', 'hub75_lat', 'hub75_oe'];
    const slice = parsePortSliceId(portId);
    const targetOrder =
      slice.baseId === 'hub75_rgb'
        ? rgbPinOrder
        : slice.baseId === 'hub75_sync'
        ? syncPinOrder
        : null;

    if (targetOrder) {
      if (!slice.isSlice) {
        targetOrder.forEach((pinName, bitIdx) => {
          const p = findMatchingPin(pins, [pinName], 'OUTPUT');
          if (p) {
            const sig = sanitizeVerilogIdentifier(p.signalName);
            drivenTopOutputs.add(sig);
            stmts.push(`  assign ${sig} = ${netName}[${bitIdx}];`);
          }
        });
      } else {
        for (let bitIdx = slice.lsb; bitIdx <= slice.msb; bitIdx++) {
          const pinName = targetOrder[bitIdx];
          if (!pinName) continue;
          const p = findMatchingPin(pins, [pinName], 'OUTPUT');
          if (p) {
            const sig = sanitizeVerilogIdentifier(p.signalName);
            drivenTopOutputs.add(sig);
            const rhs = slice.width === 1 ? netName : `${netName}[${bitIdx - slice.lsb}]`;
            stmts.push(`  assign ${sig} = ${rhs};`);
          }
        }
      }
    }
    return stmts;
  }

  if (bid === 'ice_input_pin') {
    const rawSignals = String(node.parameterValues?.SIGNALS || node.parameterValues?.SIGNAL || node.instanceName);
    const sigList = rawSignals
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => sanitizeVerilogIdentifier(s, 'in'));
    if (sigList.length > 1) {
      stmts.push(`  assign ${netName} = {${sigList.slice().reverse().join(', ')}};`);
    } else if (sigList.length === 1) {
      stmts.push(`  assign ${netName} = ${sigList[0]};`);
    }
    return stmts;
  }

  if (bid === 'ice_output_pin') {
    const rawSignals = String(node.parameterValues?.SIGNALS || node.parameterValues?.SIGNAL || node.instanceName);
    const sigList = rawSignals
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => sanitizeVerilogIdentifier(s, 'out'));
    for (const s of sigList) drivenTopOutputs.add(s);
    if (sigList.length > 1) {
      stmts.push(`  assign {${sigList.slice().reverse().join(', ')}} = ${netName};`);
    } else if (sigList.length === 1) {
      stmts.push(`  assign ${sigList[0]} = ${netName};`);
    }
    return stmts;
  }

  if (bid === 'ice_constant') {
    const rawVal = String(node.parameterValues?.VALUE ?? '0').trim() || '0';
    const expr = /^(\d+'[bdho][0-9a-fA-F_xXzZ]+|-?\d+)$/.test(rawVal)
      ? rawVal
      : `"${rawVal.replace(/"/g, '')}"`;
    stmts.push(`  assign ${netName} = ${expr};`);
    return stmts;
  }

  return stmts;
}

export interface GeneratedModuleUnit {
  nodeId: string;
  moduleName: string;
  filename: string;
  verilogCode: string;
  declaredParams: Set<string>;
}

export function resolveNodeModules(
  project: FpgaProject,
  customBlocks?: IpBlockDefinition[]
): Map<string, GeneratedModuleUnit> {
  const result = new Map<string, GeneratedModuleUnit>();
  const baseModuleCount = new Map<string, number>();

  for (const node of project.nodes) {
    if (CONNECTOR_BLOCK_IDS.has(node.blockId)) continue;
    const def = getIpBlock(node.blockId, customBlocks);
    if (!def) continue;
    const raw = sanitizeVerilogModuleSource(node.customVerilog || def.verilogModule, 'ip');
    const parsed = parseVerilogModule(raw);
    const modName = sanitizeVerilogIdentifier(parsed.moduleName || def.id, 'ip');
    baseModuleCount.set(modName, (baseModuleCount.get(modName) || 0) + 1);
  }

  const emittedNameTracker = new Map<string, string>();
  for (const node of project.nodes) {
    if (CONNECTOR_BLOCK_IDS.has(node.blockId)) continue;
    const def = getIpBlock(node.blockId, customBlocks);
    if (!def) continue;

    const raw = sanitizeVerilogModuleSource(node.customVerilog || def.verilogModule, 'ip');
    const parsed = parseVerilogModule(raw);
    const rawModName = parsed.moduleName || def.id;
    const baseModName = sanitizeVerilogIdentifier(rawModName, 'ip');
    const isCustomized = Boolean(node.customVerilog && node.customVerilog.trim() !== def.verilogModule.trim());
    const hasSiblings = (baseModuleCount.get(baseModName) || 0) > 1;

    let finalModName = baseModName;
    let finalCode = baseModName !== rawModName ? rewriteVerilogModuleName(raw, finalModName) : raw;

    // Avoid duplicate module name collision if customized instance coexists with other instances
    const existingCode = emittedNameTracker.get(finalModName);
    if ((isCustomized && hasSiblings) || (existingCode !== undefined && existingCode !== finalCode)) {
      finalModName = sanitizeVerilogIdentifier(`${baseModName}_${node.instanceName}`, 'ip');
      finalCode = rewriteVerilogModuleName(finalCode, finalModName);
    }
    finalCode = translateIce40PrimitivesForEcp5(sanitizeVerilogZeroWidthLiterals(finalCode)).code;
    emittedNameTracker.set(finalModName, finalCode);

    const declaredParams = new Set(parsed.parameters.map((p) => p.name));
    result.set(node.id, {
      nodeId: node.id,
      moduleName: finalModName,
      filename: `ip/${finalModName}.v`,
      verilogCode: finalCode,
      declaredParams,
    });
  }

  return result;
}

export function generateTopVerilog(
  project: FpgaProject,
  customBlocks?: IpBlockDefinition[]
): string {
  const uniquePins: PinAssignment[] = [];
  const seenPinSignals = new Set<string>();
  for (const pin of project.pins) {
    const sig = sanitizeVerilogIdentifier(pin.signalName, 'pin');
    if (seenPinSignals.has(sig)) continue;
    seenPinSignals.add(sig);
    uniquePins.push({ ...pin, signalName: sig });
  }

  const topPorts = uniquePins.map((pin) => {
    const dir =
      pin.direction === 'INPUT'
        ? 'input  wire'
        : pin.direction === 'OUTPUT'
        ? 'output wire'
        : 'inout  wire';
    return `  ${dir} ${pin.signalName}`;
  });

  // 1-to-Many fanout-safe net map: one canonical wire per driven source port
  // Also collect constant-to-parameter wires and sub-bus slice connections cleanly
  const sourceNetMap = new Map<string, { netName: string; width: number }>();
  const targetNetMap = new Map<string, string>();
  const targetSliceMap = new Map<string, Array<{ msb: number; lsb: number; expr: string }>>();
  const connectorSliceWires = new Map<string, Array<{ portId: string; expr: string }>>();
  const paramWireOverrides = new Map<string, string>(); // key `${nodeId}:${paramName}` -> value literal
  const wireDecls: string[] = [];

  const resolvedModules = resolveNodeModules(project, customBlocks);

  project.wires.forEach((w) => {
    const srcNode = project.nodes.find((n) => n.id === w.sourceNodeId);
    const tgtNode = project.nodes.find((n) => n.id === w.targetNodeId);
    const tgtMod = tgtNode ? resolvedModules.get(tgtNode.id) : undefined;
    const tgtDef = tgtNode ? getIpBlock(tgtNode.blockId, customBlocks) : undefined;
    const tgtParsed = tgtMod ? parseVerilogModule(tgtMod.verilogCode) : null;
    const tgtActivePorts = tgtNode?.portsOverride?.length
      ? tgtNode.portsOverride
      : tgtParsed?.ports.length
      ? tgtParsed.ports
      : tgtDef?.ports || [];

    // Check if target port is a Verilog module parameter (e.g. Icestudio constant wired to param port)
    const tgtBaseId = parsePortSliceId(w.targetPortId).baseId;
    const targetIsParam = Boolean(tgtMod && tgtMod.declaredParams.has(tgtBaseId));
    if (targetIsParam && srcNode?.blockId === 'ice_constant') {
      paramWireOverrides.set(
        `${w.targetNodeId}:${tgtBaseId}`,
        String(srcNode.parameterValues?.VALUE ?? '0').trim() || '0'
      );
      return;
    }

    const srcDef = srcNode ? getIpBlock(srcNode.blockId, customBlocks) : undefined;
    const srcParsed = srcNode && srcDef && !CONNECTOR_BLOCK_IDS.has(srcDef.id)
      ? parseVerilogModule(srcNode.customVerilog || srcDef.verilogModule)
      : null;
    const srcPorts = srcNode?.portsOverride?.length
      ? srcNode.portsOverride
      : srcParsed?.ports.length
      ? srcParsed.ports
      : srcDef?.ports || [];
    const resolvedSrc = resolvePortWithSlice(srcPorts, w.sourcePortId);
    const srcBaseId = resolvedSrc?.basePort.id || parsePortSliceId(w.sourcePortId).baseId;
    const srcSlice = resolvedSrc?.slice || parsePortSliceId(w.sourcePortId);

    const srcKey = `${w.sourceNodeId}:${srcBaseId}`;
    let entry = sourceNetMap.get(srcKey);
    if (!entry) {
      const width = resolvedSrc?.basePort.width ?? 1;
      const instSlug = sanitizeVerilogIdentifier(
        srcNode?.instanceName.toLowerCase() || 'src',
        'n'
      );
      const portSlug = sanitizeVerilogIdentifier(srcBaseId.toLowerCase(), 'p');
      const netName = `net_${instSlug}_${portSlug}`;
      entry = { netName, width };
      sourceNetMap.set(srcKey, entry);
      const range = width > 1 ? `[${width - 1}:0] ` : '';
      wireDecls.push(`  wire ${range}${netName};`);
    }

    const srcExpr = srcSlice.isSlice
      ? srcSlice.width === 1
        ? `${entry.netName}[${srcSlice.lsb}]`
        : `${entry.netName}[${srcSlice.msb}:${srcSlice.lsb}]`
      : entry.netName;

    const resolvedTgt = resolvePortWithSlice(tgtActivePorts, w.targetPortId);
    const tgtSlice = resolvedTgt?.slice || parsePortSliceId(w.targetPortId);
    if (tgtSlice.isSlice) {
      if (tgtNode && CONNECTOR_BLOCK_IDS.has(tgtNode.blockId)) {
        const list = connectorSliceWires.get(tgtNode.id) || [];
        list.push({ portId: w.targetPortId, expr: srcExpr });
        connectorSliceWires.set(tgtNode.id, list);
      } else {
        const tKey = `${w.targetNodeId}:${tgtSlice.baseId}`;
        const list = targetSliceMap.get(tKey) || [];
        list.push({ msb: tgtSlice.msb, lsb: tgtSlice.lsb, expr: srcExpr });
        targetSliceMap.set(tKey, list);
      }
    } else {
      targetNetMap.set(`${w.targetNodeId}:${w.targetPortId}`, srcExpr);
    }
  });

  // Also ensure connector input ports wired from logic declare nets cleanly if not already declared
  const preAssigns: string[] = [];
  const postAssigns: string[] = [];
  const drivenTopOutputs = new Set<string>();

  for (const node of project.nodes) {
    if (!CONNECTOR_BLOCK_IDS.has(node.blockId)) continue;
    const def = getIpBlock(node.blockId, customBlocks);
    if (!def) continue;
    const effPorts = node.portsOverride?.length ? node.portsOverride : def.ports;

    for (const port of effPorts) {
      if (port.direction === 'output') {
        const netEntry = sourceNetMap.get(`${node.id}:${port.id}`);
        if (netEntry) {
          preAssigns.push(
            ...resolveConnectorAssignments(
              node,
              port.id,
              netEntry.netName,
              uniquePins,
              drivenTopOutputs
            )
          );
        }
      } else {
        const netName = targetNetMap.get(`${node.id}:${port.id}`);
        if (netName) {
          postAssigns.push(
            ...resolveConnectorAssignments(
              node,
              port.id,
              netName,
              uniquePins,
              drivenTopOutputs
            )
          );
        }
      }
    }

    const sliceWires = connectorSliceWires.get(node.id) || [];
    for (const sw of sliceWires) {
      postAssigns.push(
        ...resolveConnectorAssignments(
          node,
          sw.portId,
          sw.expr,
          uniquePins,
          drivenTopOutputs
        )
      );
    }
  }

  // Tie any remaining undriven top-level output pins cleanly to 1'b0 so nextpnr-ecp5 never rejects unconstrained/undriven pads
  for (const pin of uniquePins) {
    if (pin.direction === 'OUTPUT' && !drivenTopOutputs.has(pin.signalName)) {
      postAssigns.push(`  assign ${pin.signalName} = 1'b0; // Unwired output default`);
    }
  }

  const instantiations: string[] = [];

  for (const node of project.nodes) {
    const def = getIpBlock(node.blockId, customBlocks);
    if (!def) continue;

    if (CONNECTOR_BLOCK_IDS.has(def.id)) {
      if (def.id === 'basic_info') {
        const noteLines = String(node.parameterValues?.INFO || '')
          .replace(/\r?\n/g, '\n')
          .split('\n')
          .map((l) => l.trimEnd())
          .filter((l) => l.length > 0);
        if (noteLines.length > 0) {
          instantiations.push(`  // Note (${node.instanceName}): ${noteLines[0]}`);
          for (let i = 1; i < noteLines.length; i++) {
            instantiations.push(`  //   ${noteLines[i]}`);
          }
        }
      } else {
        instantiations.push(`  // Physical I/O Mapping: ${node.titleOverride || def.title} (${node.instanceName})`);
      }
      continue;
    }

    const modUnit = resolvedModules.get(node.id);
    if (!modUnit) continue;

    const parsed = parseVerilogModule(modUnit.verilogCode);
    const validParsedPortIds = new Set(parsed.ports.map((p) => p.id));
    const rawCandidatePorts = node.portsOverride?.length
      ? node.portsOverride
      : parsed.ports.length > 0
      ? parsed.ports
      : def.ports;
    const seenInstPorts = new Set<string>();
    const filteredPorts = rawCandidatePorts.filter((p) => {
      if (modUnit.declaredParams.has(p.id)) return false;
      if (parsed.ports.length > 0 && !validParsedPortIds.has(p.id)) return false;
      if (seenInstPorts.has(p.id)) return false;
      seenInstPorts.add(p.id);
      return true;
    });
    const activePorts = filteredPorts.length > 0 ? filteredPorts : parsed.ports;

    const mergedParamObj: Record<string, string | number | boolean> = { ...(node.parameterValues || {}) };
    for (const paramName of modUnit.declaredParams) {
      const overrideVal = paramWireOverrides.get(`${node.id}:${paramName}`);
      if (overrideVal !== undefined) mergedParamObj[paramName] = overrideVal;
    }

    const params = Object.entries(mergedParamObj)
      .filter(([k, v]) => modUnit.declaredParams.has(k) && v !== undefined)
      .filter(([k, v]) => !(k === 'INIT_FILE' && v === ''))
      .map(([k, v]) => {
        if (typeof v === 'boolean') return `    .${k}(${v ? '1' : '0'})`;
        if (typeof v === 'number' || /^-?\d+$/.test(String(v).trim())) return `    .${k}(${String(v).trim()})`;
        if (String(v).includes("'")) return `    .${k}(${v})`;
        return `    .${k}("${v}")`;
      });

    const instName = sanitizeVerilogIdentifier(node.instanceName.toLowerCase(), 'u');
    const paramBlock = params.length > 0 ? ` #(\n${params.join(',\n')}\n  )` : '';
    const portConns = activePorts.map((p) => {
      if (p.direction === 'output') {
        const driven = sourceNetMap.get(`${node.id}:${p.id}`)?.netName;
        return `    .${p.id}(${driven || ''})`;
      }
      if (p.direction === 'inout') {
        const bidir =
          sourceNetMap.get(`${node.id}:${p.id}`)?.netName ||
          targetNetMap.get(`${node.id}:${p.id}`);
        return `    .${p.id}(${bidir || ''})`;
      }
      const connectedNet = targetNetMap.get(`${node.id}:${p.id}`);
      if (connectedNet) return `    .${p.id}(${connectedNet})`;

      const slices = targetSliceMap.get(`${node.id}:${p.id}`);
      if (slices && slices.length > 0) {
        const busWire = `net_in_${instName}_${sanitizeVerilogIdentifier(p.id.toLowerCase(), 'p')}`;
        const range = p.width > 1 ? `[${p.width - 1}:0] ` : '';
        wireDecls.push(`  wire ${range}${busWire};`);

        const covered = new Uint8Array(p.width);
        for (const s of slices) {
          const sliceSel = s.msb === s.lsb ? `[${s.lsb}]` : `[${s.msb}:${s.lsb}]`;
          preAssigns.push(`  assign ${busWire}${sliceSel} = ${s.expr};`);
          for (let b = s.lsb; b <= s.msb && b < p.width; b++) {
            covered[b] = 1;
          }
        }
        // Tie any remaining undriven bits of the sliced bus to 0
        let b = 0;
        while (b < p.width) {
          if (covered[b]) {
            b++;
            continue;
          }
          const lo = b;
          while (b + 1 < p.width && !covered[b + 1]) b++;
          const hi = b;
          const w = hi - lo + 1;
          const sel = hi === lo ? `[${lo}]` : `[${hi}:${lo}]`;
          preAssigns.push(`  assign ${busWire}${sel} = ${w}'d0;`);
          b++;
        }
        return `    .${p.id}(${busWire})`;
      }

      // Tie unconnected active-low reset high so modules don't lock in reset
      const isActiveLowReset =
        p.width === 1 &&
        (p.id.toLowerCase() === 'rst_n' ||
          p.id.toLowerCase() === 'resetn' ||
          p.id.toLowerCase().endsWith('_rst_n'));
      const defaultTie = isActiveLowReset ? "1'b1" : `${p.width}'d0`;
      return `    .${p.id}(${defaultTie})`;
    });

    instantiations.push(
      `  ${modUnit.moduleName}${paramBlock} ${instName} (\n${portConns.join(',\n')}\n  );`
    );
  }

  return `// ============================================================================
// MY FPGA STUDIO Generated Top-Level RTL
// Project : ${project.name}
// Target  : Lattice ECP5-25F (${COLORLIGHT_BOARDS[project.boardRevision].label})
// ============================================================================
\`default_nettype none

module top (
${topPorts.join(',\n')}
);

${wireDecls.length > 0 ? wireDecls.join('\n') + '\n' : ''}${
    preAssigns.length > 0 ? '  // Physical Input Pin Bridges\n' + preAssigns.join('\n') + '\n\n' : ''
  }${instantiations.join('\n\n')}${
    postAssigns.length > 0 ? '\n\n  // Physical Output Pin Bridges\n' + postAssigns.join('\n') : ''
  }

endmodule
\`default_nettype wire
`;
}

export function generateMakefile(project: FpgaProject): string {
  const stem = project.name.replace(/\.ice$/i, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const board = COLORLIGHT_BOARDS[project.boardRevision];
  return `# MY FPGA STUDIO Open-Source FPGA Toolchain Makefile
# Target: ${board.label} (${board.fpgaPart})

PROJ      = ${stem}
LPF       = colorlight_5a75e.lpf
FREQ_MHZ  = ${project.buildReport.targetFreqMhz || 50}
VERILOGS  = top.v $(wildcard ip/*.v)

all: $(PROJ).bit

$(PROJ).json: $(VERILOGS)
\tyosys -p "read_verilog $(VERILOGS); synth_ecp5 -top top -json $@"

$(PROJ).config: $(PROJ).json $(LPF)
\tnextpnr-ecp5 --25k --package ${board.package} --speed ${board.speedGrade} \\
\t  --json $(PROJ).json --lpf $(LPF) --textcfg $@ --freq $(FREQ_MHZ)

$(PROJ).bit: $(PROJ).config
\tecppack --compress --freq 62.0 $< $@

flash: $(PROJ).bit
\topenFPGALoader -b colorlight-5a-75e $<

flash-persist: $(PROJ).bit
\topenFPGALoader -b colorlight-5a-75e -f $<

clean:
\trm -f $(PROJ).json $(PROJ).config $(PROJ).bit
`;
}

export function buildProjectSourceBundle(
  project: FpgaProject,
  customBlocks?: IpBlockDefinition[]
): Record<string, string> {
  const files: Record<string, string> = {
    'top.v': generateTopVerilog(project, customBlocks),
    'colorlight_5a75e.lpf': generateLpfContent(project),
    Makefile: generateMakefile(project),
  };

  const resolvedModules = resolveNodeModules(project, customBlocks);
  const resolvedUnits = Array.from(resolvedModules.values());
  const emittedModuleNames = new Set<string>();
  const moduleBlockRegex = /(?:^|\n)(\s*module\s+([a-zA-Z_][a-zA-Z0-9_$]*)[\s\S]*?\bendmodule\b)/g;

  const parsedUnits = resolvedUnits.map((unit) => {
    const parsedBlocks: Array<{ modName: string; blockText: string }> = [];
    let match: RegExpExecArray | null;
    moduleBlockRegex.lastIndex = 0;
    while ((match = moduleBlockRegex.exec(unit.verilogCode)) !== null) {
      parsedBlocks.push({
        modName: match[2],
        blockText: match[1].trim(),
      });
    }
    return {
      unit,
      matchedAny: parsedBlocks.length > 0,
      parsedBlocks,
      keptBlocks: [] as string[],
    };
  });

  // Pass 1: let each unit claim its own primary module so top-level blocks
  // stay in their canonical ip/<moduleName>.v file (e.g. ip/tff_verilog.v).
  for (const entry of parsedUnits) {
    for (const blk of entry.parsedBlocks) {
      if (blk.modName === entry.unit.moduleName && !emittedModuleNames.has(blk.modName)) {
        emittedModuleNames.add(blk.modName);
        entry.keptBlocks.push(blk.blockText);
      }
    }
  }

  // Pass 2: emit each remaining unique submodule only once across all ip/*.v files.
  for (const entry of parsedUnits) {
    for (const blk of entry.parsedBlocks) {
      if (!emittedModuleNames.has(blk.modName)) {
        emittedModuleNames.add(blk.modName);
        entry.keptBlocks.push(blk.blockText);
      }
    }
  }

  for (const entry of parsedUnits) {
    if (entry.matchedAny) {
      if (entry.keptBlocks.length > 0) {
        files[entry.unit.filename] = entry.keptBlocks.join('\n\n');
      }
      // If every module in this unit was already emitted elsewhere, skip writing
      // the file entirely so Yosys never fails with "Re-definition of module".
    } else if (entry.unit.verilogCode.trim()) {
      files[entry.unit.filename] = entry.unit.verilogCode;
    }
  }

  for (const node of project.nodes) {
    if (node.memInitData && node.parameterValues.INIT_FILE) {
      const memFile = String(node.parameterValues.INIT_FILE).replace(/[^a-zA-Z0-9._-]/g, '_');
      if (memFile) files[memFile] = node.memInitData;
    }
  }

  return files;
}

export function exportProjectToIceJson(
  project: FpgaProject,
  customBlocks?: IpBlockDefinition[]
): IceProjectJson {
  return {
    version: '1.2',
    package: {
      name: project.name.replace(/\.ice$/i, ''),
      version: '1.0.0',
      description: project.description,
      author: 'MY FPGA STUDIO',
    },
    design: {
      board: `colorlight-5a-75e-${project.boardRevision}`,
      graph: {
        blocks: project.nodes.map((node) => {
          if (node.blockId === 'basic_info') {
            return {
              id: node.id,
              type: 'basic.info',
              position: { x: node.x, y: node.y },
              size: { width: node.width || 360, height: node.height || 200 },
              data: {
                info: String(node.parameterValues?.INFO || ''),
                readonly: true,
              },
            };
          }
          return {
            id: node.id,
            type: `ecp5.${node.blockId}`,
            position: { x: node.x, y: node.y },
            size: { width: 296, height: 140 },
            data: {
              name: node.instanceName,
              code: node.customVerilog || getIpBlock(node.blockId, customBlocks)?.verilogModule || '',
              params: Object.entries(node.parameterValues).map(([name, value]) => ({
                name,
                value: String(value),
              })),
            },
          };
        }),
        wires: project.wires.map((w) => ({
          source: { block: w.sourceNodeId, port: w.sourcePortId },
          target: { block: w.targetNodeId, port: w.targetPortId },
        })),
      },
    },
    ecp5_extensions: {
      boardRevision: project.boardRevision,
      pins: project.pins,
      pllConfig: project.pllConfig,
    },
  };
}

export async function downloadProjectZip(
  project: FpgaProject,
  customBlocks?: IpBlockDefinition[]
): Promise<void> {
  const zip = new JSZip();
  const bundle = buildProjectSourceBundle(project, customBlocks);
  for (const [relPath, content] of Object.entries(bundle)) {
    zip.file(relPath, content);
  }
  zip.file(
    project.filename.endsWith('.ice') ? project.filename : `${project.filename}.ice`,
    JSON.stringify(exportProjectToIceJson(project, customBlocks), null, 2)
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.name.replace(/\.ice$/i, '')}_ecp5_bundle.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
