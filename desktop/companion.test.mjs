import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { makeSkillVersion, readAgentSkillPackage } from './agent-skill-package.mjs';
import { createAgentSkillStore } from './agent-skill-store.mjs';
import { createAiService, EMPTY_SETTINGS } from './ai.mjs';
import { createCompanionChat } from './companion-chat.mjs';
import { openCompanionDatabase } from './companion-db.mjs';
import { createCompanionMemory } from './companion-memory.mjs';
import { createCompanionOrganizer } from './companion-organizer.mjs';

const manifest = '---\nname: meeting-notes\ndescription: >-\n  Summarize a meeting\n  and list follow-up items.\nallowed-tools: list_reminders\nmetadata:\n  version: "1.0"\n---\n\nRead references/format.md for the template.\n';

async function tempDirectory(t, close) {
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(join(parent, 'terpsi-companion-'));
  t.after(async () => {
    close?.();
    assert.equal(dirname(await realpath(root)), parent);
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

function zipFile(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  let centralSize = 0;
  for (const [path, contents] of Object.entries(files)) {
    const name = Buffer.from(path);
    const data = Buffer.from(contents);
    const hash = crc32(data);
    const entry = Buffer.alloc(30);
    entry.writeUInt32LE(0x04034b50);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt32LE(hash, 14);
    entry.writeUInt32LE(data.length, 18);
    entry.writeUInt32LE(data.length, 22);
    entry.writeUInt16LE(name.length, 26);
    locals.push(entry, name, data);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(hash, 16);
    directory.writeUInt32LE(data.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, name);
    offset += entry.length + name.length + data.length;
    centralSize += directory.length + name.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...central, end]);
}

function harness(database, ai, { canChat = () => true, now } = {}) {
  let chat;
  let organizer;
  const skills = createAgentSkillStore(database, (id) => chat.invalidateSkill(id));
  const memory = createCompanionMemory(database, (invalidate) => {
    if (invalidate) {
      chat.invalidateMemory();
      organizer.memoryChanged();
    }
  }, () => organizer.purgeInputs(true));
  organizer = createCompanionOrganizer({
    database, memory, skills, analyze: ai.organize, canRun: canChat, notify() {}, now,
  });
  chat = createCompanionChat({ ai, memory, skills, organizer, canChat });
  return { memory, skills, organizer, chat, close() { organizer.close(); database.close(); } };
}

function version(instructions = 'First read the meeting agenda.') {
  return makeSkillVersion({
    id: 'meeting-notes', description: 'Summarize meetings', compatibility: '', allowedTools: '', hasScripts: false,
  }, { instructions, references: [{ path: 'references/format.md', text: 'Follow-up items' }] }, 'test');
}

test('installs a standard folder, a standalone manifest and a ZIP as the same version', async (t) => {
  const root = await tempDirectory(t);
  const folder = join(root, 'meeting-notes');
  await mkdir(join(folder, 'references'), { recursive: true });
  await mkdir(join(folder, 'scripts'));
  await writeFile(join(folder, 'SKILL.md'), manifest);
  await writeFile(join(folder, 'references', 'format.md'), 'Action items');
  await writeFile(join(folder, 'scripts', 'helper.sh'), 'example script');
  const archive = join(root, 'skill.zip');
  await writeFile(archive, zipFile({
    'meeting-notes/SKILL.md': manifest,
    'meeting-notes/references/format.md': 'Action items',
    'meeting-notes/scripts/helper.sh': 'example script',
  }));
  const fromFolder = await readAgentSkillPackage(folder);
  assert.equal(fromFolder.manifest.description, 'Summarize a meeting and list follow-up items.');
  assert.equal(fromFolder.manifest.hasScripts, true);
  assert.deepEqual(fromFolder.content.references, [{ path: 'references/format.md', text: 'Action items' }]);
  assert.equal((await readAgentSkillPackage(archive)).manifest.hash, fromFolder.manifest.hash);
  assert.equal((await readAgentSkillPackage(join(folder, 'SKILL.md'))).manifest.hash, fromFolder.manifest.hash);
  await writeFile(join(folder, 'SKILL.md'), manifest.replace('meeting-notes', 'Meeting Notes'));
  await assert.rejects(readAgentSkillPackage(folder), /name/);
});

test('loads requested references and invalidates a running version on pause or replace', async (t) => {
  const loaded = Promise.withResolvers();
  const reply = Promise.withResolvers();
  const first = version();
  const latest = version('Summarize the notes by decision.');
  let requests = 0;
  const app = harness(openCompanionDatabase(':memory:'), {
    async chat(_body, options) {
      requests++;
      if (requests === 1) return { reply: '', functionCalls: [{ name: 'load_agent_skill', args: { id: 'meeting-notes' } }] };
      if (requests === 2) {
        assert.match(options.workflow.instructions, /agenda/);
        return { reply: '', functionCalls: [{ name: 'read_skill_reference', args: { path: 'references/format.md' } }] };
      }
      assert.deepEqual(options.workflow.references, [{ path: 'references/format.md', text: 'Follow-up items', truncated: false }]);
      loaded.resolve(options.signal);
      return reply.promise;
    },
  });
  t.after(() => app.close());
  app.skills.install(first, null);
  const original = app.skills.list()[0];
  const request = app.chat.chat({ message: '整理会议纪要' });
  const rejection = assert.rejects(request, /暂歇或版本有变/);
  const signal = await loaded.promise;
  app.skills.update({ ...original, action: 'toggle' });
  assert.equal(app.skills.valid(original), false);
  assert.equal(signal.aborted, true);
  reply.resolve({ reply: '应作废的回复', functionCalls: [] });
  await rejection;

  const resting = app.skills.list()[0];
  assert.throws(() => app.skills.install(latest, original.activation), /重新预览/);
  app.skills.install(latest, resting.activation);
  const updated = app.skills.list()[0];
  assert.equal(updated.hash, latest.manifest.hash);
  assert.equal(updated.versions.length, 2);
  app.skills.update({ ...updated, action: 'rollback', hash: original.hash });
  const rolledBack = app.skills.list()[0];
  assert.equal(rolledBack.hash, original.hash);
  assert.equal(app.skills.valid(original), false);
  app.skills.update({ ...rolledBack, action: 'uninstall' });
  assert.deepEqual(app.skills.list(), []);
});

test('remembers offline and recalls after restart using both provider protocols', async (t) => {
  let reopened;
  const root = await tempDirectory(t, () => reopened?.close());
  const file = join(root, 'companion.sqlite3');
  const apiRequests = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    apiRequests.push({ url: request.url, body });
    const content = request.url.endsWith('/messages')
      ? { content: [{ type: 'text', text: 'Anthropic 的测试回复' }] }
      : { choices: [{ message: { content: 'OpenAI 的测试回复' } }] };
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(content));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  let settings = EMPTY_SETTINGS;
  const ai = createAiService(() => settings, () => '');
  const canChat = () => Boolean(settings.defaults.chat);
  const requestId = crypto.randomUUID();
  const first = harness(openCompanionDatabase(file), ai, { canChat });
  try {
    const saved = await first.chat.chat({ message: '请帮我记住我常用的收件人叫小周', requestId });
    assert.match(saved.reply, /我记下了/);
    await first.chat.chat({ message: '记住我常用的收件人叫小周', requestId });
    assert.equal(first.memory.export().length, 1);
    assert.match((await first.chat.chat({ message: '我常用的收件人叫什么？' })).reply, /小周/);
    assert.equal(apiRequests.length, 0);
  } finally {
    first.close();
  }
  reopened = harness(openCompanionDatabase(file), ai, { canChat });
  for (const protocol of ['openai', 'anthropic']) {
    settings = { providers: [{ id: protocol, name: protocol, protocol, baseUrl }], defaults: { chat: { providerId: protocol, model: 'test' } } };
    const recalled = await reopened.chat.chat({ message: '我常用的收件人叫什么？' });
    assert.ok(recalled.memoryFactId);
    const last = apiRequests.at(-1);
    assert.match(last.body.system ?? last.body.messages[0].content, /我常用的收件人叫小周/);
    assert.doesNotMatch(JSON.stringify(last.body.tools ?? []), /record_user_habit/);
  }
  const corrected = await reopened.chat.chat({ message: '把小周改成小吴' });
  assert.match(corrected.reply, /小吴/);
  assert.deepEqual(reopened.memory.recall('小周'), []);
  assert.match(reopened.memory.recall('我常用的收件人是谁？')[0].text, /小吴/);
  await reopened.chat.chat({ message: '忘记这件事', historyRevision: corrected.memoryRevision, lastMemoryId: corrected.memoryFactId });
  assert.deepEqual(reopened.memory.export(), []);
  await reopened.chat.chat({ message: '记住我常用的收件人叫小周', requestId });
  assert.deepEqual(reopened.memory.export(), []);
  await reopened.chat.chat({
    message: '我常用的收件人是谁？', historyRevision: corrected.memoryRevision,
    history: [{ role: 'user', text: '小吴' }],
  });
  assert.doesNotMatch(JSON.stringify(apiRequests.at(-1)), /小吴|小周/);
  reopened.memory.add('我的联系人小李在北京');
  reopened.memory.add('我常用的收件人小李在上海');
  assert.match((await reopened.chat.chat({ message: '把小李改成小林' })).reply, /找到了多条/);
  assert.equal(reopened.memory.list({ query: '小李' }).items.length, 2);
});

test('resumes the organizer from its persisted cursor and cancels results on diary deletion', async (t) => {
  let restored;
  const root = await tempDirectory(t, () => restored?.close());
  const file = join(root, 'companion.sqlite3');
  let now = Date.now();
  const first = harness(openCompanionDatabase(file), {
    async organize() { throw new Error('测试网络失败'); },
  }, { now: () => now });
  try {
    first.organizer.setPreferences({ enabled: true, intervalHours: 24 });
    first.organizer.record(first.organizer.collection(), '我喜欢低糖奶茶');
    await first.organizer.run();
    assert.match(first.organizer.status().lastStatus, /测试网络失败/);
    assert.equal(first.organizer.status().nextAt, now + 15 * 60000);
    assert.equal(first.organizer.status().sampleCount, 1);
  } finally {
    first.close();
  }
  now += 15 * 60000;
  const waiting = Promise.withResolvers();
  const late = Promise.withResolvers();
  let attempts = 0;
  restored = harness(openCompanionDatabase(file), {
    async organize({ samples }, signal) {
      attempts++;
      const sourceId = samples[0].id;
      if (attempts === 1) return { candidates: [{ text: '喜欢低糖奶茶', sourceId }, { text: '无来源', sourceId: -10 }] };
      waiting.resolve({ signal, sourceId });
      return late.promise;
    },
  }, { now: () => now });
  await restored.organizer.run();
  assert.equal(restored.organizer.status().sampleCount, 0);
  const [candidate] = restored.organizer.status().candidates;
  assert.equal(restored.organizer.status().candidates.length, 1);
  assert.deepEqual(restored.memory.export(), []);
  restored.organizer.review({ action: 'accept', id: candidate.id, text: '我喜欢少糖奶茶' });
  assert.match(restored.memory.export()[0].text, /少糖/);
  await restored.organizer.run();
  assert.equal(attempts, 1);

  restored.organizer.record(restored.organizer.collection(), '周五喜欢喝乌龙茶');
  const request = restored.organizer.run();
  const { signal, sourceId } = await waiting.promise;
  restored.memory.clear();
  assert.equal(signal.aborted, true);
  late.resolve({ candidates: [{ text: '周五喝乌龙茶', sourceId }] });
  await request;
  assert.deepEqual(restored.organizer.status().candidates, []);
  assert.equal(restored.organizer.status().sampleCount, 0);
  assert.deepEqual(restored.memory.export(), []);
});

test('reviews a skill draft learned from completed work and restores the previous version', async (t) => {
  const original = version();
  const app = harness(openCompanionDatabase(':memory:'), {
    async chat() { return { reply: '会议内容已整理。', functionCalls: [] }; },
    async organize({ workflow }) {
      assert.equal(workflow.examples.length, 3);
      assert.equal(workflow.name, 'meeting-notes');
      return { candidates: [], draft: { summary: '先列决定，再列行动项', instructions: 'List decisions before action items.' } };
    },
  });
  t.after(() => app.close());
  app.skills.install(original, null);
  app.organizer.setPreferences({ enabled: true, intervalHours: 24 });
  const initialSkill = app.skills.list()[0];
  for (const name of ['研发', '设计', '产品']) await app.chat.chat({ message: `整理${name}会议`, preferredSkill: initialSkill });
  await app.organizer.run();
  const draft = app.skills.draftDetails(initialSkill.id);
  assert.match(draft.previousInstructions, /agenda/);
  assert.equal(app.skills.list()[0].hash, original.manifest.hash);
  app.skills.review({ id: initialSkill.id, draftId: draft.id, action: 'accept' });
  const updated = app.skills.list()[0];
  assert.notEqual(updated.hash, original.manifest.hash);
  assert.equal(app.skills.load(updated).instructions, 'List decisions before action items.');
  app.skills.update({ ...updated, action: 'rollback', hash: original.manifest.hash });
  assert.equal(app.skills.load(app.skills.list()[0]).instructions, original.content.instructions);
});
