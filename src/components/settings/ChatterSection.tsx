import { useState, type FormEvent } from 'react';
import { MessageCircle } from 'lucide-react';
import type { ChatterLine } from '../../desktop';
import { CHATTER_CATEGORIES, PERSONA_PRESETS, type ChatterCategory } from '../../engine/chatter';
import { useCompanionResource } from '../../hooks/useCompanionResource';
import { useI18n } from '../../i18n';
import type { PersonaId } from '../../types/terpsi';
import { ToggleSwitchRow } from './AppearanceSettingsSection';
import { StyledSelect } from './StyledSelect';

export const CHATTER_CHANGES = ['chatter', 'chatter-settings'] as const;

const SCENE_KEYS: Record<ChatterCategory, string> = {
  pat_head: 'Head Pat',
  poke: 'Poke',
  edge: 'Screen Edge',
  drag_start: 'Start Drag',
  drag_end: 'Drop Companion',
  idle: 'Idle',
};

export function ChatterSection({ currentPersona }: { currentPersona: PersonaId }) {
  const { locale, t, localizePersona } = useI18n();
  const bridge = window.terpsi;
  const { data, error } = useCompanionResource(bridge.getChatter, CHATTER_CHANGES);
  const [persona, setPersona] = useState(currentPersona);
  const [category, setCategory] = useState<ChatterCategory>('pat_head');
  const [edit, setEdit] = useState<{ id: string; version: number }>();
  const [text, setText] = useState('');
  const [locked, setLocked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const entries = data?.entries.filter((line) => line.persona === persona && line.category === category) ?? [];

  function clearDraft() {
    setEdit(undefined);
    setText('');
    setLocked(true);
  }

  async function perform(operation: () => Promise<unknown>, message: string) {
    setBusy(true);
    setStatus('');
    try {
      await operation();
      setStatus(message);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t('Chatter action did not complete.'));
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!data || !text.trim() || busy) return;
    void perform(async () => {
      await bridge.editChatter({ id: edit?.id, persona, category, text, locked, version: edit?.version ?? data.version });
      clearDraft();
    }, t('Saved this chatter line.'));
  }

  function editLine(line: ChatterLine, version: number) {
    setEdit({ id: line.id, version });
    setText(line.text);
    setLocked(line.locked);
  }

  return (
    <section className="settings-section" aria-label={t('Interactive Chatter')}>
      <h2 className="settings-heading"><MessageCircle size={15} aria-hidden="true" /> {t('Interactive Chatter')}</h2>
      <ToggleSwitchRow
        checked={Boolean(data?.enabled)}
        disabled={!data || busy}
        onChange={() => data && void perform(() => bridge.setChatterEnabled(!data.enabled), data.enabled ? t('Chatter learning paused.') : t('Chatter learning enabled.'))}
        title={t('Let AI learn my speaking style')}
        description={t('Periodically send recent interaction stats and chat snippets to refine custom chatter lines (keeps last 16 versions).')}
      />
      <form className="skill-details" onSubmit={save}>
        <div className="settings-grid-2">
          <div className="settings-field">
            <label htmlFor="chatter-persona-select">{t('Persona')}</label>
            <StyledSelect
              id="chatter-persona-select"
              disabled={busy}
              value={persona}
              options={PERSONA_PRESETS.map((item) => ({
                value: item.id,
                label: localizePersona(item.id, { label: item.label, tagline: item.tagline, description: item.defaultDescription }).label,
              }))}
              onChange={(value) => { setPersona(value as PersonaId); clearDraft(); }}
            />
          </div>
          <div className="settings-field">
            <label htmlFor="chatter-scene-select">{t('Scene')}</label>
            <StyledSelect
              id="chatter-scene-select"
              disabled={busy}
              value={category}
              options={CHATTER_CATEGORIES.map((item) => ({ value: item, label: t(SCENE_KEYS[item]) }))}
              onChange={(value) => { setCategory(value as ChatterCategory); clearDraft(); }}
            />
          </div>
        </div>
        <label className="settings-field">
          <span>{edit ? t('Edit Line') : t('Add Line')}</span>
          <input value={text} maxLength={80} onChange={(event) => setText(event.target.value)} />
        </label>
        <p className="settings-note">{t('Use {{petName}} to reference the current companion name.')}</p>
        <div className="settings-actions">
          <label className="settings-note"><input type="checkbox" checked={locked} onChange={(event) => setLocked(event.target.checked)} /> {t('Lock this line')}</label>
          <button type="submit" className="desktop-primary" disabled={!data || busy || !text.trim()}>{t('Save Line')}</button>
          {edit && <button type="button" className="desktop-secondary" onClick={clearDraft}>{t('Cancel')}</button>}
        </div>
      </form>
      {data && !entries.length && <p className="settings-note">{t('Using built-in chatter lines for this scene.')}</p>}
      {data && entries.map((line) => (
        <div className="settings-row" key={line.id}>
          <div className="settings-row-copy min-w-0">
            <p className="settings-row-title break-words">{line.text}</p>
            {line.locked && <span className="settings-note">{t('Locked')}</span>}
          </div>
          <div className="settings-actions">
            <button type="button" className="desktop-secondary" disabled={busy} onClick={() => editLine(line, data.version)}>{t('Edit')}</button>
            <button type="button" className="desktop-secondary" disabled={busy}
              onClick={() => void perform(async () => {
                await bridge.editChatter({ id: line.id, remove: true, version: data.version });
                if (edit?.id === line.id) clearDraft();
              }, t('Line removed.'))}>{t('Remove')}</button>
          </div>
        </div>
      ))}
      {!!data?.versions.length && (
        <details className="skill-details">
          <summary>{t('Chatter Version History')}</summary>
          {data.versions.map((version) => (
            <div className="settings-row" key={version.id}>
              <div className="settings-row-copy min-w-0">
                <strong className="settings-row-title">{t('Version {id}', { id: version.id })} · {version.source}</strong>
                <span className="settings-note">{new Date(version.createdAt).toLocaleString(locale)}</span>
                {version.changes.map((line, index) => (
                  <p className="settings-note break-words" key={`${line.id}-${index}`}>
                    {t(SCENE_KEYS[line.category])} · {line.before && `${line.before} → `}{line.text || t('Removed')} · {line.reason}
                  </p>
                ))}
              </div>
              <button type="button" className="desktop-secondary" disabled={busy || version.id === data.version}
                onClick={() => void perform(async () => { await bridge.restoreChatter(version.id); clearDraft(); }, t('Restored selected version.'))}>
                {version.id === data.version ? t('Active') : t('Restore Version')}
              </button>
            </div>
          ))}
          <button type="button" className="desktop-secondary" disabled={busy || !data.entries.length}
            onClick={() => void perform(async () => { await bridge.restoreChatter(0); clearDraft(); }, t('Restored built-in chatter.'))}>
            {t('Restore Built-in Chatter')}
          </button>
        </details>
      )}
      <p className="skill-status" role="status">{status || error}</p>
    </section>
  );
}
