import { useCallback, useId, useState, type FormEvent } from 'react';
import { BookOpen, Download, Sparkles } from 'lucide-react';
import type { DiaryCandidate, OrganizerInterval } from '../../desktop';
import { useCompanionResource } from '../../hooks/useCompanionResource';
import { useI18n } from '../../i18n';
import { ToggleSwitchRow } from './AppearanceSettingsSection';
import { StyledSelect } from './StyledSelect';

const MEMORY_CHANGES = ['memory', 'memory-invalidated'] as const;
const ORGANIZER_CHANGES = ['organizer'] as const;

export function DiarySection() {
  const { locale, t } = useI18n();
  const bridge = window.terpsi;
  const searchId = useId();
  const textId = useId();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<string>();
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const load = useCallback(() => bridge.listDiaryFacts({ query, offset }), [bridge, query, offset]);
  const { data, error } = useCompanionResource(load, MEMORY_CHANGES);

  async function perform(operation: () => Promise<string>) {
    setBusy(true);
    setStatus('');
    try {
      setStatus(await operation());
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : t('Diary could not complete this action right now.'));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    void perform(async () => {
      await bridge.saveDiaryFact({ id: editing, text });
      setText('');
      setEditing(undefined);
      setOffset(0);
      return editing ? t('Memory updated.') : t('Got it, remembered!');
    });
  }

  return (
    <section className="settings-section" aria-label={t('Long-Term Memory')}>
      <div className="settings-section-head">
        <div>
          <h2 className="settings-heading"><BookOpen size={15} aria-hidden="true" /> {t('Long-Term Memory')}</h2>
          <p className="settings-note">{t('Tell your companion to remember facts in chat, or add, edit, search, and export them here.')}</p>
        </div>
        <div className="settings-actions">
          <button type="button" className="desktop-secondary" disabled={busy}
            onClick={() => void perform(async () => await bridge.exportDiary() ? t('Diary exported.') : '')}>
            <Download size={14} aria-hidden="true" /> {t('Export')}
          </button>
          <button type="button" className="desktop-secondary" disabled={busy} onClick={() => setConfirmClear(true)}>{t('Clear Diary')}</button>
        </div>
      </div>
      {confirmClear && (
        <div className="settings-actions">
          <p className="settings-note">{t('Clearing removes long-term memories, pending snippets, candidates, and skill drafts.')}</p>
          <button type="button" className="desktop-secondary" onClick={() => setConfirmClear(false)}>{t('Cancel')}</button>
          <button type="button" className="desktop-danger" disabled={busy} onClick={() => void perform(async () => {
            await bridge.clearDiary();
            setConfirmClear(false);
            setEditing(undefined);
            setText('');
            setOffset(0);
            return t('Diary cleared.');
          })}>{t('Confirm Clear')}</button>
        </div>
      )}

      <form className="skill-actions" onSubmit={submit}>
        <label className="settings-field min-w-40 flex-1" htmlFor={textId}>
          <span>{editing ? t('Edit Memory') : t('Add a Memory')}</span>
          <textarea id={textId} rows={2} value={text} maxLength={1000}
            onChange={(event) => setText(event.target.value)} />
        </label>
        <button type="submit" className="desktop-primary" disabled={busy || !text.trim()}>{editing ? t('Save Edit') : t('Remember')}</button>
        {editing && <button type="button" className="desktop-secondary" disabled={busy}
          onClick={() => { setEditing(undefined); setText(''); }}>{t('Cancel')}</button>}
      </form>

      <form className="skill-actions" onSubmit={(event) => {
        event.preventDefault();
        setQuery(search.trim());
        setOffset(0);
      }}>
        <label className="settings-field min-w-40 flex-1" htmlFor={searchId}>
          <span>{t('Search Memories')}</span>
          <input id={searchId} type="search" value={search} maxLength={300} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <button type="submit" className="desktop-secondary">{t('Search')}</button>
        {query && <button type="button" className="desktop-secondary" onClick={() => {
          setSearch('');
          setQuery('');
          setOffset(0);
        }}>{t('Show All')}</button>}
      </form>

      <p role="status" className="skill-status">{status || error}</p>
      {data?.items.length === 0 && <p className="settings-empty">{query ? t('No matching memories found.') : t('No long-term memories yet.')}</p>}
      {data?.items.map((fact) => (
        <div className="settings-row" key={fact.id}>
          <div className="settings-row-copy min-w-0">
            <p className="settings-row-title whitespace-pre-wrap break-words">{fact.text}</p>
            <span className="settings-note">{new Date(fact.updatedAt).toLocaleDateString(locale)} · {fact.source === 'reviewed' ? t('From Organizer') : t('Saved Directly')}</span>
          </div>
          <div className="settings-actions">
            <button type="button" className="desktop-secondary" disabled={busy}
              aria-label={`${t('Edit')} ${fact.text}`} onClick={() => {
                setEditing(fact.id);
                setText(fact.text);
              }}>{t('Edit')}</button>
            <button type="button" className="desktop-secondary" disabled={busy}
              aria-label={`${t('Forget')} ${fact.text}`}
              onClick={() => void perform(async () => {
                const removed = await bridge.deleteDiaryFact(fact.id);
                if (editing === fact.id) { setEditing(undefined); setText(''); }
                if (data.items.length === 1) setOffset(data.previousOffset ?? 0);
                return removed ? t('Memory removed.') : t('Already removed.');
              })}>{t('Forget')}</button>
          </div>
        </div>
      ))}
      {data && (data.previousOffset !== null || data.nextOffset !== null) && (
        <div className="settings-actions">
          <button type="button" className="desktop-secondary" disabled={data.previousOffset === null}
            onClick={() => setOffset(data.previousOffset ?? 0)}>{t('Previous page')}</button>
          <button type="button" className="desktop-secondary" disabled={data.nextOffset === null}
            onClick={() => setOffset(data.nextOffset ?? 0)}>{t('Next page')}</button>
        </div>
      )}
    </section>
  );
}

function CandidateRow({ candidate, busy, review }: {
  candidate: DiaryCandidate;
  busy: boolean;
  review: (action: 'accept' | 'dismiss', text?: string) => void;
}) {
  const { t } = useI18n();
  const inputId = useId();
  const [text, setText] = useState(candidate.text);

  return (
    <form className="skill-details" onSubmit={(event) => {
      event.preventDefault();
      if (text.trim() && !busy) review('accept', text);
    }}>
      <label className="settings-field" htmlFor={inputId}>
        <span>{t('Suggested Memory')}</span>
        <textarea id={inputId} rows={2} maxLength={1000} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      {candidate.source && (
        <details className="skill-details">
          <summary>{t('View Source Conversation')}</summary>
          <p className="settings-note whitespace-pre-wrap break-words">{candidate.source}</p>
        </details>
      )}
      <div className="settings-actions">
        <button type="submit" className="desktop-primary" disabled={busy || !text.trim()}>{t('Accept Memory')}</button>
        <button type="button" className="desktop-secondary" disabled={busy} onClick={() => review('dismiss')}>{t('Dismiss')}</button>
      </div>
    </form>
  );
}

function formatTime(at: number, locale: string) {
  return new Date(at).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function DiaryOrganizerSection({ hasChatModel }: { hasChatModel: boolean }) {
  const { locale, t } = useI18n();
  const bridge = window.terpsi;
  const intervalId = useId();
  const { data, error } = useCompanionResource(bridge.getOrganizerStatus, ORGANIZER_CHANGES);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function perform(operation: () => Promise<unknown>, message = '') {
    setBusy(true);
    setStatus('');
    try {
      await operation();
      setStatus(message);
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : t('Organizer action failed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-section" aria-label={t('Periodic Organizer')}>
      <h2 className="settings-heading"><Sparkles size={15} aria-hidden="true" /> {t('Periodic Organizer')}</h2>
      <ToggleSwitchRow
        checked={Boolean(data?.enabled)}
        disabled={!data || busy}
        onChange={() => data && void perform(() => bridge.saveOrganizerPreferences({
          enabled: !data.enabled, intervalHours: data.intervalHours,
        }), data.enabled ? t('Organizer paused.') : t('Organizer enabled.'))}
        title={t('Periodically organize memories & skills')}
        description={t('Keep recent chat snippets for up to 30 days and batch-summarize memory candidates and skill drafts for your review.')}
      />
      {data && (data.enabled || data.chatterEnabled) && (
        <>
          <div className="skill-actions items-end">
            <div className="settings-field min-w-[160px]">
              <label htmlFor={intervalId}>{t('Schedule')}</label>
              <StyledSelect
                id={intervalId}
                value={String(data.intervalHours)}
                disabled={busy}
                options={[
                  { value: '24', label: t('Daily') },
                  { value: '72', label: t('Every 3 Days') },
                  { value: '168', label: t('Weekly') },
                ]}
                onChange={(value) => {
                  const intervalHours = Number(value) as OrganizerInterval;
                  void perform(() => bridge.saveOrganizerPreferences({ enabled: data.enabled, intervalHours }), t('Schedule updated.'));
                }}
              />
            </div>
            <button type="button" className="desktop-secondary" disabled={busy || data.running || !hasChatModel}
              onClick={() => void perform(bridge.organizeDiaryNow)}>{data.running ? t('Organizing…') : t('Organize Now')}</button>
          </div>
          <p className="settings-note">
            {t('{count} snippets queued', { count: data.sampleCount })}{hasChatModel
              ? data.nextAt ? ` · ${t('Next: {time}', { time: formatTime(data.nextAt, locale) })}` : ''
              : ` · ${t('Configure a default Chat model first')}`}
            {data.lastAt ? ` · ${t('Last: {time}', { time: formatTime(data.lastAt, locale) })}` : ''}
          </p>
        </>
      )}
      <p className="skill-status" role="status">{status || error || (data?.running ? t('Organizing recent conversations…') : data?.lastStatus)}</p>
      {Boolean(data?.candidates.length) && (
        <div className="skill-details">
          <h3 className="settings-heading">{t('Memory Candidates ({count})', { count: data?.candidates.length ?? 0 })}</h3>
          {data?.candidates.map((candidate) => (
            <CandidateRow key={candidate.id} candidate={candidate} busy={busy} review={(action, text) =>
              void perform(() => bridge.reviewDiaryCandidate({ id: candidate.id, action, text }),
                action === 'accept' ? t('Accepted into diary.') : t('Candidate dismissed.'))} />
          ))}
        </div>
      )}
    </section>
  );
}
