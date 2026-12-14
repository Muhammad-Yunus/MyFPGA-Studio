import { BlockCategory, BlockColorTheme, IpBlockDefinition } from '../types/fpga';
import { parseVerilogModule, sanitizeVerilogIdentifier } from '../utils/verilogParser';

export function buildCustomIpFromVerilog(options: {
  id?: string;
  title?: string;
  subtitle?: string;
  description?: string;
  category?: BlockCategory;
  colorTheme?: BlockColorTheme;
  symbolKey?: string;
  estimatedLuts?: number;
  verilogModule: string;
}): IpBlockDefinition {
  const parsed = parseVerilogModule(options.verilogModule);
  if (parsed.errors.length > 0 || !parsed.moduleName) {
    throw new Error(parsed.errors[0] || 'Invalid Verilog-2001 module definition.');
  }
  const cleanId = options.id || sanitizeVerilogIdentifier(parsed.moduleName, 'custom_ip');
  return {
    id: cleanId,
    name: parsed.moduleName,
    title: options.title?.trim() || parsed.moduleName,
    subtitle: options.subtitle?.trim() || `Custom IP (${parsed.ports.length} ports)`,
    category: options.category || 'display-io',
    colorTheme: options.colorTheme || 'teal',
    symbolKey: options.symbolKey || 'chip_logic',
    description:
      options.description?.trim() || `Custom synthesizable Verilog-2001 module '${parsed.moduleName}'.`,
    ports: parsed.ports,
    parameters: parsed.parameters,
    resources: {
      luts: Math.max(0, Number(options.estimatedLuts) || 16),
      ebrs: 0,
      plls: 0,
      dsps: 0,
    },
    verilogModule: options.verilogModule,
    isCustom: true,
  };
}
