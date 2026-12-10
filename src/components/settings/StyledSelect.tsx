/**
 * StyledSelect — Glass dropdown selector safe for multi-window React portals.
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
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { GlassRefraction } from '../GlassRefraction';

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
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  ariaDescribedBy?: string;
  onChange: (value: string) => void;
}

export function StyledSelect({
  id,
  value,
  options,
  placeholder,
  searchable = false,
  searchPlaceholder,
  disabled = false,
  ariaDescribedBy,
  onChange,
}: StyledSelectProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const selected = options.find((opt) => opt.value === value);
  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!searchable || !q) return options;
    return options.filter((opt) =>
      opt.label.toLowerCase().includes(q)
      || (opt.hint?.toLowerCase().includes(q) ?? false)
      || (opt.badge?.toLowerCase().includes(q) ?? false)
      || opt.value.toLowerCase().includes(q));
  }, [options, query, searchable]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    if (searchable) {
      const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus());
      return () => window.cancelAnimationFrame(frame);
    }
  }, [open, searchable]);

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
        <div id={listId} role="listbox" className="styled-select-menu terpsi-scroll">
          <GlassRefraction />
          {searchable && (
            <div className="styled-select-search" onMouseDown={(e) => e.stopPropagation()}>
              <Search size={13} className="text-[var(--glass-muted)] shrink-0" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    if (query) setQuery('');
                    else setOpen(false);
                  }
                }}
                placeholder={searchPlaceholder ?? t('Search…')}
                aria-label={searchPlaceholder ?? t('Search…')}
                className="styled-select-search-input"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label={t('Clear search')}
                  className="styled-select-search-clear"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          <ul className="styled-select-list">
            {filteredOptions.map((opt) => {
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
                      {active && <Check size={13} className="text-[var(--glass-accent-deep)]" aria-hidden="true" />}
                    </span>
                  </button>
                </li>
              );
            })}
            {filteredOptions.length === 0 && (
              <li className="styled-select-empty">{t('No matching options')}</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
