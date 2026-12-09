import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createChatterStore } from './chatter-store.mjs';
import { openCompanionDatabase } from './companion-db.mjs';
import { createCompanionOrganizer } from './companion-organizer.mjs';
import { createFileSkill } from './file-skill.mjs';
import { createMotionStore } from './motion-store.mjs';
import { createWakeDetector } from './wake-keywords.mjs';

test('file approval is scoped, single use and expires on a changed grant or source', async (t) => {
  const base = await mkdtemp(path.join(tmpdir(), 'terpsi-files-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, 'workspace');
  const outside = path.join(base, 'elsewhere');
  await mkdir(root);
  await mkdir(outside);
  await symlink(outside, path.join(root, 'linked'), 'junction');
  let now = 100;
  let trashed;
  const files = createFileSkill({ persist() {}, move: rename, now: () => now, trash: async (file) => { trashed = file; } });
  files.grant(root);
  const context = { memoryRevision: 1, fileRevision: files.status().revision };
  const valid = (request) => request.fileRevision === files.status().revision;
  const prepare = (name, args) => files.prepare(name, args, context);

  assert.throws(() => prepare('file_list', { path: '../elsewhere' }), /上级目录/);
  assert.throws(() => prepare('file_list', { path: 'linked' }), /普通文件/);
  assert.throws(() => prepare('file_info', { path: root }), /相对路径/);
  const source = path.join(root, '材料.txt');
  await writeFile(source, 'original');
  assert.match(prepare('file_find', { path: '.', query: '材料' }).result, /材料.txt/);
  assert.match(prepare('file_info', { path: '材料.txt' }).result, /8 字节/);

  const action = prepare('file_copy', { path: '材料.txt', destination: '副本.txt' });
  assert.match(action.summary, /材料.txt\n→ .*副本.txt/u);
  await assert.rejects(readFile(path.join(root, '副本.txt')), /ENOENT/);
  await files.confirm(action.token, valid);
  assert.equal(await readFile(path.join(root, '副本.txt'), 'utf8'), 'original');
  await assert.rejects(files.confirm(action.token, valid), /失效/);

  const expired = prepare('file_mkdir', { path: 'new' });
  now += 121_000;
  await assert.rejects(files.confirm(expired.token, valid), /过期/);
  const trash = prepare('file_trash', { path: '材料.txt' });
  await writeFile(source, 'changed after preparation');
  await assert.rejects(files.confirm(trash.token, valid), /发生变化/);
  assert.equal(trashed, undefined);
  const finalTrash = prepare('file_trash', { path: '材料.txt' });
  await files.confirm(finalTrash.token, valid);
  assert.equal(trashed, await realpath(source));
  const afterReselect = prepare('file_mkdir', { path: 'new' });
  files.grant(root);
  assert.equal(valid(context), false);
  await assert.rejects(files.confirm(afterReselect.token, valid), /失效/);
});

test('chatter updates independently, preserves locked edits and restores earlier versions', async (t) => {
  const database = openCompanionDatabase(':memory:');
  const changes = [];
  const chatter = createChatterStore(database, (area) => changes.push(area));
  chatter.toggle(true);
  chatter.edit({ version: 0, persona: 'muse', category: 'poke', locked: true, text: '轻一点，{{petName}} 在呢。' });
  const initial = chatter.current();
  const organizer = createCompanionOrganizer({
    database, chatter, memory: { revision: () => 1 }, skills: {}, canRun: () => true, notify: (area) => changes.push(area),
    async analyze({ samples, chatter: context }) {
      assert.deepEqual(samples, []);
      assert.deepEqual(context.exchanges, [{ user: '我喜欢你用轻松的语气', assistant: '知道啦' }]);
      assert.deepEqual(context.interactions, [{ category: 'poke', count: 1 }]);
      return { candidates: [{ sourceId: 1, text: '不应采集的记忆' }], chatterChanges: [
        { ...initial.entries[0], text: '试图覆盖锁定条目' },
        { persona: 'muse', category: 'poke', text: '戳中了，今天也有好心情。' },
        { persona: 'muse', category: 'poke', text: '戳中了！今天也有好心情' },
        { persona: 'muse', category: 'poke', text: '密码是敏感内容' },
      ] };
    },
  });
  t.after(() => { organizer.close(); database.close(); });
  organizer.chatterChanged(true);
  organizer.record(organizer.collection(), '我喜欢你用轻松的语气', null, { reply: '知道啦', persona: 'muse' });
  organizer.record(organizer.collection(), '我的密码是 highly-sensitive', null, { persona: 'muse' });
  chatter.interaction({ persona: 'muse', category: 'poke' });
  assert.equal(organizer.status().enabled, false);
  await organizer.run();
  assert.deepEqual(chatter.current().entries.map(({ text }) => text), ['轻一点，{{petName}} 在呢。', '戳中了，今天也有好心情。']);
  assert.deepEqual(organizer.status().candidates, []);
  assert.ok(changes.includes('chatter'));
  assert.throws(() => chatter.edit({ version: initial.version, id: initial.entries[0].id, remove: true }), /新版本/);
  chatter.restore(initial.version);
  assert.deepEqual(chatter.current().entries, initial.entries);
  chatter.toggle(false);
  organizer.chatterChanged(false);
  assert.equal(chatter.suggest({ persona: 'muse', category: 'idle', text: '已关闭' }), 0);
});

test('motion store preserves sequence IDs, rejects stale writes and prevents dangling references', (t) => {
  const database = openCompanionDatabase(':memory:');
  t.after(() => database.close());
  const motions = createMotionStore(database, () => {});
  const data = { duration: 1, tracks: [{ bone: 'head', times: [0, 1], values: [0, 0, 0, 1, 0, 0, 0, 1], step: false }] };
  const clip = motions.import({ name: '转头', fileName: 'turn.glb', format: 'glb', ...data });
  assert.deepEqual(motions.read(clip.id), data);
  const sequence = motions.saveSequence({ name: '第一组', bpm: 120, loop: true, steps: [{ motionId: clip.id, beats: 4, transition: 0.5 }] });
  const updated = motions.saveSequence({ ...sequence, name: '新编排' });
  assert.equal(updated.id, sequence.id);
  assert.notEqual(updated.revision, sequence.revision);
  assert.throws(() => motions.saveSequence(sequence), /已经修改/);
  assert.throws(() => motions.deleteClip(clip.id), /正在|仍在/);
  motions.deleteSequence(updated);
  motions.deleteClip(clip.id);
  assert.deepEqual(motions.list(), { clips: [], sequences: [] });
});

test('bundled local wake model initializes and ignores silence across a stream reset', () => {
  const wake = createWakeDetector(fileURLToPath(new URL('../assets/voice-wake', import.meta.url)));
  for (let reset = 0; reset < 2; reset++) {
    wake.reset();
    for (let frame = 0; frame < 12; frame++) assert.equal(wake.accept(new Float32Array(1600)), '');
  }
});
