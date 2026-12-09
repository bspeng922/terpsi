/**
 * SkillLibraryTab — Top-level Skill Tree overview with unified drill-down Level-2
 * management pages for Reminders, Realtime Voice, File Butler, Agent Skills, and External MCP.
 *
 * CALLING SPEC:
 *   <SkillLibraryTab ...props />
 *   Side effects: Loads file-skill & agent-skill summaries, probes external MCP servers, updates server preferences.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, BellRing, PhoneCall, Plug, RefreshCw, Upload } from 'lucide-react';
import type { AgentSkillRun } from '../desktop';
import { parseMcpConfigJson, serializeMcpConfig } from '../engine/mcpManager';
import {
  awakeSkillText, COMPANION_SKILLS, EXTERNAL_SKILL_PREFIX, getSkillChatTools, MAX_EXTERNAL_SKILLS, parseSkillPackage, REMINDER_SKILL, restingSkillText,
  SKILL_CAPABILITY_LABELS, SKILL_EVENT_LABELS,
  type CompanionSkillId, type CompanionSkillStates,
} from '../engine/skills';
import { useCompanionResource } from '../hooks/useCompanionResource';
import type { useRealtimeSkill } from '../hooks/useRealtimeSkill';
import { useI18n } from '../i18n';
import type { McpServerConfig } from '../types/terpsi';
import { AgentSkillSection } from './AgentSkillSection';
import { FileSkillCard } from './FileSkillCard';
import { ReminderSkillPanel, type ReminderSkillPanelProps } from './ReminderSkillPanel';
import { SkillTreeView, type SkillDetailPage } from './SkillTreeView';
import { StyledSelect } from './settings/StyledSelect';
import type { WakeVoiceCardProps } from './WakeVoiceCard';

type UpdateServers = (change: (current: McpServerConfig[]) => McpServerConfig[]) => void;

const FILE_CHANGES = ['files'] as const;
const SKILL_CHANGES = ['skills'] as const;

const DETAIL_META: Record<SkillDetailPage, { title: string; subtitle: string }> = {
  reminders: { title: 'Reminders', subtitle: 'Daily Rhythm & Care' },
  realtime: { title: 'Live Voice', subtitle: 'Dance, Audio & Voice' },
  files: { title: 'File Manager', subtitle: 'Settings, Art & Files' },
  'agent-skills': { title: 'Agent Skills', subtitle: 'Agent Skills & External MCP' },
  'external-mcp': { title: 'External MCP', subtitle: 'Agent Skills & External MCP' },
};

export interface SkillLibraryTabProps extends ReminderSkillPanelProps {
  servers: McpServerConfig[];
  companionSkills: CompanionSkillStates;
  onUpdateServers: UpdateServers;
  onToggleCompanionSkill: (id: CompanionSkillId) => void;
  voice: ReturnType<typeof useRealtimeSkill>;
  hasRealtimeModel: boolean;
  hasChatModel: boolean;
  voiceBlocked: boolean;
  wakeVoice: WakeVoiceCardProps;
  runSkill: (id: string) => Promise<number>;
  runAgentSkill: (skill: AgentSkillRun, task: string) => boolean;
  skillErrors: Record<string, string>;
  onOpenBrain: () => void;
}

export function SkillLibraryTab({
  servers, companionSkills, onUpdateServers, onToggleCompanionSkill, voice,
  hasRealtimeModel, hasChatModel, voiceBlocked, onOpenBrain, runSkill, runAgentSkill, skillErrors, ...reminderProps
}: SkillLibraryTabProps) {
  const { t } = useI18n();
  const bridge = window.terpsi;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [detailPage, setDetailPage] = useState<SkillDetailPage | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<McpServerConfig | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const busy = useRef(false);
  const activeRun = useRef<{ id: string } | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const { data: fileSkillData } = useCompanionResource(bridge.getFileSkill, FILE_CHANGES);
  const { data: agentSkillsData } = useCompanionResource(bridge.listAgentSkills, SKILL_CHANGES);

  const external = servers.filter((server) => server.transport !== 'builtin');
  const reminderServer = servers.find((server) => server.id === REMINDER_SKILL);
  const availableTools = new Set(servers.filter(({ enabled }) => enabled).flatMap((server) => getSkillChatTools(server).map(({ name }) => name)));

  useEffect(() => {
    containerRef.current?.ownerDocument.defaultView?.scrollTo({ top: 0 });
  }, [detailPage]);

  function report(text: string) {
    setError('');
    setStatus(text);
  }

  function toggleServer(server: McpServerConfig) {
    if (server.enabled && activeRun.current?.id === server.id) {
      activeRun.current = null;
      setRunningId(null);
    }
    onUpdateServers((current) => current.map((entry) => entry.id === server.id ? { ...entry, enabled: !entry.enabled } : entry));
    report(server.enabled ? restingSkillText(server.name) : awakeSkillText(server.name));
  }

  async function runManually(server: McpServerConfig) {
    if (activeRun.current) return;
    const run = { id: server.id };
    activeRun.current = run;
    setRunningId(server.id);
    report(t('Calling "{name}"...', { name: server.name }));
    try {
      const count = await runSkill(server.id);
      if (activeRun.current === run) {
        report(count
          ? t('"{name}" completed {count} actions.', { name: server.name, count })
          : t('"{name}" responded.', { name: server.name }));
      }
    } catch (cause) {
      if (activeRun.current === run) {
        setStatus(t('"{name}" could not help just now.', { name: server.name }));
        setError(cause instanceof Error ? cause.message : t('Skill execution failed.'));
      }
    } finally {
      if (activeRun.current === run) {
        activeRun.current = null;
        setRunningId(null);
      }
    }
  }

  async function loadPackage(file: File) {
    setStatus('');
    setError('');
    setPreview(null);
    try {
      if (file.size > 65_536) throw new Error(t('Skill package exceeds 64 KB.'));
      setPreview(parseSkillPackage(await file.text()));
    } catch (cause) {
      setStatus(t('Could not read this skill package.'));
      setError(cause instanceof Error ? cause.message : t('Unable to read skill package.'));
    }
  }

  async function sync(server: McpServerConfig, mode: 'refresh' | 'package' | 'manual' = 'refresh') {
    if (busy.current || server.transport === 'builtin') return;
    const add = mode !== 'refresh';
    const replaces = servers.find((entry) => entry.id === server.id);
    if (add && !replaces && external.length >= MAX_EXTERNAL_SKILLS) {
      setError(t('Skill library is full. Please remove an external skill first.'));
      return;
    }
    busy.current = true;
    setWorking(server.id);
    report(t('Syncing tools for "{name}"...', { name: server.name }));
    try {
      const result = await window.terpsi.probeMcp({
        transport: server.transport, endpoint: server.endpoint,
        headers: server.headers, command: server.command, args: server.args,
      });
      if (!result.ok) throw new Error(result.error ?? t('Connection failed'));
      if (!result.tools?.length) throw new Error(t('Server did not expose any usable MCP tools.'));
      const discovered = result.tools;
      const eventTool = server.skillHost?.eventTool;
      if (eventTool && !discovered.some((tool) => tool.name === eventTool)) {
        throw new Error(t('Server does not expose declared event tool "{tool}".', { tool: eventTool }));
      }
      onUpdateServers((current) => add
        ? [...current.filter((entry) => entry.id !== server.id), { ...server, enabled: true, status: 'connected', tools: discovered }]
        : current.map((entry) => entry.id === server.id ? { ...entry, status: 'connected', tools: discovered } : entry));
      if (add) setPreview(null);
      report(add ? awakeSkillText(server.name) : t('"{name}" synced {count} tools.', { name: server.name, count: discovered.length }));
    } catch (cause) {
      setStatus(mode === 'manual'
        ? t('Saved connection for "{name}". You can sync it again later.', { name: server.name })
        : t('Could not connect to "{name}" just now.', { name: server.name }));
      setError(cause instanceof Error ? cause.message : t('MCP connection failed.'));
      if (mode === 'manual') onUpdateServers((current) => [...current, { ...server, status: 'error' }]);
      if (mode === 'refresh') onUpdateServers((current) => current.map((entry) => entry.id === server.id ? { ...entry, status: 'error' } : entry));
    } finally {
      busy.current = false;
      setWorking(null);
    }
  }

  const agentSummary = {
    total: agentSkillsData?.length ?? 0,
    awake: agentSkillsData?.filter((item) => item.enabled).length ?? 0,
    drafts: agentSkillsData?.filter((item) => Boolean(item.draft)).length ?? 0,
  };
  const externalSummary = {
    servers: external.length,
    awake: external.filter((item) => item.enabled).length,
    tools: external.reduce((sum, item) => sum + item.tools.length, 0),
  };

  if (detailPage === null) {
    return (
      <div ref={containerRef} className="settings-stack">
        {status && <p className="skill-status" role="status">{status}</p>}
        {error && <details className="skill-error"><summary>{t('View Details')}</summary><p>{error}</p></details>}
        <SkillTreeView
          servers={servers}
          companionSkills={companionSkills}
          pendingReminderCount={reminderProps.reminders.filter((r) => !r.triggered).length}
          voicePhase={voice.phase}
          fileSkillRoot={fileSkillData?.root ?? null}
          agentSkillSummary={agentSummary}
          externalMcpSummary={externalSummary}
          onToggleServer={toggleServer}
          onToggleCompanionSkill={(id) => {
            const enabled = companionSkills[id];
            onToggleCompanionSkill(id);
            const localizedName = t(COMPANION_SKILLS[id].name);
            report(enabled ? restingSkillText(localizedName) : awakeSkillText(localizedName));
          }}
          onOpenDetail={setDetailPage}
        />
      </div>
    );
  }

  const detailMeta = DETAIL_META[detailPage];

  return (
    <div ref={containerRef} className="settings-stack">
      <div className="skill-subpage-bar">
        <button type="button" className="desktop-secondary desktop-compact-btn" onClick={() => setDetailPage(null)}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('Back to Skill Tree')}
        </button>
        <div className="skill-subpage-crumb">
          <span className="skill-subpage-parent">{t('Skill Tree')}</span>
          <span aria-hidden="true">/</span>
          <strong>{t(detailMeta.title)}</strong>
        </div>
        {detailPage === 'reminders' && reminderServer && (
          <button
            type="button"
            className={reminderServer.enabled ? 'desktop-secondary desktop-compact-btn' : 'desktop-primary desktop-compact-btn'}
            onClick={() => toggleServer(reminderServer)}
          >
            {reminderServer.enabled ? t('Pause Reminders') : t('Awaken Reminders')}
          </button>
        )}
        {detailPage === 'realtime' && (
          <button
            type="button"
            className={companionSkills.realtime ? 'desktop-secondary desktop-compact-btn' : 'desktop-primary desktop-compact-btn'}
            onClick={() => {
              const enabled = companionSkills.realtime;
              onToggleCompanionSkill('realtime');
              report(enabled ? t('Live Voice paused.') : t('Live Voice awakened.'));
            }}
          >
            {companionSkills.realtime ? t('Pause Live Voice') : t('Awaken Live Voice')}
          </button>
        )}
      </div>

      {status && <p className="skill-status" role="status">{status}</p>}
      {error && <details className="skill-error"><summary>{t('View Details')}</summary><p>{error}</p></details>}

      {detailPage === 'reminders' && (
        <section className="settings-section" aria-label={t('Reminders')}>
          <div className="settings-section-head">
            <div>
              <h2 className="settings-heading"><BellRing size={15} aria-hidden="true" /> {t('Reminders')}</h2>
              <p className="settings-note">{t(detailMeta.subtitle)}</p>
            </div>
            <span className={`settings-badge ${reminderServer?.enabled ? 'settings-badge-gold' : 'settings-badge-muted'}`}>
              {reminderServer?.enabled ? t('Awakened') : t('Paused')}
            </span>
          </div>
          {reminderServer?.enabled
            ? <ReminderSkillPanel {...reminderProps} />
            : <p className="settings-empty">{t('Reminders are paused. Click "Awaken Reminders" above to create and manage timers.')}</p>}
        </section>
      )}

      {detailPage === 'realtime' && (
        <section className="settings-section" aria-label={t('Live Voice')}>
          <div className="settings-section-head">
            <div>
              <h2 className="settings-heading"><PhoneCall size={15} aria-hidden="true" /> {t('Live Voice')}</h2>
              <p className="settings-note">{t(detailMeta.subtitle)}</p>
            </div>
            <span className={`settings-badge ${companionSkills.realtime ? 'settings-badge-green' : 'settings-badge-muted'}`}>
              {voice.phase === 'live' ? t('In Call') : companionSkills.realtime ? t('Awakened') : t('Paused')}
            </span>
          </div>
          {companionSkills.realtime ? (
            <div className="skill-details">
              <div className="skill-actions">
                {voice.phase !== 'idle'
                  ? <button type="button" className="desktop-secondary" onClick={() => voice.stop()}>{t('End Call')}</button>
                  : hasRealtimeModel
                    ? <button type="button" className="desktop-primary" disabled={voiceBlocked} onClick={() => void voice.start()}>{t('Start Call')}</button>
                    : <button type="button" className="desktop-secondary" onClick={onOpenBrain}>{t('Configure Realtime Model')}</button>}
                <span className="settings-note" role="status">
                  {voice.phase === 'live' ? t('Listening—interrupt anytime.')
                    : voice.phase === 'connecting' ? t('Connecting voice call…')
                      : voiceBlocked ? t('Wake your companion and return to desktop to start a call.') : t('Ready for low-latency voice chat.')}
                </span>
              </div>
              {voice.caption && <p className="skill-caption">{voice.caption}</p>}
              {voice.error && <details className="skill-error"><summary>{t('Connection failed — View Details')}</summary><p>{voice.error}</p></details>}
            </div>
          ) : (
            <p className="settings-empty">{t('Live Voice is paused. Click "Awaken Live Voice" above to enable calls.')}</p>
          )}
        </section>
      )}

      {detailPage === 'files' && <FileSkillCard hasChatModel={hasChatModel} />}

      {detailPage === 'agent-skills' && (
        <AgentSkillSection availableTools={availableTools} hasChatModel={hasChatModel} onRun={runAgentSkill} />
      )}

      {detailPage === 'external-mcp' && (
        <>
          {preview && (
            <section className="settings-section skill-preview" aria-label={t('Skill Preview')}>
              <h2 className="settings-heading">{preview.name} · v{preview.skillVersion}</h2>
              {preview.description && <p className="settings-note">{preview.description}</p>}
              <p className="settings-note">{t('Awakening connects this MCP service and grants the capabilities below.')}</p>
              <p className="skill-endpoint">{preview.endpoint}</p>
              {preview.skillHost && <SkillPermissions host={preview.skillHost} />}
              <div className="skill-actions">
                <button type="button" className="desktop-primary" disabled={working !== null} onClick={() => void sync(preview, 'package')}>
                  {external.some((item) => item.id === preview.id) ? t('Update & Awaken') : t('Confirm Awaken')}
                </button>
                <button type="button" className="desktop-secondary" disabled={working !== null} onClick={() => setPreview(null)}>{t('Cancel')}</button>
              </div>
            </section>
          )}

          <section className="settings-section" aria-label={t('External MCP')}>
            <div className="settings-section-head">
              <div>
                <h2 className="settings-heading"><Plug size={15} aria-hidden="true" /> {t('External MCP')}</h2>
                <p className="settings-note">{t('Import JSON skill packages or connect external HTTP / local Stdio MCP servers.')}</p>
              </div>
              <div className="settings-actions">
                <button type="button" className="desktop-primary" disabled={working !== null} onClick={() => picker.current?.click()}>
                  <Upload size={14} aria-hidden="true" /> {t('Import MCP Package')}
                </button>
                <input ref={picker} type="file" accept=".json,application/json" hidden
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void loadPackage(file);
                  }} />
              </div>
            </div>
            {external.length === 0 && <p className="settings-empty">{t('No external MCP servers yet. Import a JSON package above or connect manually below.')}</p>}
            {external.map((server) => (
              <div key={server.id} className="settings-row skill-external-row">
                <div className="settings-row-copy">
                  <span className="settings-row-title">{server.name}{server.skillVersion ? ` · v${server.skillVersion}` : ''}</span>
                  <p className="settings-note">{server.description || server.endpoint || server.command}</p>
                  <span className="settings-note">{server.transport.toUpperCase()} · {t('{count} tools', { count: server.tools.length })}{server.status === 'error' ? ` · ${t('Last sync failed')}` : ''}</span>
                  {server.skillHost?.eventTool && (
                    <details className="skill-details">
                      <summary>{t('Host Capabilities & Events')}</summary>
                      <SkillPermissions host={server.skillHost} />
                    </details>
                  )}
                  {server.enabled && skillErrors[server.id] && (
                    <details className="skill-error"><summary>{t('Latest Skill Error')}</summary><p>{skillErrors[server.id]}</p></details>
                  )}
                </div>
                <div className="skill-actions">
                  {server.enabled && server.skillHost?.eventTool && (
                    <button type="button" className="desktop-primary" disabled={runningId !== null || working !== null}
                      aria-label={`${t('Run Skill')} ${server.name}`} onClick={() => void runManually(server)}>
                      {runningId === server.id ? t('Running…') : t('Run Skill')}
                    </button>
                  )}
                  <button type="button" className="desktop-secondary" disabled={working !== null} onClick={() => void sync(server)}>
                    <RefreshCw size={13} aria-hidden="true" /> {working === server.id ? t('Syncing…') : t('Sync Tools')}
                  </button>
                  <button type="button" className="desktop-secondary" disabled={working !== null || !server.enabled && !server.tools.length}
                    aria-label={`${server.enabled ? t('Pause') : t('Awaken')} ${server.name}`} onClick={() => toggleServer(server)}>
                    {server.enabled ? t('Pause') : t('Awaken')}
                  </button>
                  <button type="button" className="desktop-secondary" disabled={working !== null} aria-label={`${t('Remove')} ${server.name}`}
                    onClick={() => {
                      if (activeRun.current?.id === server.id) {
                        activeRun.current = null;
                        setRunningId(null);
                      }
                      onUpdateServers((current) => current.filter((entry) => entry.id !== server.id));
                      report(t('Removed "{name}" from skills.', { name: server.name }));
                    }}>{t('Remove')}</button>
                </div>
              </div>
            ))}
            <McpConfiguration servers={external} disabled={working !== null}
              onAdd={(server) => void sync(server, 'manual')}
              onReplace={(next) => {
                onUpdateServers((current) => [
                  ...current.filter((entry) => entry.transport === 'builtin' || entry.id.startsWith(EXTERNAL_SKILL_PREFIX)),
                  ...next,
                ]);
                report(t('MCP configuration saved. Sync tools to awaken.'));
              }} />
          </section>
        </>
      )}
    </div>
  );
}

function SkillPermissions({ host }: { host: NonNullable<McpServerConfig['skillHost']> }) {
  const { t } = useI18n();
  return (
    <div className="skill-details">
      <ul className="settings-note list-disc pl-5" aria-label={t('Available Capabilities')}>
        {host.capabilities.map((capability) => <li key={capability}>{t(SKILL_CAPABILITY_LABELS[capability])}</li>)}
      </ul>
      {host.events.length > 0 && (
        <p className="settings-note">
          {t('Auto-receives events: {events}.', { events: host.events.map((event) => t(SKILL_EVENT_LABELS[event])).join(', ') })}
        </p>
      )}
    </div>
  );
}

function McpConfiguration({ servers, disabled, onAdd, onReplace }: {
  servers: McpServerConfig[];
  disabled: boolean;
  onAdd: (server: McpServerConfig) => void;
  onReplace: (servers: McpServerConfig[]) => void;
}) {
  const { t } = useI18n();
  const prefix = useId();
  const [transport, setTransport] = useState<'http' | 'stdio'>('http');
  const [json, setJson] = useState('');
  const [error, setError] = useState('');

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (key: string) => String(form.get(key) ?? '').trim();
    const name = read('name');
    if (!name) return;
    const token = read('token');
    onAdd({
      id: `mcp_${crypto.randomUUID()}`,
      name,
      transport,
      enabled: false,
      description: read('description'),
      tools: [],
      ...(transport === 'http'
        ? { endpoint: read('endpoint'), ...(token ? { headers: { Authorization: /^Bearer /i.test(token) ? token : `Bearer ${token}` } } : {}) }
        : { command: read('command'), args: read('args').split(/\s+/).filter(Boolean) }),
    });
  }

  return (
    <details className="skill-details">
      <summary>{t('Connect MCP Manually')}</summary>
      <form className="settings-grid-2 skill-config-form" onSubmit={add}>
        <label className="settings-field">{t('Server Name')}<input name="name" required maxLength={80} /></label>
        <div className="settings-field">
          <label htmlFor="mcp-manual-transport">{t('Transport')}</label>
          <StyledSelect
            id="mcp-manual-transport"
            value={transport}
            options={[
              { value: 'http', label: 'HTTP / SSE' },
              { value: 'stdio', label: t('Local Stdio Command') },
            ]}
            onChange={(value) => setTransport(value === 'stdio' ? 'stdio' : 'http')}
          />
        </div>
        {transport === 'http' ? (
          <>
            <label className="settings-field">{t('MCP Endpoint')}<input name="endpoint" type="url" required spellCheck={false} /></label>
            <label className="settings-field">{t('Bearer Token (optional)')}<input name="token" type="password" autoComplete="off" /></label>
          </>
        ) : (
          <>
            <label className="settings-field">{t('Command')}<input name="command" required spellCheck={false} /></label>
            <label className="settings-field">{t('Arguments (space-separated)')}<input name="args" spellCheck={false} /></label>
          </>
        )}
        <label className="settings-field">{t('Description (optional)')}<input name="description" maxLength={240} /></label>
        <button type="submit" className="desktop-secondary" disabled={disabled}>{t('Connect & Awaken')}</button>
      </form>
      <details className="skill-details">
        <summary onClick={() => setJson(serializeMcpConfig(servers.filter((server) => !server.skillVersion)))}>
          {t('Edit mcp_servers.json')}
        </summary>
        <div className="settings-field">
          <label htmlFor={prefix}>{t('MCP Configuration')}</label>
          <textarea id={prefix} rows={7} value={json} spellCheck={false} onChange={(event) => setJson(event.target.value)} />
          <p className="settings-note">{t('Applying replaces manually added connections.')}</p>
        </div>
        <button type="button" className="desktop-secondary" disabled={disabled} onClick={() => {
          const result = parseMcpConfigJson(json);
          if (!result.ok) { setError(result.error); return; }
          setError('');
          onReplace(result.servers.filter((server) => server.transport !== 'builtin' && !server.id.startsWith(EXTERNAL_SKILL_PREFIX))
            .map((server) => ({ ...server, enabled: false })));
        }}>{t('Apply Configuration')}</button>
        {error && <p className="skill-error" role="alert">{error}</p>}
      </details>
    </details>
  );
}
