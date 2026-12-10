/**
 * SkillTreeView — Game-inspired 3x3 RPG core talent tree (陪伴守候系 / 声律表现系 / 创意助理系)
 * plus converging bottom extension nodes (Agent 技能包 & 外来 MCP 技能).
 * All detailed configuration and management open cleanly in dedicated Level-2 pages.
 *
 * CALLING SPEC:
 *   export type SkillDetailPage = 'reminders' | 'realtime' | 'files' | 'agent-skills' | 'external-mcp'
 *   <SkillTreeView ...props />
 *   Side effects: Invokes onToggleServer / onToggleCompanionSkill / onOpenDetail callbacks.
 */
import {
  Activity,
  BellRing,
  ChevronRight,
  Clock,
  FolderOpen,
  Music,
  Paintbrush,
  PhoneCall,
  Plug,
  Sliders,
  Sparkles,
  UserRound,
  Wand2,
} from 'lucide-react';
import {
  COMPANION_SKILLS,
  COMPANION_SETTINGS_SKILL,
  REMINDER_SKILL,
  type CompanionSkillId,
  type CompanionSkillStates,
} from '../engine/skills';
import { useI18n } from '../i18n';
import type { McpServerConfig } from '../types/terpsi';

export type SkillDetailPage = 'reminders' | 'realtime' | 'files' | 'agent-skills' | 'external-mcp';

interface SkillTreeViewProps {
  servers: McpServerConfig[];
  companionSkills: CompanionSkillStates;
  pendingReminderCount: number;
  voicePhase: 'idle' | 'connecting' | 'live';
  fileSkillRoot: string | null;
  agentSkillSummary: { awake: number; total: number; drafts: number };
  externalMcpSummary: { servers: number; awake: number; tools: number };
  onToggleServer: (server: McpServerConfig) => void;
  onToggleCompanionSkill: (id: CompanionSkillId) => void;
  onOpenDetail: (page: SkillDetailPage) => void;
}

interface TreeNodeData {
  id: string;
  tier: string;
  name: string;
  description: string;
  enabled: boolean;
  icon: typeof Sparkles;
  badgeText?: string;
  detailPage?: SkillDetailPage;
  detailLabel?: string;
  onToggle?: () => void;
}

interface TreeBranch {
  id: string;
  title: string;
  subtitle: string;
  tone: 'amber' | 'rose' | 'olive';
  nodes: TreeNodeData[];
}

function shortFolderName(root: string): string {
  const parts = root.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts.at(-1) || root;
}

export function SkillTreeView({
  servers,
  companionSkills,
  pendingReminderCount,
  voicePhase,
  fileSkillRoot,
  agentSkillSummary,
  externalMcpSummary,
  onToggleServer,
  onToggleCompanionSkill,
  onOpenDetail,
}: SkillTreeViewProps) {
  const { t } = useI18n();
  const builtinById = new Map(servers.filter((s) => s.transport === 'builtin').map((s) => [s.id, s]));

  const SKILL_NAME_KEYS: Record<string, string> = {
    [REMINDER_SKILL]: 'Reminders',
    'avatar-actions': 'Poses & Avatars',
    'music-dj-control': 'Music DJ',
    [COMPANION_SETTINGS_SKILL]: 'Companion Settings',
    'image-generation': 'Image Brush',
    hourly: 'Hourly Chime',
    stretch: 'Stretch Break',
    realtime: 'Live Voice',
  };
  const SKILL_DESC_KEYS: Record<string, string> = {
    [REMINDER_SKILL]: 'Create, list, and cancel timed desktop reminders with knock-screen alerts.',
    'avatar-actions': 'Switch 3D avatars and trigger poses, emotions, or dance moves via chat.',
    'music-dj-control': 'Control playback, switch tracks, and sync dance energy to music.',
    [COMPANION_SETTINGS_SKILL]: 'Adjust companion name, persona, scale, lighting, and habits in chat.',
    'image-generation': 'Generate illustrations directly in the speech bubble using your image model.',
    hourly: 'Send gentle hourly time chimes when not busy or in quiet mode.',
    stretch: 'Remind you to stretch and rest after extended desk sessions.',
    realtime: 'Low-latency bidirectional WebRTC voice conversation with interruption.',
  };

  const serverNode = (
    id: string,
    tier: string,
    icon: typeof Sparkles,
    extra?: Pick<TreeNodeData, 'badgeText' | 'detailPage' | 'detailLabel'>,
  ): TreeNodeData | null => {
    const server = builtinById.get(id);
    if (!server) return null;
    return {
      id: server.id,
      tier,
      name: SKILL_NAME_KEYS[server.id] ? t(SKILL_NAME_KEYS[server.id]) : server.name,
      description: SKILL_DESC_KEYS[server.id] ? t(SKILL_DESC_KEYS[server.id]) : server.description,
      enabled: server.enabled,
      icon,
      ...extra,
      onToggle: () => onToggleServer(server),
    };
  };

  const companionNode = (
    id: CompanionSkillId,
    tier: string,
    icon: typeof Sparkles,
    extra?: Pick<TreeNodeData, 'badgeText' | 'detailPage' | 'detailLabel'>,
  ): TreeNodeData => {
    const meta = COMPANION_SKILLS[id];
    return {
      id,
      tier,
      name: SKILL_NAME_KEYS[id] ? t(SKILL_NAME_KEYS[id]) : meta.name,
      description: SKILL_DESC_KEYS[id] ? t(SKILL_DESC_KEYS[id]) : meta.description,
      enabled: companionSkills[id],
      icon,
      ...extra,
      onToggle: () => onToggleCompanionSkill(id),
    };
  };

  const fileNode: TreeNodeData = {
    id: 'file-skill',
    tier: 'III',
    name: t('File Manager'),
    description: fileSkillRoot
      ? `${shortFolderName(fileSkillRoot)}`
      : t('Settings, Art & Files'),
    enabled: Boolean(fileSkillRoot),
    icon: FolderOpen,
    detailPage: 'files',
    detailLabel: fileSkillRoot ? t('Workspace') : t('Authorize'),
  };

  const branches: TreeBranch[] = [
    {
      id: 'companion',
      title: t('Companionship'),
      subtitle: t('Daily Rhythm & Care'),
      tone: 'amber',
      nodes: [
        serverNode(REMINDER_SKILL, 'I', BellRing, {
          badgeText: pendingReminderCount > 0 ? `${pendingReminderCount}` : undefined,
          detailPage: 'reminders',
          detailLabel: t('Manage'),
        }),
        companionNode('hourly', 'II', Clock),
        companionNode('stretch', 'III', Activity),
      ].filter((n): n is TreeNodeData => n !== null),
    },
    {
      id: 'expression',
      title: t('Music & Expression'),
      subtitle: t('Dance, Audio & Voice'),
      tone: 'rose',
      nodes: [
        serverNode('avatar-actions', 'I', UserRound),
        serverNode('music-dj-control', 'II', Music),
        companionNode('realtime', 'III', PhoneCall, {
          badgeText: voicePhase === 'live' ? t('Awakened') : undefined,
          detailPage: 'realtime',
          detailLabel: t('Voice Panel'),
        }),
      ].filter((n): n is TreeNodeData => n !== null),
    },
    {
      id: 'assistant',
      title: t('Creative & Utility'),
      subtitle: t('Settings, Art & Files'),
      tone: 'olive',
      nodes: [
        serverNode(COMPANION_SETTINGS_SKILL, 'I', Sliders),
        serverNode('image-generation', 'II', Paintbrush),
        fileNode,
      ].filter((n): n is TreeNodeData => n !== null),
    },
  ];

  const coreNodes = branches.flatMap((b) => b.nodes);
  const awakeCount = coreNodes.filter((n) => n.enabled).length;
  const progressPct = coreNodes.length ? Math.round((awakeCount / coreNodes.length) * 100) : 0;

  return (
    <section className="settings-section skill-tree-card" aria-label={t('Ability Skill Tree')}>
      <div className="skill-tree-top">
        <div className="skill-tree-core">
          <span className="skill-tree-core-icon" aria-hidden="true">
            <Wand2 size={17} />
          </span>
          <div>
            <h2 className="settings-heading">{t('Ability Skill Tree')}</h2>
            <p className="settings-note">{t('Awaken core abilities across three branches; open nodes with a chevron to configure details.')}</p>
          </div>
        </div>
        <div className="skill-tree-progress">
          <div className="skill-tree-progress-text">
            <span>{t('Core Awakened')}</span>
            <strong className="font-mono-tabular">{awakeCount} / {coreNodes.length}</strong>
          </div>
          <div className="skill-tree-bar" role="progressbar" aria-valuenow={awakeCount} aria-valuemin={0} aria-valuemax={coreNodes.length}>
            <div className="skill-tree-bar-fill" style={{ transform: `scaleX(${progressPct / 100})` }} />
          </div>
        </div>
      </div>

      <div className="skill-tree-trunk" aria-hidden="true" />

      <div className="skill-tree-branches">
        {branches.map((branch) => {
          const branchAwake = branch.nodes.filter((n) => n.enabled).length;
          return (
            <div key={branch.id} className={`skill-branch is-${branch.tone}`}>
              <div className="skill-branch-head">
                <div>
                  <h3 className="skill-branch-title">{branch.title}</h3>
                  <span className="skill-branch-sub">{branch.subtitle}</span>
                </div>
                <span className="skill-branch-count font-mono-tabular">{branchAwake}/{branch.nodes.length}</span>
              </div>

              <div className="skill-branch-nodes">
                {branch.nodes.map((node, index) => {
                  const Icon = node.icon;
                  const prevAwake = index > 0 && branch.nodes[index - 1].enabled;
                  return (
                    <div key={node.id} className="skill-node-slot">
                      {index > 0 && (
                        <div className={`skill-connector${prevAwake && node.enabled ? ' is-lit' : ''}`} aria-hidden="true" />
                      )}
                      <div className={`skill-node${node.enabled ? ' is-awake' : ''}`}>
                        <div className="skill-node-main">
                          <span className="skill-node-orb" aria-hidden="true">
                            <Icon size={15} />
                            <em className="skill-node-tier">{node.tier}</em>
                          </span>
                          <div className="skill-node-copy">
                            <div className="skill-node-title-row">
                              <span className="skill-node-name">{node.name}</span>
                              <span className={`skill-node-pill${node.enabled ? ' is-awake' : ''}`}>
                                {node.badgeText ?? (node.enabled ? t('Awakened') : t('Paused'))}
                              </span>
                            </div>
                            <p className="skill-node-desc">{node.description}</p>
                          </div>
                        </div>
                        <div className="skill-node-footer">
                          {node.onToggle && (
                            <button
                              type="button"
                              className={node.enabled ? 'desktop-secondary desktop-compact-btn' : 'desktop-primary desktop-compact-btn'}
                              aria-label={`${node.enabled ? t('Pause') : t('Awaken')} ${node.name}`}
                              onClick={node.onToggle}
                            >
                              {node.enabled ? t('Pause') : t('Awaken')}
                            </button>
                          )}
                          {node.detailPage && (
                            <button
                              type="button"
                              className={!node.onToggle && !node.enabled ? 'desktop-primary desktop-compact-btn' : 'desktop-secondary desktop-compact-btn'}
                              onClick={() => onOpenDetail(node.detailPage!)}
                            >
                              {node.detailLabel ?? t('Manage Skills')}
                              <ChevronRight size={13} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Converging Extension Tier: Agent Skills & External MCP */}
      <div className="skill-ext-divider" aria-hidden="true">
        <span>{t('Extensions')}</span>
      </div>

      <div className="skill-ext-grid">
        <button
          type="button"
          className={`skill-ext-node${agentSkillSummary.awake > 0 ? ' is-awake' : ''}`}
          onClick={() => onOpenDetail('agent-skills')}
        >
          <span className="skill-ext-orb is-purple" aria-hidden="true">
            <Sparkles size={16} />
          </span>
          <div className="skill-ext-copy">
            <div className="skill-node-title-row">
              <span className="skill-node-name">{t('Agent Skills')}</span>
              <span className={`settings-badge ${agentSkillSummary.awake > 0 ? 'settings-badge-gold' : 'settings-badge-muted'}`}>
                {agentSkillSummary.awake > 0 ? `${agentSkillSummary.awake} / ${agentSkillSummary.total}` : '0'}
              </span>
            </div>
            <p className="skill-node-desc">{t('Agent Skills & External MCP')}</p>
          </div>
          <span className="skill-ext-enter" aria-hidden="true">
            {t('Manage Skills')} <ChevronRight size={14} />
          </span>
        </button>

        <button
          type="button"
          className={`skill-ext-node${externalMcpSummary.awake > 0 ? ' is-awake' : ''}`}
          onClick={() => onOpenDetail('external-mcp')}
        >
          <span className="skill-ext-orb is-teal" aria-hidden="true">
            <Plug size={16} />
          </span>
          <div className="skill-ext-copy">
            <div className="skill-node-title-row">
              <span className="skill-node-name">{t('External MCP')}</span>
              <span className={`settings-badge ${externalMcpSummary.awake > 0 ? 'settings-badge-green' : 'settings-badge-muted'}`}>
                {externalMcpSummary.servers > 0
                  ? `${externalMcpSummary.awake}/${externalMcpSummary.servers} · ${externalMcpSummary.tools}`
                  : '0'}
              </span>
            </div>
            <p className="skill-node-desc">{t('Agent Skills & External MCP')}</p>
          </div>
          <span className="skill-ext-enter" aria-hidden="true">
            {t('Manage MCP')} <ChevronRight size={14} />
          </span>
        </button>
      </div>
    </section>
  );
}
