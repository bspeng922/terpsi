import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyEnergy,
  computeTempoScale,
  createInitialDanceState,
  stepDanceStateMachine,
  triggerGesture,
} from './danceStateMachine';
import { parseEmotionActionTags } from './emotionParser';
import {
  DEFAULT_MCP_SERVERS,
  getActiveMcpTools,
  parseMcpConfigJson,
  requiresToolApproval,
  serializeMcpConfig,
} from './mcpManager';
import {
  createReminder,
  findDueReminders,
  formatRemainingTime,
  markRemindersTriggered,
} from './reminderScheduler';
import type { AudioAnalysisFrame } from '../types/terpsi';
import { parseSkillPackage } from './skills';
import { readSkillCommands } from './skillHost';

function makeAudio(overrides: Partial<AudioAnalysisFrame> = {}): AudioAnalysisFrame {
  return {
    isPlaying: false,
    bass: 0,
    mid: 0,
    high: 0,
    rms: 0,
    bpm: 120,
    isBeat: false,
    beatPhase: 0,
    energyLevel: 'low',
    bins: [],
    ...overrides,
  };
}

test('computeTempoScale clamps extreme BPM safely between 0.7x and 1.4x', () => {
  assert.equal(computeTempoScale(120), 1.0);
  assert.equal(computeTempoScale(144), 1.2);
  assert.equal(computeTempoScale(220), 1.4);
  assert.equal(computeTempoScale(60), 0.7);
  assert.equal(computeTempoScale(0), 1.0);
});

test('classifyEnergy distinguishes low, mid, and high audio frames', () => {
  assert.equal(classifyEnergy(0.1, 0.1, 0.05, 0.08), 'low');
  assert.equal(classifyEnergy(0.35, 0.3, 0.25, 0.25), 'mid');
  assert.equal(classifyEnergy(0.85, 0.65, 0.5, 0.7), 'high');
});

test('4-stage dance state machine transitions idle -> intro -> groove -> chorus -> outro -> idle', () => {
  let state = createInitialDanceState();
  assert.equal(state.stage, 'idle');

  // Music starts -> intro immediately
  state = stepDanceStateMachine(
    state,
    makeAudio({ isPlaying: true, bass: 0.35, mid: 0.35, high: 0.2, rms: 0.3, bpm: 126, energyLevel: 'mid' }),
    0.1,
  );
  assert.equal(state.stage, 'intro');
  assert.equal(state.routine, 'intro_headset');
  assert.equal(state.timeScale, 1.05);

  // Advance past intro duration -> groove
  for (let i = 0; i < 8; i++) {
    state = stepDanceStateMachine(
      state,
      makeAudio({ isPlaying: true, bass: 0.32, mid: 0.3, high: 0.2, rms: 0.28, bpm: 126, energyLevel: 'mid' }),
      0.1,
    );
  }
  assert.equal(state.stage, 'groove');

  // High energy chorus drop -> chorus
  for (let i = 0; i < 6; i++) {
    state = stepDanceStateMachine(
      state,
      makeAudio({ isPlaying: true, bass: 0.9, mid: 0.75, high: 0.6, rms: 0.75, bpm: 132, energyLevel: 'high', isBeat: i % 2 === 0 }),
      0.1,
    );
  }
  assert.equal(state.stage, 'chorus');
  assert.equal(state.timeScale, 1.1);

  // Music stops -> outro -> idle
  state = stepDanceStateMachine(state, makeAudio({ isPlaying: false }), 0.1);
  assert.equal(state.stage, 'outro');
  assert.equal(state.routine, 'outro_bow');

  for (let i = 0; i < 16; i++) {
    state = stepDanceStateMachine(state, makeAudio({ isPlaying: false }), 0.1);
  }
  assert.equal(state.stage, 'idle');
});

test('triggerGesture sets active action and emotion and expires cleanly', () => {
  let state = createInitialDanceState();
  state = triggerGesture(state, 'knock_screen', 'excited', 1.0);
  assert.equal(state.activeAction, 'knock_screen');
  assert.equal(state.activeEmotion, 'excited');

  for (let i = 0; i < 12; i++) {
    state = stepDanceStateMachine(state, makeAudio({ isPlaying: false }), 0.1);
  }
  assert.equal(state.activeAction, 'none');
});

test('parseEmotionActionTags extracts valid tags and strips them from display text', () => {
  const parsed = parseEmotionActionTags('[emotion:excited][action:cheer] 太棒啦，音乐响起来了！');
  assert.equal(parsed.emotion, 'excited');
  assert.equal(parsed.action, 'cheer');
  assert.equal(parsed.cleanText, '太棒啦，音乐响起来了！');

  const fallback = parseEmotionActionTags('[emotion:unknown][action:fly] 你好呀');
  assert.equal(fallback.emotion, 'happy');
  assert.equal(fallback.action, 'none');
  assert.equal(fallback.cleanText, '你好呀');

  const tagsOnly = parseEmotionActionTags('[emotion:happy][action:yoga_tree]');
  assert.equal(tagsOnly.emotion, 'happy');
  assert.equal(tagsOnly.action, 'yoga_tree');
  assert.equal(tagsOnly.cleanText, '');

  const spacedFullwidth = parseEmotionActionTags('【emotion：excited】[action: yoga_tree ] 收到！马上表演动作。');
  assert.equal(spacedFullwidth.emotion, 'excited');
  assert.equal(spacedFullwidth.action, 'yoga_tree');
  assert.equal(spacedFullwidth.cleanText, '收到！马上表演动作。');
});

test('MCP config serialization, parsing, validation, and approval policy work accurately', () => {
  const json = serializeMcpConfig(DEFAULT_MCP_SERVERS);
  const parsed = parseMcpConfigJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.servers.length, DEFAULT_MCP_SERVERS.length);
    const tools = getActiveMcpTools(parsed.servers);
    assert.ok(tools.some((t) => t.name === 'create_reminder'));
    assert.equal(requiresToolApproval('create_reminder', parsed.servers, true), true);
    assert.equal(requiresToolApproval('create_reminder', parsed.servers, false), false);
    assert.equal(requiresToolApproval('control_music', parsed.servers, true), false);
  }

  const badScheme = parseMcpConfigJson(
    JSON.stringify({ mcpServers: { evil: { transport: 'http', url: 'javascript:alert(1)' } } }),
  );
  assert.equal(badScheme.ok, false);
});

test('a skill package previews a versioned HTTPS endpoint without activating tools', () => {
  const manifest = {
    apiVersion: 1,
    id: 'example.tools',
    name: ' 我的工具箱 ',
    version: '1.2.0',
    capabilities: ['mcp.tools'],
    mcp: { url: 'https://example.com/mcp' },
  };
  const skill = parseSkillPackage('\uFEFF' + JSON.stringify(manifest));
  assert.equal(skill.id, 'skill.example.tools');
  assert.equal(skill.name, '我的工具箱');
  assert.equal(skill.skillVersion, '1.2.0');
  assert.equal(skill.endpoint, manifest.mcp.url);
  assert.equal(skill.enabled, false);
  assert.deepEqual(skill.tools, []);
  assert.throws(() => parseSkillPackage(JSON.stringify({ ...manifest, capabilities: ['desktop.events'] })), /mcp\.tools/);
  for (const url of ['http://example.com/mcp', 'https://user:pass@example.com/mcp', 'https://example.com/mcp#tools']) {
    assert.throws(() => parseSkillPackage(JSON.stringify({ ...manifest, mcp: { url } })), /HTTPS MCP/);
  }
});

test('event skills expose only public chat tools and validate each host command against granted capabilities', () => {
  const skill = parseSkillPackage(JSON.stringify({
    apiVersion: 1, id: 'example.greeter', name: '问候', version: '1.0.0',
    capabilities: ['mcp.tools', 'companion.motion', 'companion.bubble'],
    mcp: { url: 'https://example.com/mcp' },
    companion: { eventTool: 'on_event', events: ['interaction', 'interaction'] },
  }));
  assert.deepEqual(skill.skillHost?.events, ['interaction']);
  skill.enabled = true;
  skill.tools = ['on_event', 'get_weather'].map((name) => ({ name, description: '', requiresApproval: true }));
  assert.deepEqual(getActiveMcpTools([skill]).map(({ name }) => name), ['get_weather']);
  const capabilities = skill.skillHost?.capabilities ?? [];
  assert.deepEqual(readSkillCommands([{ type: 'motion', emotion: 'wink' }, { type: 'bubble', text: '你好' }], capabilities), [
    { type: 'motion', action: 'none', emotion: 'wink', seconds: 2.5 }, { type: 'bubble', text: '你好' },
  ]);
  assert.throws(() => readSkillCommands([{ type: 'appearance', avatarId: 'hitori' }], capabilities), /没有获得/);
  assert.throws(() => readSkillCommands([{ type: 'motion', action: 'missing' }], capabilities), /参数无效/);
});

test('reminderScheduler detects due items and formats countdown accurately', () => {
  const t0 = 1_000_000;
  const r1 = createReminder('喝水休息', 30, t0);
  const r2 = createReminder('产品评审会', 300, t0);

  assert.equal(formatRemainingTime(r1.triggerAt, t0), '00:30');
  assert.equal(findDueReminders([r1, r2], t0 + 10_000).length, 0);

  const due = findDueReminders([r1, r2], t0 + 31_000);
  assert.equal(due.length, 1);
  assert.equal(due[0].title, '喝水休息');

  const updated = markRemindersTriggered([r1, r2], new Set([due[0].id]));
  assert.equal(updated[0].triggered, true);
  assert.equal(findDueReminders(updated, t0 + 32_000).length, 0);
});
