/**
 * AiTools — Built-in tool definitions, argument validator, external schema sanitizer,
 * and strict Agent Skill `allowed-tools` enforcement.
 *
 * CALLING SPEC:
 *   ALL_DANCE_MOVES: readonly string[]
 *   BUILTIN_TOOLS: ToolSpec[]
 *   LOAD_SKILL: ToolSpec
 *   READ_SKILL_REFERENCE: ToolSpec
 *   validToolArgs(toolSpec, args) -> boolean
 *   sanitizeExternalTool(ext, idx) -> ToolSpec | null
 *   filterToolsByAllowed(tools, allowedToolsSpec) -> ToolSpec[]
 *   Side effects: None (pure deterministic validation/transformation).
 */
import { PRESET_ACTION_IDS } from './motion-format.mjs';
import { MAX_PET_SCALE, MIN_PET_SCALE } from './pet-layout.mjs';

function clean(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function schema(properties = {}, required = []) {
  return { type: 'object', properties, required, additionalProperties: false };
}

const string = { type: 'string' };
const number = { type: 'number', minimum: 3, maximum: 31536000 };
const choices = (...values) => ({ type: 'string', enum: values });

export const ALL_DANCE_MOVES = [...PRESET_ACTION_IDS];

export const BUILTIN_TOOLS = [
  ['desktop-reminders', 'create_reminder', '创建桌面提醒。若用户提到具体时间点（如明天早上9点、今晚8点半、下周一10点），请优先传入 trigger_at（格式 YYYY-MM-DD HH:mm，基于当前本地时间计算）；若说相对时长（如5分钟后），传入 delay_seconds。', schema({
    title: string,
    trigger_at: string,
    delay_seconds: number,
  }, ['title'])],
  ['desktop-reminders', 'list_reminders', '查询待触发的桌面提醒。', schema()],
  ['desktop-reminders', 'delete_reminder', '按标题关键词取消一条待触发提醒。', schema({ title_keyword: string }, ['title_keyword'])],
  ['music-dj-control', 'control_music', '播放、暂停或切换内置曲目。', schema({
    action: choices('play', 'pause', 'switch_track'),
    track_id: choices('midnight-lyre', 'starlight-chorus', 'velvet-dusk', 'hyper-muse'),
  }, ['action'])],
  ['avatar-actions', 'switch_avatar', '切换搭子的 3D 形象。', schema({ avatar_id: choices('lacrimosa', 'shibahu', 'hitori', 'nanally') }, ['avatar_id'])],
  ['avatar-actions', 'trigger_dance_move', '表演一个 3D 预设动作。', schema({
    move: choices(...ALL_DANCE_MOVES),
  }, ['move'])],
  ['avatar-actions', 'perform_custom_motion', '表演已保存的自定义/AI动作或编舞（传入 motion_id），或根据自然语言描述现场生成并做出一个新动作（传入 custom_description）。', schema({
    motion_id: { type: 'string', maxLength: 120 },
    custom_description: { type: 'string', maxLength: 300 },
  })],
  ['image-generation', 'generate_image', '当用户要求画图或生成图片时，调用默认生图模型生成图片。', schema({ prompt: string }, ['prompt'])],
  ['companion-settings', 'update_companion_settings', '保存用户明确要求修改的伙伴设定。仅提交要改的字段。性格可选缪斯舞伴、效率管家、毒舌鼓励师、元气偶像、慵懒猫系或自定义。scale 使用小数，如 120% 传 1.2。', {
    ...schema({
      name: { type: 'string', minLength: 1, maxLength: 32, pattern: '^[^\\r\\n]+$' },
      persona: choices('muse', 'assistant', 'tsundere', 'energetic', 'chill', 'custom'),
      scale: { type: 'number', minimum: MIN_PET_SCALE, maximum: MAX_PET_SCALE },
      quiet_companion: { type: 'boolean' },
      roam_enabled: { type: 'boolean' },
      auto_speak: { type: 'boolean' },
      audio_glow: { type: 'boolean' },
    }),
    minProperties: 1,
  }],
  ['memory', 'record_user_habit', '当用户在对话或互动中流露出习惯、作息、偏好或反馈时，记录一条简短的用户画像笔记。', schema({
    category: choices('habit', 'feedback', 'preference'),
    note: string,
  }, ['category', 'note'])],
].map(([group, name, description, parameters]) => ({ group, name, description, parameters }));

export const LOAD_SKILL = {
  name: 'load_agent_skill',
  description: '当当前用户请求匹配已觉醒技能时，先读取该技能的步骤。',
  parameters: schema({ id: { type: 'string', maxLength: 64 } }, ['id']),
};

export const REALTIME_ACTION_TOOLS = BUILTIN_TOOLS
  .filter(({ name }) => name === 'trigger_dance_move' || name === 'perform_custom_motion')
  .map(({ name, description, parameters }) => ({ type: 'function', name, description, parameters }));

export const READ_SKILL_REFERENCE = {
  name: 'read_skill_reference',
  description: '按技能所列的相对路径读取完成任务所需的参考资料，每次调用读取一份。',
  parameters: schema({ path: { type: 'string', maxLength: 240 } }, ['path']),
};

const MAX_EXTERNAL_SCHEMA_CHARS = 4096;

export function sanitizeExternalTool(ext, idx) {
  if (!ext || typeof ext.name !== 'string' || typeof ext.serverId !== 'string') return null;
  const safeName = `ext_${idx}_${ext.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)}`;
  let parameters = { type: 'object', properties: {} };
  if (ext.inputSchema && typeof ext.inputSchema === 'object' && !Array.isArray(ext.inputSchema)) {
    const serialized = JSON.stringify(ext.inputSchema);
    if (serialized.length <= MAX_EXTERNAL_SCHEMA_CHARS) {
      parameters = ext.inputSchema;
    }
  }
  return {
    group: 'external',
    external: true,
    serverId: ext.serverId,
    originalName: ext.name,
    name: safeName,
    description: `[第三方MCP:${clean(ext.serverName, 32) || ext.serverId}] ${clean(ext.description, 200) || ext.name}`,
    parameters,
  };
}

export function filterToolsByAllowed(tools, allowedToolsSpec) {
  const raw = typeof allowedToolsSpec === 'string' ? allowedToolsSpec.trim() : '';
  if (!raw) return tools;
  const allowed = new Set(
    raw.split(/[\s,]+/u).map((token) => token.trim().toLowerCase()).filter(Boolean),
  );
  if (allowed.size === 0 || allowed.has('*')) return tools;
  return tools.filter((tool) => {
    if (tool.name === LOAD_SKILL.name || tool.name === READ_SKILL_REFERENCE.name) return true;
    const names = [tool.name, tool.originalName, tool.group].filter(Boolean).map((n) => n.toLowerCase());
    return names.some((n) => allowed.has(n));
  });
}

export function validToolArgs(toolSpec, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
  if (toolSpec.external) return JSON.stringify(args).length <= 16_384;
  const { properties, required, minProperties = 0 } = toolSpec.parameters;
  if (Object.keys(args).length < minProperties) return false;
  const validFields = required.every((name) => Object.hasOwn(args, name)) && Object.entries(args).every(([name, value]) => {
    if (!Object.hasOwn(properties, name)) return false;
    const rule = properties[name];
    if (rule.enum) return rule.enum.includes(value);
    if (rule.type === 'string') {
      return typeof value === 'string' && Boolean(value.trim()) && (rule.maxLength ? value.trim().length <= rule.maxLength : value.length <= 500)
        && (!rule.pattern || new RegExp(rule.pattern, 'u').test(value.trim()));
    }
    if (rule.type === 'boolean') return typeof value === 'boolean';
    return typeof value === 'number' && Number.isFinite(value) && value >= rule.minimum && value <= rule.maximum;
  });
  if (!validFields) return false;
  if (toolSpec.name === 'create_reminder') {
    return Boolean(clean(args.trigger_at, 64)) || (typeof args.delay_seconds === 'number' && Number.isFinite(args.delay_seconds));
  }
  if (toolSpec.name === 'control_music') {
    return args.action !== 'switch_track' || Boolean(args.track_id);
  }
  if (toolSpec.name === 'perform_custom_motion') {
    return Boolean(clean(args.motion_id, 120)) || Boolean(clean(args.custom_description, 300));
  }
  return true;
}
