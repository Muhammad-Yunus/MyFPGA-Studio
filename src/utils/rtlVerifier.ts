import { COLORLIGHT_BOARDS } from '../data/boards';
import { getIpBlock } from '../data/ipCatalog';
import { FpgaProject, IpBlockDefinition, RtlDiagnostic } from '../types/fpga';
import { CONNECTOR_BLOCK_IDS, buildProjectSourceBundle } from './codeGenerators';
import { solveEcp5Pll } from './pllSolver';
import { resolvePortWithSlice } from './portSlice';
import { detectUnmappedIce40Primitives, parseVerilogModule } from './verilogParser';

export interface PreflightVerificationResult {
  passed: boolean;
  diagnostics: RtlDiagnostic[];
  yosysLines: string[];
  nextpnrLines: string[];
  estimatedLuts: number;
  estimatedEbrs: number;
  estimatedPlls: number;
  targetFreqMhz: number;
  generatedFiles: Record<string, string>;
}

export function verifyProjectPreflight(
  project: FpgaProject,
  customBlocks?: IpBlockDefinition[]
): PreflightVerificationResult {
  const diagnostics: RtlDiagnostic[] = [];
  const yosysLines: string[] = [];
  const nextpnrLines: string[] = [];

  const board = COLORLIGHT_BOARDS[project.boardRevision];
  const generatedFiles = buildProjectSourceBundle(project, customBlocks);

  let estimatedLuts = 0;
  let estimatedEbrs = 0;
  let estimatedPlls = 0;

  if (project.nodes.length === 0) {
    diagnostics.push({
      severity: 'error',
      source: 'Schematic',
      message: 'Canvas has no IP blocks. Add at least one RTL module before verification.',
    });
  }

  // 1. Validate every node's Verilog module syntax & parameter consistency
  for (const node of project.nodes) {
    const def = getIpBlock(node.blockId, customBlocks);
    if (!def) {
      diagnostics.push({
        severity: 'error',
        source: node.instanceName,
        message: `Block definition '${node.blockId}' not found in catalog or SQLite custom library.`,
      });
      continue;
    }

    estimatedLuts += def.resources.luts;
    estimatedEbrs += def.resources.ebrs;
    estimatedPlls += def.resources.plls;

    if (CONNECTOR_BLOCK_IDS.has(def.id)) continue;

    const verilog = node.customVerilog || def.verilogModule;
    const parsed = parseVerilogModule(verilog);
    for (const err of parsed.errors) {
      diagnostics.push({
        severity: 'error',
        source: `${node.instanceName} (${def.id}.v)`,
        message: err,
      });
    }
    for (const warn of parsed.warnings) {
      diagnostics.push({
        severity: 'warning',
        source: `${node.instanceName} (${def.id}.v)`,
        message: warn,
      });
    }

    // Check INIT_FILE requirement
    const initFile = node.parameterValues?.INIT_FILE;
    if (typeof initFile === 'string' && initFile.trim() !== '' && !node.memInitData) {
      diagnostics.push({
        severity: 'warning',
        source: node.instanceName,
        message: `INIT_FILE='${initFile}' is configured without attached .mem data; clear INIT_FILE or attach file.`,
      });
    }
  }

  // 1b. Verify generated RTL contains no unguarded iCE40-only primitives (e.g. SB_IO)
  // and no duplicate module declarations across .v files (which break Yosys read_verilog).
  const declaredModules = new Map<string, string[]>();
  const moduleDeclRegex = /(?:^|\n)\s*module\s+([a-zA-Z_][a-zA-Z0-9_$]*)\b/g;
  for (const [relPath, content] of Object.entries(generatedFiles)) {
    if (!relPath.endsWith('.v')) continue;
    const unmapped = detectUnmappedIce40Primitives(content);
    if (unmapped.length > 0) {
      diagnostics.push({
        severity: 'error',
        source: relPath,
        message: `Unsupported iCE40 primitive(s) for Lattice ECP5 synthesis: ${unmapped.join(', ')}. Replace with ECP5-compatible RTL or LPF constraints.`,
      });
    }
    moduleDeclRegex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = moduleDeclRegex.exec(content)) !== null) {
      const modName = m[1];
      const filesForMod = declaredModules.get(modName) || [];
      filesForMod.push(relPath);
      declaredModules.set(modName, filesForMod);
    }
  }
  for (const [modName, fileList] of declaredModules.entries()) {
    if (fileList.length > 1) {
      diagnostics.push({
        severity: 'error',
        source: fileList.join(', '),
        message: `Duplicate Verilog module definition '\\${modName}' found in multiple files: ${fileList.join(', ')}.`,
      });
    }
  }

  // 2. Validate schematic wires: port existence, direction, width, bit-level multi-driver checks
  const targetBitDrivers = new Map<string, string[]>();
  for (const w of project.wires) {
    const srcNode = project.nodes.find((n) => n.id === w.sourceNodeId);
    const tgtNode = project.nodes.find((n) => n.id === w.targetNodeId);
    if (!srcNode || !tgtNode) {
      diagnostics.push({
        severity: 'error',
        source: `Wire ${w.id}`,
        message: 'Wire references a missing source or target block.',
      });
      continue;
    }

    const srcDef = getIpBlock(srcNode.blockId, customBlocks);
    const tgtDef = getIpBlock(tgtNode.blockId, customBlocks);
    const srcParsed =
      srcDef && !CONNECTOR_BLOCK_IDS.has(srcDef.id)
        ? parseVerilogModule(srcNode.customVerilog || srcDef.verilogModule)
        : null;
    const tgtParsed =
      tgtDef && !CONNECTOR_BLOCK_IDS.has(tgtDef.id)
        ? parseVerilogModule(tgtNode.customVerilog || tgtDef.verilogModule)
        : null;

    const filterActivePorts = (ports: typeof srcDef extends undefined ? never : NonNullable<typeof srcDef>['ports'], parsed: typeof srcParsed) => {
      if (!parsed || parsed.ports.length === 0) {
        return ports.filter((p) => !parsed?.parameters.some((prm) => prm.name === p.id));
      }
      const validIds = new Set(parsed.ports.map((p) => p.id));
      const paramIds = new Set(parsed.parameters.map((p) => p.name));
      const filtered = ports.filter((p) => validIds.has(p.id) && !paramIds.has(p.id));
      return filtered.length > 0 ? filtered : parsed.ports;
    };

    const srcPorts = srcNode.portsOverride?.length
      ? filterActivePorts(srcNode.portsOverride, srcParsed)
      : srcParsed?.ports.length
      ? srcParsed.ports
      : srcDef?.ports || [];
    const tgtPorts = tgtNode.portsOverride?.length
      ? filterActivePorts(tgtNode.portsOverride, tgtParsed)
      : tgtParsed?.ports.length
      ? tgtParsed.ports
      : tgtDef?.ports || [];

    const resolvedSrc = resolvePortWithSlice(srcPorts, w.sourcePortId);
    const resolvedTgt = resolvePortWithSlice(tgtPorts, w.targetPortId);

    const tgtParam = tgtParsed?.parameters.find((p) => p.name === w.targetPortId);
    if (tgtParam && resolvedSrc && srcNode.blockId === 'ice_constant') {
      continue;
    }

    if (!resolvedSrc || !resolvedTgt) {
      diagnostics.push({
        severity: 'error',
        source: `${srcNode.instanceName} -> ${tgtNode.instanceName}`,
        message: `Missing port on wire (${w.sourcePortId} -> ${w.targetPortId}).`,
      });
      continue;
    }

    const srcPort = resolvedSrc.effectivePort;
    const tgtPort = resolvedTgt.effectivePort;

    if (srcPort.direction === 'input') {
      diagnostics.push({
        severity: 'error',
        source: `${srcNode.instanceName}.${srcPort.id}`,
        message: `Wire source '${srcPort.id}' is an input port and cannot drive '${tgtNode.instanceName}.${tgtPort.id}'.`,
      });
    }
    if (tgtPort.direction !== 'input' && tgtPort.direction !== 'inout') {
      diagnostics.push({
        severity: 'error',
        source: `${tgtNode.instanceName}.${tgtPort.id}`,
        message: `Wire target '${tgtPort.id}' is not an input or inout port.`,
      });
    }
    if (
      srcNode.blockId !== 'ice_constant' &&
      srcPort.width !== tgtPort.width &&
      (srcPort.width > 1 || tgtPort.width > 1)
    ) {
      diagnostics.push({
        severity: 'error',
        source: `${srcNode.instanceName}.${srcPort.id}`,
        message: `Bus width mismatch: ${srcPort.width}-bit output wired to ${tgtPort.width}-bit input.`,
      });
    }

    const lo = resolvedTgt.slice.lsb;
    const hi = resolvedTgt.slice.msb;
    for (let b = lo; b <= hi; b++) {
      const bitKey = `${tgtNode.id}:${resolvedTgt.basePort.id}[${b}]`;
      const drivers = targetBitDrivers.get(bitKey) || [];
      drivers.push(`${srcNode.instanceName}.${w.sourcePortId}`);
      targetBitDrivers.set(bitKey, drivers);
    }
  }

  const reportedContention = new Set<string>();
  for (const [bitKey, drivers] of targetBitDrivers.entries()) {
    if (drivers.length > 1) {
      const sig = `${bitKey}:${drivers.join(',')}`;
      if (reportedContention.has(sig)) continue;
      reportedContention.add(sig);
      diagnostics.push({
        severity: 'error',
        source: bitKey,
        message: `Multi-driver contention on input port: driven by ${drivers.join(', ')}.`,
      });
    }
  }

  // 3. Validate LPF pin constraints
  const pinSiteUsage = new Map<string, string>();
  const pinSigUsage = new Set<string>();
  const validPinRegex = /^[A-T](?:[1-9]|1[0-6])$/;

  if (project.pins.length === 0) {
    diagnostics.push({
      severity: 'error',
      source: 'LPF Pin Planner',
      message: 'No physical FPGA pins assigned in LPF.',
    });
  }

  for (const pin of project.pins) {
    const site = pin.physicalPin.trim().toUpperCase();
    const sig = pin.signalName.trim();
    if (!validPinRegex.test(site)) {
      diagnostics.push({
        severity: 'error',
        source: `Pin ${sig}`,
        message: `Invalid CABGA256 ball coordinate '${pin.physicalPin}' (expected A1..T16).`,
      });
    }
    if (pinSiteUsage.has(site)) {
      diagnostics.push({
        severity: 'error',
        source: `SITE ${site}`,
        message: `Duplicate physical pin assignment on '${site}' (${pinSiteUsage.get(site)} and ${sig}).`,
      });
    } else {
      pinSiteUsage.set(site, sig);
    }

    if (pinSigUsage.has(sig.toLowerCase())) {
      diagnostics.push({
        severity: 'error',
        source: `Signal ${sig}`,
        message: `Duplicate signal name '${sig}' in LPF constraints.`,
      });
    } else {
      pinSigUsage.add(sig.toLowerCase());
    }

    if (pin.isHub75 && !project.hub75BufferBypassed && pin.direction !== 'OUTPUT') {
      diagnostics.push({
        severity: 'error',
        source: `HUB75 ${sig}`,
        message: `74HC245 hardware guard violation: '${sig}' (${site}) cannot be ${pin.direction} unless bypassed.`,
      });
    }
  }

  // 4. Validate EHXPLLL hardware bounds
  const pllSolved = solveEcp5Pll(project.pllConfig);
  const targetFreqMhz = pllSolved.outputs[0]?.actualFreqMhz || project.buildReport.targetFreqMhz || 50;
  const rawClkin = project.pllConfig.clkinFreqMhz || 25;
  const primaryOut = project.pllConfig.outputs.find((o) => o.enabled);
  if (rawClkin < 3.125 || rawClkin > 400) {
    diagnostics.push({
      severity: 'error',
      source: 'EHXPLLL',
      message: `Input clock CLKI (${rawClkin} MHz) is outside Lattice ECP5 EHXPLLL limits (3.125–400 MHz).`,
    });
  }
  if (primaryOut && (primaryOut.targetFreqMhz < 3.125 || primaryOut.targetFreqMhz > 400)) {
    diagnostics.push({
      severity: 'error',
      source: 'EHXPLLL',
      message: `Requested output clock (${primaryOut.targetFreqMhz} MHz) is outside Lattice ECP5 limits (3.125–400 MHz).`,
    });
  }
  if (!pllSolved.vcoInRange) {
    diagnostics.push({
      severity: 'error',
      source: 'EHXPLLL',
      message: `Calculated VCO (${pllSolved.vcoFreqMhz.toFixed(1)} MHz) is outside Lattice ECP5 limits (400–800 MHz).`,
    });
  }

  // 5. Resource ceiling check on LFE5U-25F
  if (estimatedLuts > 24288) {
    diagnostics.push({
      severity: 'error',
      source: 'LFE5U-25F',
      message: `Catalog footprint (${estimatedLuts} LUTs) exceeds 24,288 LUT4 capacity on ECP5-25F.`,
    });
  }
  if (estimatedEbrs > 56) {
    diagnostics.push({
      severity: 'error',
      source: 'LFE5U-25F',
      message: `Catalog footprint (${estimatedEbrs} EBRs) exceeds 56 DP16KD blocks on ECP5-25F.`,
    });
  }
  if (estimatedPlls > 2) {
    diagnostics.push({
      severity: 'error',
      source: 'LFE5U-25F',
      message: `Catalog footprint (${estimatedPlls} PLLs) exceeds 2 EHXPLLL primitives on ECP5-25F.`,
    });
  }

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const passed = errorCount === 0;

  yosysLines.push(
    `[PRE-FLIGHT] Static Verilog-2001 & Structural Netlist Check (Browser Pre-Flight — NOT Yosys binary)`,
    `[PRE-FLIGHT] Generated top.v (${generatedFiles['top.v'].split('\n').length} lines) + ${
      Object.keys(generatedFiles).filter((k) => k.startsWith('ip/')).length
    } IP module files.`,
    `[PRE-FLIGHT] Checked ${project.nodes.length} schematic blocks and ${project.wires.length} interconnect nets.`,
    `[PRE-FLIGHT] Catalog estimate: ~${estimatedLuts} LUT4, ${estimatedEbrs} DP16KD, ${estimatedPlls} EHXPLLL (measured numbers require real Yosys/nextpnr via Local Bridge).`
  );

  for (const d of diagnostics) {
    yosysLines.push(`[${d.severity.toUpperCase()}] ${d.source}: ${d.message}`);
  }

  nextpnrLines.push(
    `[PRE-FLIGHT] LPF & Hardware Constraint Check for ${board.label} (${board.fpgaPart})`,
    `[PRE-FLIGHT] Validated ${project.pins.length} pin sites in colorlight_5a75e.lpf.`,
    `[PRE-FLIGHT] EHXPLLL VCO ${pllSolved.vcoFreqMhz.toFixed(1)} MHz (${pllSolved.vcoInRange ? 'IN RANGE 400-800 MHz' : 'OUT OF RANGE'}) -> ${targetFreqMhz.toFixed(2)} MHz.`,
    passed
      ? `[PRE-FLIGHT] PASS (${warnCount} warnings). Connect Local Bridge (ws://127.0.0.1:8765) to run real yosys + nextpnr-ecp5 + ecppack.`
      : `[PRE-FLIGHT] FAILED with ${errorCount} error(s) and ${warnCount} warning(s). Fix diagnostics before running synthesis.`
  );

  return {
    passed,
    diagnostics,
    yosysLines,
    nextpnrLines,
    estimatedLuts,
    estimatedEbrs,
    estimatedPlls,
    targetFreqMhz,
    generatedFiles,
  };
}
