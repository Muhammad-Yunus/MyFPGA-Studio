import React from 'react';

interface HardwareSymbolProps {
  symbolKey: string;
  stroke?: string;
  className?: string;
}

/**
 * Custom crisp SVG IEEE / FPGA hardware schematic symbols matching the MY FPGA STUDIO visual language.
 */
export const HardwareSymbol: React.FC<HardwareSymbolProps> = ({
  symbolKey,
  stroke = 'currentColor',
  className = 'w-11 h-11',
}) => {
  const s = stroke;
  switch (symbolKey) {
    case 'board_pcb':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="6" y="8" width="36" height="32" rx="3" stroke={s} strokeWidth="2" />
          <rect x="17" y="17" width="14" height="14" rx="1.5" stroke={s} strokeWidth="1.8" />
          <path d="M21 17v-3M24 17v-3M27 17v-3M21 31v3M24 31v3M27 31v3M17 21h-3M17 24h-3M17 27h-3M31 21h3M31 24h3M31 27h3" stroke={s} strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="11" cy="13" r="1.5" fill={s} />
          <circle cx="37" cy="35" r="1.5" fill={s} />
          <path d="M11 26v9h6" stroke={s} strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );

    case 'sine_pll':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <path d="M6 24c4-14 8-14 12 0s8 14 12 0 8-14 12 0" stroke={s} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="6" cy="24" r="2" fill={s} />
          <circle cx="42" cy="24" r="2" fill={s} />
        </svg>
      );

    case 'chip_logic':
    case 'riscv_cpu':
    case 'vex_cpu':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="13" y="13" width="22" height="22" rx="2.5" stroke={s} strokeWidth="2" />
          <rect x="18" y="18" width="12" height="12" rx="1" stroke={s} strokeWidth="1.5" />
          <path d="M18 13V8M24 13V8M30 13V8M18 35v5M24 35v5M30 35v5M13 18H8M13 24H8M13 30H8M35 18h5M35 24h5M35 30h5" stroke={s} strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case 'bram_cylinder':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <ellipse cx="24" cy="13" rx="12" ry="5" stroke={s} strokeWidth="2" />
          <path d="M12 13v22c0 2.76 5.37 5 12 5s12-2.24 12-5V13" stroke={s} strokeWidth="2" />
          <path d="M12 20c0 2.76 5.37 5 12 5s12-2.24 12-5M12 28c0 2.76 5.37 5 12 5s12-2.24 12-5" stroke={s} strokeWidth="1.6" />
        </svg>
      );

    case 'led_matrix':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="8" y="8" width="32" height="32" rx="2" stroke={s} strokeWidth="1.8" />
          {[14, 21, 28, 35].map((y) =>
            [14, 21, 28, 35].map((x) => (
              <rect key={`${x}-${y}`} x={x - 2} y={y - 2} width="3.5" height="3.5" rx="0.5" stroke={s} strokeWidth="1.3" />
            ))
          )}
        </svg>
      );

    case 'pullup_switch':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <path d="M24 6v7l-4 2.5 8 4-8 4 8 4-4 2.5v4" stroke={s} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M18 6h12M10 38h8l10-6M30 38h8" stroke={s} strokeWidth="2" strokeLinecap="round" />
          <circle cx="19" cy="38" r="2.2" stroke={s} strokeWidth="1.8" />
          <circle cx="29" cy="38" r="2.2" stroke={s} strokeWidth="1.8" />
        </svg>
      );

    case 'serial_led':
    case 'uart_arrows':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <path d="M8 18h20m0 0l-5-5m5 5l-5 5M40 30H20m0 0l5-5m-5 5l5 5" stroke={s} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'reset_sync':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <circle cx="24" cy="24" r="10" stroke={s} strokeWidth="1.8" />
          <path d="M24 8v6M24 34v6M8 24h6M34 24h6" stroke={s} strokeWidth="2" strokeLinecap="round" />
          <circle cx="24" cy="24" r="3" fill={s} />
        </svg>
      );

    case 'timer_regs':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="10" y="10" width="28" height="28" rx="3" stroke={s} strokeWidth="1.8" />
          <path d="M10 19h28M10 29h28" stroke={s} strokeWidth="1.6" />
          <circle cx="24" cy="14.5" r="2" fill={s} />
          <path d="M16 24h16M16 33.5h10" stroke={s} strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case 'clk_div':
    case 'pwm_waves':
    case 'quad_enc':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <path d="M6 30h8V16h10v14h10V16h8" stroke={s} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'fifo_queue':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="13" y="12" width="22" height="24" stroke={s} strokeWidth="1.8" />
          <path d="M19 12v24M24 12v24M29 12v24M5 24h6m0 0l-3-3m3 3l-3 3M37 24h6m0 0l-3-3m3 3l-3 3" stroke={s} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'rom_table':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="9" y="11" width="30" height="26" rx="2" stroke={s} strokeWidth="1.9" />
          <path d="M9 19h30M9 28h30M19 11v26M29 11v26" stroke={s} strokeWidth="1.5" />
        </svg>
      );

    case 'dma_arrows':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="8" y="10" width="9" height="28" rx="1.5" stroke={s} strokeWidth="1.8" />
          <rect x="31" y="10" width="9" height="28" rx="1.5" stroke={s} strokeWidth="1.8" />
          <path d="M20 18h8m0 0l-3-3m3 3l-3 3M28 30h-8m0 0l3-3m-3 3l3 3" stroke={s} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'dsp_mult':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <circle cx="24" cy="24" r="11" stroke={s} strokeWidth="2" />
          <path d="M19 19l10 10M29 19l-10 10M6 17h7M6 31h7M35 24h7" stroke={s} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'fir_taps':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="9" y="12" width="10" height="10" stroke={s} strokeWidth="1.7" />
          <rect x="23" y="12" width="10" height="10" stroke={s} strokeWidth="1.7" />
          <circle cx="28" cy="33" r="6" stroke={s} strokeWidth="1.8" />
          <path d="M19 17h4M14 22v11h8M28 22v5" stroke={s} strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case 'dds_nco':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="7" y="13" width="13" height="14" rx="1.5" stroke={s} strokeWidth="1.8" />
          <rect x="27" y="13" width="14" height="14" rx="1.5" stroke={s} strokeWidth="1.8" />
          <path d="M20 20h7M10 37c4-7 7-7 11 0s7 7 11 0 6-7 9 0" stroke={s} strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );

    case 'cordic_axes':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <path d="M12 36V10M12 36h26" stroke={s} strokeWidth="1.9" strokeLinecap="round" />
          <path d="M12 36L32 16" stroke={s} strokeWidth="2.1" strokeLinecap="round" />
          <path d="M24 36a12 12 0 00-4-9" stroke={s} strokeWidth="1.6" strokeDasharray="2 2" />
        </svg>
      );

    case 'crossbar_matrix':
    case 'axi_bridge':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <path d="M14 10v28M24 10v28M34 10v28M10 16h28M10 24h28M10 32h28" stroke={s} strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="14" cy="16" r="2.5" fill={s} />
          <circle cx="24" cy="24" r="2.5" fill={s} />
          <circle cx="34" cy="32" r="2.5" fill={s} />
        </svg>
      );

    case 'rj45_eth':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="10" y="10" width="28" height="28" rx="3" stroke={s} strokeWidth="2" />
          <path d="M17 15h14v12h-4v5h-6v-5h-4V15z" stroke={s} strokeWidth="1.7" />
          <path d="M20 15v4M24 15v4M28 15v4" stroke={s} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );

    case 'mdio_shift':
    case 'can_bus':
    case 'sd_card':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <path d="M14 10h16l8 8v20H14V10z" stroke={s} strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M19 16v5M23 16v5M27 16v5M20 29h12" stroke={s} strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );

    case 'spi_lines':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <path d="M8 14h28m0 0l-4-3m4 3l-4 3M8 21h28M8 28h28M8 35h28" stroke={s} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'i2c_tristate':
    case 'tristate_buf':
    case 'buffer_triangle':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <path d="M14 12l22 12-22 12V12z" stroke={s} strokeWidth="2" strokeLinejoin="round" />
          <path d="M6 24h8M36 24h6M25 18v-8" stroke={s} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case 'video_sync':
    case 'hdmi_tmds':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="7" y="11" width="34" height="22" rx="2.5" stroke={s} strokeWidth="2" />
          <path d="M18 39h12M24 33v6" stroke={s} strokeWidth="2" strokeLinecap="round" />
          <path d="M13 18h22M13 24h14" stroke={s} strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case 'neopixel_chain':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="7" y="18" width="9" height="12" rx="1.5" stroke={s} strokeWidth="1.8" />
          <rect x="20" y="18" width="9" height="12" rx="1.5" stroke={s} strokeWidth="1.8" />
          <rect x="33" y="18" width="9" height="12" rx="1.5" stroke={s} strokeWidth="1.8" />
          <path d="M16 24h4M29 24h4" stroke={s} strokeWidth="1.8" />
        </svg>
      );

    case 'ila_wave':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <path d="M6 17h6v-6h8v6h8v-6h6v6h8" stroke={s} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6 31h10v6h10v-6h16" stroke={s} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'watchdog_clock':
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <circle cx="24" cy="24" r="13" stroke={s} strokeWidth="2" />
          <path d="M24 15v9l6 4M18 8h12" stroke={s} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className}>
          <rect x="11" y="11" width="26" height="26" rx="3" stroke={s} strokeWidth="2" />
          <path d="M17 20h14M17 28h10" stroke={s} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
  }
};
