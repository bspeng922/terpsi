import type { McpServerConfig, McpToolSpec } from '../types/terpsi';
import { COMPANION_SETTINGS_SKILL, getSkillChatTools, REMINDER_SKILL } from './skills';

export const DEFAULT_MCP_SERVERS: McpServerConfig[] = [
  {
    id: REMINDER_SKILL,
    name: '随身提醒',
    transport: 'builtin',
    enabled: true,
    description: '管理桌面定时事件，到点时由 Terpsi 主动敲屏挥手提醒。',
    status: 'connected',
    tools: [
      {
        name: 'create_reminder',
        description: '创建新的定时事件提醒（支持分钟/秒数）',
        requiresApproval: true,
      },
      {
        name: 'list_reminders',
        description: '查看当前待触发的桌面提醒列表',
        requiresApproval: false,
      },
      {
        name: 'delete_reminder',
        description: '取消指定的定时提醒',
        requiresApproval: true,
      },
    ],
  },
  {
    id: 'music-dj-control',
    name: '音乐小帮手',
    transport: 'builtin',
    enabled: true,
    description: '聊天时可以请我播放、暂停或切换歌曲。',
    status: 'connected',
    tools: [
      {
        name: 'control_music',
        description: '播放、暂停或切换律动曲目',
        requiresApproval: false,
      },
    ],
  },
  {
    id: 'avatar-actions',
    name: '动作与换装',
    transport: 'builtin',
    enabled: true,
    description: '聊天时可以请我换个形象，或者表演一个动作。',
    status: 'connected',
    tools: [
      {
        name: 'switch_avatar',
        description: '切换 3D 形象（Lacrimosa / Shibahu / 后藤一里 / Nanally）',
        requiresApproval: false,
      },
      {
        name: 'trigger_dance_move',
        description: '让 Terpsi 立刻做出指定预设动作（欢呼、转圈、挥手、比心等）',
        requiresApproval: false,
      },
      {
        name: 'perform_custom_motion',
        description: '表演已保存的自定义/AI动作，或根据自然语言描述现场生成并做出自定义动作',
        requiresApproval: false,
      },
    ],
  },
  {
    id: 'image-generation',
    name: '灵感画笔',
    transport: 'builtin',
    enabled: true,
    description: '选好生图模型后，可以在聊天里请我画张图。',
    status: 'connected',
    tools: [{ name: 'generate_image', description: '根据描述生成图片', requiresApproval: false }],
  },
  {
    id: COMPANION_SETTINGS_SKILL,
    name: '伙伴设定',
    transport: 'builtin',
    enabled: true,
    description: '聊天时可以给我起名字、换种性格，或调整大小、散步和朗读等习惯。',
    status: 'connected',
    tools: [{ name: 'update_companion_settings', description: '保存用户明确指定的伙伴偏好', requiresApproval: true }],
  },
];

export interface McpJsonSchema {
  mcpServers: Record<
    string,
    {
      name?: string;
      transport?: 'builtin' | 'http' | 'stdio';
      enabled?: boolean;
      url?: string;
      headers?: Record<string, string>;
      command?: string;
      args?: string[];
      description?: string;
    }
  >;
}

export function serializeMcpConfig(servers: McpServerConfig[]): string {
  const mcpServers: McpJsonSchema['mcpServers'] = Object.create(null);
  for (const srv of servers) {
    mcpServers[srv.id] = {
      name: srv.name,
      transport: srv.transport,
      enabled: srv.enabled,
      ...(srv.endpoint ? { url: srv.endpoint } : {}),
      ...(srv.headers && Object.keys(srv.headers).length > 0 ? { headers: srv.headers } : {}),
      ...(srv.command ? { command: srv.command } : {}),
      ...(srv.args && srv.args.length > 0 ? { args: srv.args } : {}),
      description: srv.description,
    };
  }
  return JSON.stringify({ mcpServers }, null, 2);
}

export function parseMcpConfigJson(
  rawJson: string,
): { ok: true; servers: McpServerConfig[] } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      error: `JSON 语法错误：${err instanceof Error ? err.message : '无法解析'}`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || !('mcpServers' in parsed)) {
    return { ok: false, error: '配置必须包含顶层 "mcpServers" 对象。' };
  }

  const rawMap = (parsed as { mcpServers: unknown }).mcpServers;
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
    return { ok: false, error: '"mcpServers" 必须是一个键值对象。' };
  }

  const builtinById = new Map(DEFAULT_MCP_SERVERS.map((s) => [s.id, s]));
  const result: McpServerConfig[] = [];

  for (const [id, entry] of Object.entries(rawMap as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') {
      return { ok: false, error: `服务 "${id}" 的配置项必须是对象。` };
    }
    const cfg = entry as Record<string, unknown>;
    const existing = builtinById.get(id);
    const transportRaw = typeof cfg.transport === 'string' ? cfg.transport : existing?.transport ?? (cfg.url ? 'http' : 'stdio');
    if (transportRaw !== 'builtin' && transportRaw !== 'http' && transportRaw !== 'stdio') {
      return { ok: false, error: `服务 "${id}" 的 transport 仅支持 builtin / http / stdio。` };
    }

    let endpoint: string | undefined;
    if (typeof cfg.url === 'string' && cfg.url.trim()) {
      try {
        const u = new URL(cfg.url.trim());
        if (u.protocol !== 'https:' && u.protocol !== 'http:') {
          return { ok: false, error: `服务 "${id}" 的 URL 必须使用 http 或 https 协议。` };
        }
        endpoint = u.toString();
      } catch {
        return { ok: false, error: `服务 "${id}" 的 URL 格式无效。` };
      }
    }

    const enabled = typeof cfg.enabled === 'boolean' ? cfg.enabled : true;
    const headers = cfg.headers && typeof cfg.headers === 'object' && !Array.isArray(cfg.headers)
      ? Object.fromEntries(
        Object.entries(cfg.headers as Record<string, unknown>)
          .filter(([k, v]) => k.trim() && typeof v === 'string')
          .map(([k, v]) => [k.trim(), v as string]),
      )
      : existing?.headers;

    result.push({
      id,
      name: typeof cfg.name === 'string' && cfg.name.trim() ? cfg.name.trim() : existing?.name ?? id,
      transport: transportRaw,
      enabled,
      endpoint,
      headers,
      command: typeof cfg.command === 'string' ? cfg.command : existing?.command,
      args: Array.isArray(cfg.args) ? cfg.args.filter((a): a is string => typeof a === 'string') : existing?.args,
      description:
        typeof cfg.description === 'string' && cfg.description.trim()
          ? cfg.description.trim()
          : existing?.description ?? '自定义扩展 MCP 服务',
      tools: transportRaw === 'builtin' ? existing?.tools ?? [] : [],
      status: enabled && transportRaw === 'builtin' ? 'connected' : 'disabled',
    });
  }

  return { ok: true, servers: result };
}

export function getActiveMcpTools(servers: McpServerConfig[]): Array<McpToolSpec & { serverId: string; serverName: string }> {
  const list: Array<McpToolSpec & { serverId: string; serverName: string }> = [];
  for (const srv of servers) {
    if (!srv.enabled) continue;
    for (const tool of getSkillChatTools(srv)) {
      list.push({ ...tool, serverId: srv.id, serverName: srv.name });
    }
  }
  return list;
}

export function requiresToolApproval(
  toolName: string,
  servers: McpServerConfig[],
  safetyModeEnabled: boolean,
): boolean {
  if (!safetyModeEnabled) return false;
  for (const srv of servers) {
    const match = srv.tools.find((t) => t.name === toolName);
    if (match) return match.requiresApproval;
  }
  return true;
}
