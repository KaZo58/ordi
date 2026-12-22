import type { LucideIcon } from 'lucide-react';
import { useId } from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
}

interface Props<T extends string> {
  label: string;
  /** Show the label above the control instead of only to screen readers. */
  showLabel?: boolean;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

/** A single-choice control built on native radio buttons, so keyboard and screen readers just work. */
export function Segmented<T extends string>({ label, showLabel, options, value, onChange }: Props<T>) {
  const name = useId();
  return (
    <fieldset className="segmented-field">
      <legend className={showLabel ? 'label' : 'sr-only'}>{label}</legend>
      <div className="segmented">
        {options.map((option) => {
          const Icon = option.icon;
          return (
            <label key={option.value} className="segmented-item">
              <input
                type="radio"
                name={name}
                checked={option.value === value}
                onChange={() => onChange(option.value)}
              />
              <span>
                {Icon && <Icon size={16} aria-hidden="true" />}
                {option.label}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
