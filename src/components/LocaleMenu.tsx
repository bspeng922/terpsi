/**
 * LocaleMenu — Glass dropdown language switcher safe for detached Electron portals.
 *
 * CALLING SPEC:
 *   <LocaleMenu locale={AppLocale} onChange={(locale: AppLocale) => void} />
 *   Side effects: Attaches ownerDocument pointerdown/keydown listeners while open.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { LOCALE_OPTIONS, useI18n, type AppLocale } from '../i18n';
import { GlassRefraction } from './GlassRefraction';

interface LocaleMenuProps {
  locale: AppLocale;
  onChange: (locale: AppLocale) => void;
}

export function LocaleMenu({ locale, onChange }: LocaleMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const activeOption = LOCALE_OPTIONS.find((opt) => opt.id === locale) ?? LOCALE_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const ownerDoc = rootRef.current?.ownerDocument ?? document;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    ownerDoc.addEventListener('mousedown', onPointerDown);
    ownerDoc.addEventListener('keydown', onKeyDown);
    return () => {
      ownerDoc.removeEventListener('mousedown', onPointerDown);
      ownerDoc.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`locale-menu${open ? ' is-open' : ''}`}>
      <button
        type="button"
        role="combobox"
        data-testid="locale-switcher"
        aria-label={t('Interface Language')}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((prev) => !prev)}
        className="locale-menu-trigger"
      >
        <Globe size={14} className="locale-menu-globe" aria-hidden="true" />
        <span className="locale-menu-label">{activeOption.nativeLabel}</span>
        <ChevronDown size={13} className="locale-menu-chevron" aria-hidden="true" />
      </button>

      {open && (
        <div className="locale-menu-popover">
          <GlassRefraction />
          <ul id={menuId} role="listbox" aria-label={t('Interface Language')}>
            {LOCALE_OPTIONS.map((opt) => {
              const active = opt.id === locale;
              return (
                <li key={opt.id} role="option" aria-selected={active}>
                  <button
                    type="button"
                    data-locale={opt.id}
                    onClick={() => {
                      onChange(opt.id);
                      setOpen(false);
                    }}
                    className={`locale-menu-option${active ? ' is-active' : ''}`}
                  >
                    <span className="locale-menu-option-name">{opt.nativeLabel}</span>
                    <span className="locale-menu-option-meta">
                      <span className="locale-menu-code">{opt.shortLabel}</span>
                      {active && <Check size={13} className="locale-menu-check" aria-hidden="true" />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
