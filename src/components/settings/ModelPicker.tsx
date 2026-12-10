/**
 * ModelPicker — Searchable upstream model dropdown with manual override & live fetch action.
 *
 * CALLING SPEC:
 *   <ModelPicker
 *     id={string}
 *     value={string}
 *     models={string[]}
 *     disabled={boolean}
 *     fetching={boolean}
 *     canFetch={boolean}
 *     placeholder?: string
 *     onChange={(modelId: string) => void}
 *     onFetchModels={() => void}
 *   />
 *   Side effects: Attaches outside-click listener to ownerDocument while dropdown popover is open.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Edit3, ListFilter, RefreshCw, Search } from 'lucide-react';
import { useI18n } from '../../i18n';
import { GlassRefraction } from '../GlassRefraction';

interface ModelPickerProps {
  id: string;
  value: string;
  models: readonly string[];
  disabled?: boolean;
  fetching?: boolean;
  canFetch?: boolean;
  placeholder?: string;
  onChange: (model: string) => void;
  onFetchModels: () => void;
}

export function ModelPicker({
  id,
  value,
  models,
  disabled = false,
  fetching = false,
  canFetch = false,
  placeholder,
  onChange,
  onFetchModels,
}: ModelPickerProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [manualMode, setManualMode] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const hasList = models.length > 0;
  const showDropdownMode = hasList && !manualMode;

  useEffect(() => {
    if (!open) return;
    const ownerDoc = rootRef.current?.ownerDocument ?? document;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 20);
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
      window.clearTimeout(timer);
      ownerDoc.removeEventListener('mousedown', handlePointerDown);
      ownerDoc.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models;
    return models.filter((model) => model.toLowerCase().includes(q));
  }, [models, query]);

  return (
    <div ref={rootRef} className="model-picker">
      <div className="model-picker-row">
        {showDropdownMode ? (
          <div className={`styled-select flex-1 ${open ? 'is-open' : ''}`}>
            <button
              id={id}
              type="button"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              disabled={disabled}
              onClick={() => setOpen((prev) => !prev)}
              className="styled-select-trigger"
            >
              <span className={`styled-select-value font-mono-tabular ${value ? '' : 'is-placeholder'}`}>
                {value || t('Choose from {count} models…', { count: models.length })}
              </span>
              <ChevronDown size={14} className="styled-select-chevron" aria-hidden="true" />
            </button>

            {open && (
              <div id={listId} className="styled-select-menu model-picker-menu">
                <GlassRefraction />
                <div className="model-picker-search">
                  <Search size={13} className="text-[var(--glass-muted)] shrink-0" aria-hidden="true" />
                  <input
                    ref={searchRef}
                    type="text"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t('Filter model IDs…')}
                    className="model-picker-search-input"
                  />
                </div>
                <ul role="listbox" className="model-picker-list terpsi-scroll">
                  {filteredModels.map((model) => {
                    const active = model === value;
                    return (
                      <li key={model} role="option" aria-selected={active}>
                        <button
                          type="button"
                          onClick={() => {
                            onChange(model);
                            setOpen(false);
                            setQuery('');
                          }}
                          className={`styled-select-option ${active ? 'is-active' : ''}`}
                        >
                          <span className="styled-select-option-label font-mono-tabular">{model}</span>
                          {active && <Check size={13} className="text-[var(--glass-accent-deep)] shrink-0" aria-hidden="true" />}
                        </button>
                      </li>
                    );
                  })}
                  {filteredModels.length === 0 && (
                    <li className="styled-select-empty">{t('No models matching "{query}"', { query })}</li>
                  )}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <input
            id={id}
            type="text"
            disabled={disabled}
            required={!disabled}
            spellCheck={false}
            maxLength={256}
            placeholder={placeholder ?? t('Enter or select a model ID')}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="model-picker-input"
          />
        )}

        <div className="model-picker-actions">
          {hasList && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setOpen(false);
                setManualMode((prev) => !prev);
              }}
              title={manualMode ? t('Switch to dropdown list') : t('Switch to manual input')}
              aria-label={manualMode ? t('Switch to dropdown list') : t('Switch to manual input')}
              className="desktop-icon-btn"
            >
              {manualMode ? <ListFilter size={13} aria-hidden="true" /> : <Edit3 size={13} aria-hidden="true" />}
            </button>
          )}
          <button
            type="button"
            disabled={disabled || !canFetch || fetching}
            onClick={() => {
              setManualMode(false);
              onFetchModels();
            }}
            title={t('Fetch available models from provider')}
            className="desktop-secondary desktop-compact-btn"
          >
            <RefreshCw size={12} className={fetching ? 'motion-safe:animate-spin' : ''} aria-hidden="true" />
            {fetching ? t('Fetching…') : hasList ? t('Refresh') : t('Fetch Models')}
          </button>
        </div>
      </div>
    </div>
  );
}
