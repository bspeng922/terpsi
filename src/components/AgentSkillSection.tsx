import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { BookOpen, FolderOpen, Upload } from 'lucide-react';
import type { AgentSkillEntry, AgentSkillManifest, AgentSkillPreview, AgentSkillRun } from '../desktop';
import { useCompanionResource } from '../hooks/useCompanionResource';
import { useI18n } from '../i18n';

const SKILL_CHANGES = ['skills'] as const;
const excerptStyle = 'max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[#dfe3ec] bg-[#f8f9fb] px-3 py-2 text-xs';

function SkillRequirements({ skill, availableTools }: { skill: AgentSkillManifest; availableTools: Set<string> }) {
  const { t } = useI18n();
  const missing = skill.allowedTools.split(/\s+/).filter((name) => name && !availableTools.has(name));
  return (
    <div className="skill-details">
      <p className="settings-note">{t('Source: {source} · {count} references', { source: skill.source, count: skill.referenceCount })}</p>
      {skill.allowedTools && <p className="settings-note">{t('Declared tools: {tools}', { tools: skill.allowedTools })}</p>}
      {missing.length > 0 && <p className="settings-note">{t('Missing tools: {tools}', { tools: missing.join(', ') })}</p>}
      {skill.compatibility && <p className="settings-note">{skill.compatibility}</p>}
      {skill.hasScripts && <p className="settings-note">{t('Scripted steps require equivalent connected tools.')}</p>}
    </div>
  );
}

type RunSkill = (skill: AgentSkillRun, message: string) => boolean;
type Perform = (operation: () => Promise<unknown>, message?: string) => Promise<void>;

function InstalledSkill({
  skill, availableTools, busy, hasChatModel, perform, onRun,
}: {
  skill: AgentSkillEntry;
  availableTools: Set<string>;
  busy: boolean;
  hasChatModel: boolean;
  perform: Perform;
  onRun: RunSkill;
}) {
  const { locale, t } = useI18n();
  const bridge = window.terpsi;
  const inputId = useId();
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const [task, setTask] = useState('');
  const [runStatus, setRunStatus] = useState('');
  const [draft, setDraft] = useState<Awaited<ReturnType<typeof bridge.readAgentSkillDraft>> | null>(null);
  const expected = { id: skill.id, activation: skill.activation };

  function start(event: FormEvent) {
    event.preventDefault();
    if (!task.trim() || !skill.enabled || !hasChatModel) return;
    if (onRun(expected, task.trim())) {
      setTask('');
      setRunStatus('');
    } else setRunStatus(t('Try again once the current chat or concert finishes.'));
  }

  return (
    <article className="settings-section skill-card">
      <div className="settings-section-head">
        <div className="settings-row-copy">
          <h3 className="settings-heading break-words">{skill.id} · v{skill.version}</h3>
          <p className="settings-note break-words">{skill.description}</p>
        </div>
        <div className="skill-actions">
          <span className={`skill-state${skill.enabled ? ' is-awake' : ''}`}>{skill.enabled ? t('Awakened') : t('Paused')}</span>
          <button className="desktop-secondary" type="button" disabled={busy}
            aria-label={`${skill.enabled ? t('Pause') : t('Awaken')} ${skill.id}`}
            onClick={() => void perform(() => bridge.updateAgentSkill({ ...expected, action: 'toggle' }))}>
            {skill.enabled ? t('Pause') : t('Awaken')}
          </button>
          <button className="desktop-secondary" type="button" disabled={busy}
            aria-label={`${t('Uninstall')} ${skill.id}`} onClick={() => setConfirmUninstall(true)}>{t('Uninstall')}</button>
        </div>
      </div>
      {confirmUninstall && (
        <div className="settings-actions">
          <span className="settings-note">{t('Uninstalling removes imported versions and drafts.')}</span>
          <button type="button" className="desktop-secondary" onClick={() => setConfirmUninstall(false)}>{t('Cancel')}</button>
          <button type="button" className="desktop-danger" disabled={busy}
            onClick={() => void perform(() => bridge.updateAgentSkill({ ...expected, action: 'uninstall' }))}>
            {t('Confirm Uninstall')}
          </button>
        </div>
      )}
      <SkillRequirements skill={skill} availableTools={availableTools} />
      {skill.enabled && (
        <details className="skill-details">
          <summary>{t('Run in Chat')}</summary>
          <form className="skill-actions mt-2" onSubmit={start}>
            <label className="settings-field min-w-40 flex-1" htmlFor={inputId}>
              <span>{t('Task for {id}', { id: skill.id })}</span>
              <input id={inputId} value={task} maxLength={1500} onChange={(event) => setTask(event.target.value)} />
            </label>
            <button className="desktop-primary" type="submit" disabled={!hasChatModel || !task.trim()}>{t('Send')}</button>
          </form>
          <p className="settings-note" role="status">{runStatus || (!hasChatModel ? t('Configure a default Chat model in Brain & Voice first.') : '')}</p>
        </details>
      )}
      {skill.versions.length > 1 && (
        <details className="skill-details">
          <summary>{t('Saved Versions ({count})', { count: skill.versions.length })}</summary>
          {skill.versions.map((version) => (
            <div key={version.hash} className="settings-row">
              <div className="settings-row-copy">
                <span className="settings-row-title">v{version.version}{version.hash === skill.hash ? ` · ${t('Active')}` : ''}</span>
                <p className="settings-note">{version.source} · {new Date(version.installedAt).toLocaleDateString(locale)}</p>
              </div>
              {version.hash !== skill.hash && <button type="button" className="desktop-secondary" disabled={busy}
                onClick={() => void perform(() => bridge.updateAgentSkill({ ...expected, action: 'rollback', hash: version.hash }))}>{t('Restore Version')}</button>}
            </div>
          ))}
        </details>
      )}
      {skill.draft && (
        <div className="skill-details">
          <p className="settings-note">{t('Skill Draft · based on {count} runs', { count: skill.draft.exampleCount })}</p>
          <p className="settings-note">{skill.draft.summary}</p>
          {draft?.id === skill.draft.id ? (
            <>
              <div className="settings-grid-2">
                <div><h4 className="settings-heading">{t('Current Steps')}</h4><pre className={excerptStyle}>{draft.previousInstructions}</pre></div>
                <div><h4 className="settings-heading">{t('Proposed Steps')}</h4><pre className={excerptStyle}>{draft.instructions}</pre></div>
              </div>
              <div className="skill-actions">
                <button type="button" className="desktop-primary" disabled={busy}
                  onClick={() => void perform(() => bridge.reviewAgentSkillDraft({ id: skill.id, draftId: draft.id, action: 'accept' }))}>{t('Accept as New Version')}</button>
                <button type="button" className="desktop-secondary" disabled={busy}
                  onClick={() => void perform(() => bridge.reviewAgentSkillDraft({ id: skill.id, draftId: draft.id, action: 'dismiss' }))}>{t('Dismiss Draft')}</button>
              </div>
            </>
          ) : (
            <button type="button" className="desktop-secondary" disabled={busy}
              onClick={() => void perform(async () => setDraft(await bridge.readAgentSkillDraft(skill.id)))}>{t('Compare Draft')}</button>
          )}
        </div>
      )}
    </article>
  );
}

export function AgentSkillSection({
  availableTools, hasChatModel, onRun,
}: { availableTools: Set<string>; hasChatModel: boolean; onRun: RunSkill }) {
  const { t } = useI18n();
  const bridge = window.terpsi;
  const { data: skills, error } = useCompanionResource(bridge.listAgentSkills, SKILL_CHANGES);
  const [preview, setPreview] = useState<AgentSkillPreview | null>(null);
  const previewTokenRef = useRef<string | null>(null);
  previewTokenRef.current = preview?.token ?? null;
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => () => {
    if (previewTokenRef.current) bridge.discardAgentSkillPreview(previewTokenRef.current);
  }, [bridge]);

  const perform: Perform = async (operation, message = '') => {
    setBusy(true);
    setStatus('');
    try {
      await operation();
      setStatus(message);
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : t('Skill action did not complete.'));
    } finally {
      setBusy(false);
    }
  };

  function choose(kind: 'folder' | 'file') {
    if (previewTokenRef.current) bridge.discardAgentSkillPreview(previewTokenRef.current);
    setPreview(null);
    void perform(async () => setPreview(await bridge.previewAgentSkill(kind)));
  }

  return (
    <section className="settings-section" aria-label={t('Agent Skills')}>
      <div className="settings-section-head">
        <div>
          <h2 className="settings-heading"><BookOpen size={15} aria-hidden="true" /> {t('Agent Skills')}</h2>
          <p className="settings-note">{t('Import SKILL.md workflow packages so your companion can orchestrate awakened tools in chat.')}</p>
        </div>
        <div className="skill-actions">
          <button type="button" className="desktop-secondary" disabled={busy} onClick={() => choose('folder')}>
            <FolderOpen size={14} aria-hidden="true" /> {t('Select Skill Folder')}
          </button>
          <button type="button" className="desktop-secondary" disabled={busy} onClick={() => choose('file')}>
            <Upload size={14} aria-hidden="true" /> {t('Select SKILL.md / ZIP')}
          </button>
        </div>
      </div>
      <p className="skill-status" role="status">{status || error}</p>
      {preview && (
        <article className="settings-section skill-preview" aria-label={t('Skill Preview')}>
          <h3 className="settings-heading break-words">{preview.id} · v{preview.version}</h3>
          <p className="settings-note break-words">{preview.description}</p>
          <SkillRequirements skill={preview} availableTools={availableTools} />
          <details className="skill-details">
            <summary>{t('Inspect Steps & References')}</summary>
            <pre className={excerptStyle}>{preview.instructions}</pre>
            {preview.references.length > 0 && (
              <ul className="settings-note list-disc pl-5">{preview.references.map((file) => <li key={file}>{file}</li>)}</ul>
            )}
          </details>
          <div className="skill-actions">
            <button type="button" className="desktop-primary" disabled={busy}
              onClick={() => void perform(async () => {
                await bridge.installAgentSkill(preview.token);
                setPreview(null);
              })}>
              {preview.update && !preview.sameVersion ? t('Update & Awaken') : t('Confirm Awaken')}
            </button>
            <button type="button" className="desktop-secondary" disabled={busy}
              onClick={() => {
                bridge.discardAgentSkillPreview(preview.token);
                setPreview(null);
              }}>{t('Cancel')}</button>
          </div>
        </article>
      )}
      {skills?.length === 0 && !preview && <p className="settings-empty">{t('No Agent Skills installed yet.')}</p>}
      {skills?.map((skill) => (
        <InstalledSkill key={skill.id} skill={skill} availableTools={availableTools} busy={busy}
          hasChatModel={hasChatModel} perform={perform} onRun={onRun} />
      ))}
    </section>
  );
}
