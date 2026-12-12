import { PllConfig } from '../types/fpga';

export interface SolvedPllOutput {
  id: 'CLKOP' | 'CLKOS' | 'CLKOS2' | 'CLKOS3';
  enabled: boolean;
  targetFreqMhz: number;
  actualFreqMhz: number;
  divider: number;
  phaseDeg: number;
  cphase: number;
  errorPct: number;
}

export interface PllSolution {
  valid: boolean;
  clkiDiv: number;
  clkfbDiv: number;
  vcoFreqMhz: number;
  vcoInRange: boolean;
  primaryErrorPct: number;
  outputs: SolvedPllOutput[];
  verilog: string;
  lpfHint: string;
}

/**
 * Lattice ECP5 EHXPLLL Hardware Constraints:
 * - PFD frequency: 3.125 MHz .. 400 MHz
 * - VCO frequency: 400 MHz .. 800 MHz
 * - Dividers: CLKI_DIV (1..128), CLKFB_DIV (1..128), CLKO*_DIV (1..128)
 */
export function solveEcp5Pll(config: PllConfig): PllSolution {
  const fin = Math.max(3.125, Math.min(400, config.clkinFreqMhz || 25));
  const primary = config.outputs.find((o) => o.id === 'CLKOP') || config.outputs[0];
  const fTarget = Math.max(3.125, Math.min(400, primary?.targetFreqMhz || 50));

  let bestClki = 1;
  let bestClkfb = 24;
  let bestClkopDiv = 12;
  let bestVco = 600;
  let bestErr = Infinity;

  for (let clki = 1; clki <= 8; clki++) {
    const pfd = fin / clki;
    if (pfd < 3.125 || pfd > 400) continue;

    for (let opDiv = 1; opDiv <= 128; opDiv++) {
      const idealVco = fTarget * opDiv;
      if (idealVco < 400 || idealVco > 800) continue;

      const fbDiv = Math.round(idealVco / pfd);
      if (fbDiv < 1 || fbDiv > 128) continue;

      const vco = pfd * fbDiv;
      if (vco < 400 || vco > 800) continue;

      const actual = vco / opDiv;
      const err = Math.abs(actual - fTarget) / fTarget;

      const score = err * 1000 + Math.abs(vco - 600) * 0.0001 + clki * 0.0001;
      if (score < bestErr) {
        bestErr = score;
        bestClki = clki;
        bestClkfb = fbDiv;
        bestClkopDiv = opDiv;
        bestVco = vco;
      }
    }
  }

  const solvedOutputs: SolvedPllOutput[] = config.outputs.map((out) => {
    if (out.id === 'CLKOP') {
      const actual = bestVco / bestClkopDiv;
      const errorPct = ((actual - out.targetFreqMhz) / out.targetFreqMhz) * 100;
      return {
        id: out.id,
        enabled: out.enabled,
        targetFreqMhz: out.targetFreqMhz,
        actualFreqMhz: Number(actual.toFixed(4)),
        divider: bestClkopDiv,
        phaseDeg: out.phaseDeg,
        cphase: Math.round((out.phaseDeg / 360) * bestClkopDiv),
        errorPct: Number(errorPct.toFixed(3)),
      };
    }
    const rawDiv = Math.max(1, Math.min(128, Math.round(bestVco / Math.max(1, out.targetFreqMhz))));
    const actual = bestVco / rawDiv;
    const errorPct = ((actual - out.targetFreqMhz) / out.targetFreqMhz) * 100;
    return {
      id: out.id,
      enabled: out.enabled,
      targetFreqMhz: out.targetFreqMhz,
      actualFreqMhz: Number(actual.toFixed(4)),
      divider: rawDiv,
      phaseDeg: out.phaseDeg,
      cphase: Math.round((out.phaseDeg / 360) * rawDiv),
      errorPct: Number(errorPct.toFixed(3)),
    };
  });

  const clkopOut = solvedOutputs[0];
  const clkosOut = solvedOutputs[1];
  const clkos2Out = solvedOutputs[2];
  const clkos3Out = solvedOutputs[3];

  const verilog = `module ecppll #(
  parameter integer CLKI_DIV   = ${bestClki},
  parameter integer CLKFB_DIV  = ${bestClkfb},
  parameter integer CLKOP_DIV  = ${bestClkopDiv},
  parameter integer CLKOS_DIV  = ${clkosOut?.divider || 24},
  parameter integer CLKOS2_DIV = ${clkos2Out?.divider || 6}
) (
  input  wire clki,    // ${fin.toFixed(1)} MHz (Pin ${config.clkinPin || 'P6'})
  input  wire rst_n,
  output wire clkop,   // Primary ${clkopOut.actualFreqMhz.toFixed(2)} MHz
  output wire clkos,   // Secondary ${(clkosOut?.actualFreqMhz || 25).toFixed(2)} MHz
  output wire clkos2,  // Output 2 (${(clkos2Out?.actualFreqMhz || 100).toFixed(2)} MHz)
  output wire locked
);
  (* FREQUENCY_PIN_CLKI="${fin.toFixed(6)}" *)
  (* FREQUENCY_PIN_CLKOP="${clkopOut.actualFreqMhz.toFixed(6)}" *)
  (* FREQUENCY_PIN_CLKOS="${(clkosOut?.actualFreqMhz || 25).toFixed(6)}" *)
  (* FREQUENCY_PIN_CLKOS2="${(clkos2Out?.actualFreqMhz || 100).toFixed(6)}" *)
  EHXPLLL #(
    .CLKI_DIV(CLKI_DIV),
    .CLKFB_DIV(CLKFB_DIV),
    .CLKOP_DIV(CLKOP_DIV),
    .CLKOP_ENABLE("${clkopOut.enabled ? 'ENABLED' : 'DISABLED'}"),
    .CLKOP_CPHASE(${clkopOut.cphase}),
    .CLKOS_DIV(CLKOS_DIV),
    .CLKOS_ENABLE("${clkosOut?.enabled ? 'ENABLED' : 'DISABLED'}"),
    .CLKOS_CPHASE(${clkosOut?.cphase || 0}),
    .CLKOS2_DIV(CLKOS2_DIV),
    .CLKOS2_ENABLE("${clkos2Out?.enabled ? 'ENABLED' : 'DISABLED'}"),
    .CLKOS2_CPHASE(${clkos2Out?.cphase || 0}),
    .CLKOS3_DIV(${clkos3Out?.divider || 48}),
    .CLKOS3_ENABLE("${clkos3Out?.enabled ? 'ENABLED' : 'DISABLED'}"),
    .FEEDBK_PATH("CLKOP")
  ) pll_inst (
    .CLKI(clki),
    .CLKFB(clkop),
    .RST(!rst_n),
    .STDBY(1'b0),
    .PHASESEL0(1'b0),
    .PHASESEL1(1'b0),
    .PHASEDIR(1'b1),
    .PHASESTEP(1'b1),
    .PHASELOADREG(1'b1),
    .PLLWAKESYNC(1'b0),
    .ENCLKOP(1'b0),
    .CLKOP(clkop),
    .CLKOS(clkos),
    .CLKOS2(clkos2),
    .LOCK(locked)
  );
endmodule`;

  const lpfHint = `LOCATE COMP "clk_25m" SITE "${config.clkinPin || 'P6'}";\nIOBUF PORT "clk_25m" IO_TYPE=LVCMOS33;\nFREQUENCY PORT "clk_25m" ${fin.toFixed(1)} MHZ;`;

  return {
    valid: bestVco >= 400 && bestVco <= 800,
    clkiDiv: bestClki,
    clkfbDiv: bestClkfb,
    vcoFreqMhz: Number(bestVco.toFixed(2)),
    vcoInRange: bestVco >= 400 && bestVco <= 800,
    primaryErrorPct: Math.abs(clkopOut.errorPct),
    outputs: solvedOutputs,
    verilog,
    lpfHint,
  };
}
