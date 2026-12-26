import React, { useMemo } from 'react';
import { BoardRevision } from '../types/fpga';
import { getGroupedBoardPinChoices, normalizePinSite } from '../utils/pinSync';

interface BoardPinSelectProps {
  revision: BoardRevision;
  value: string;
  onChange: (nextPin: string) => void;
  compact?: boolean;
  className?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

export const BoardPinSelect: React.FC<BoardPinSelectProps> = ({
  revision,
  value,
  onChange,
  compact = false,
  className,
  disabled = false,
  ariaLabel,
}) => {
  const normalizedValue = normalizePinSite(value);
  const groups = useMemo(() => getGroupedBoardPinChoices(revision), [revision]);
  const hasCurrentOption = useMemo(
    () => groups.some((g) => g.options.some((o) => o.pin === normalizedValue)),
    [groups, normalizedValue]
  );

  return (
    <select
      aria-label={ariaLabel}
      disabled={disabled}
      value={normalizedValue}
      onChange={(e) => onChange(normalizePinSite(e.target.value))}
      className={
        className ||
        'w-full rounded border border-[#DCE0E4] bg-white px-2 py-1 font-mono text-xs text-slate-800 focus:border-[#00979D] focus:outline-none disabled:opacity-65'
      }
    >
      {!normalizedValue && (
        <option value="">Select FPGA pin…</option>
      )}
      {normalizedValue && !hasCurrentOption && (
        <option value={normalizedValue}>
          {compact
            ? `${normalizedValue} · Custom`
            : `${normalizedValue} — Custom FPGA Ball`}
        </option>
      )}
      {groups.map((group) => (
        <optgroup key={group.groupLabel} label={group.groupLabel}>
          {group.options.map((opt) => (
            <option key={opt.pin} value={opt.pin}>
              {compact ? opt.compactLabel : opt.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
};
