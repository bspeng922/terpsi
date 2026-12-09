/**
 * StyledSelect — Accessible dark-themed dropdown selector safe for multi-window React portals.
 *
 * CALLING SPEC:
 *   <StyledSelect
 *     id={string}
 *     value={string}
 *     options={Array<{ value: string; label: string; hint?: string; badge?: string }>}
 *     placeholder?: string
 *     disabled?: boolean
 *     ariaDescribedBy?: string
 *     onChange={(value: string) => void}
 *   />
 *   Side effects: Attaches pointerdown/keydown listeners to ownerDocument while open.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useI18n } from '../../i18n';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  badge?: string;
}

interface StyledSelectProps {
  id?: string;
  value: string;
  options: readonly SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaDescribedBy?: string;
  onChange: (value: string) => void;
}

export function StyledSelect({
  id,
  value,
  options,
  placeholder,
  disabled = false,
  ariaDescribedBy,
  onChange,
}: StyledSelectProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const selected = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;
    const ownerDoc = rootRef.current?.ownerDocument ?? document;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    ownerDoc.addEventListener('mousedown', handlePointerDown);
    ownerDoc.addEventListener('keydown', handleKeyDown);
    return () => {
      ownerDoc.removeEventListener('mousedown', handlePointerDown);
      ownerDoc.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`styled-select ${open ? 'is-open' : ''}`}>
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="styled-select-trigger"
      >
        <span className={`styled-select-value ${selected ? '' : 'is-placeholder'}`}>
          {selected ? selected.label : (placeholder ?? t('Select…'))}
        </span>
        {selected?.badge && <span className="styled-select-badge">{selected.badge}</span>}
        <ChevronDown size={14} className="styled-select-chevron" aria-hidden="true" />
      </button>

      {open && (
        <ul id={listId} role="listbox" className="styled-select-menu terpsi-scroll">
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <li key={opt.value} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`styled-select-option ${active ? 'is-active' : ''}`}
                >
                  <span className="styled-select-option-main">
                    <span className="styled-select-option-label">{opt.label}</span>
                    {opt.hint && <span className="styled-select-option-hint">{opt.hint}</span>}
                  </span>
                  <span className="styled-select-option-end">
                    {opt.badge && <span className="styled-select-badge">{opt.badge}</span>}
                    {active && <Check size={13} className="text-[#b47414]" aria-hidden="true" />}
                  </span>
                </button>
              </li>
            );
          })}
          {options.length === 0 && (
            <li className="styled-select-empty">{t('No options available')}</li>
          )}
        </ul>
      )}
    </div>
  );
}
