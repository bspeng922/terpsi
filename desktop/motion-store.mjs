import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { boundedText } from './companion-db.mjs';
import {
  BUILTIN_MOTION_IDS,
  extractPoseKeyframeBones,
  PRESET_ACTION_IDS,
  validateMotionTracks,
  validatePoseKeyframes,
  validateSequence,
} from './motion-format.mjs';

export function createMotionStore(database, notify) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS dance_clips (id TEXT PRIMARY KEY, metadata TEXT NOT NULL, content TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS dance_sequences (id TEXT PRIMARY KEY, revision TEXT NOT NULL, content TEXT NOT NULL);
  `);
  const clips = database.prepare('SELECT metadata FROM dance_clips ORDER BY rowid DESC');
  const countClips = database.prepare('SELECT COUNT(*) AS count FROM dance_clips');
  const clip = database.prepare('SELECT content FROM dance_clips WHERE id = ?');
  const hasClip = database.prepare('SELECT 1 FROM dance_clips WHERE id = ?');
  const addClip = database.prepare('INSERT INTO dance_clips VALUES (?, ?, ?)');
  const removeClip = database.prepare('DELETE FROM dance_clips WHERE id = ?');
  const sequences = database.prepare('SELECT content FROM dance_sequences ORDER BY rowid DESC');
  const countSequences = database.prepare('SELECT COUNT(*) AS count FROM dance_sequences');
  const sequence = database.prepare('SELECT revision FROM dance_sequences WHERE id = ?');
  const saveSequence = database.prepare(`INSERT INTO dance_sequences VALUES (?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET revision=excluded.revision, content=excluded.content`);
  const removeSequence = database.prepare('DELETE FROM dance_sequences WHERE id = ?');
  const list = () => ({
    clips: clips.all().map(({ metadata }) => JSON.parse(metadata)),
    sequences: sequences.all().map(({ content }) => JSON.parse(content)),
  });
  const changed = () => notify('motions');

  return {
    list,
    read(id) {
      const row = typeof id === 'string' && clip.get(id);
      if (!row) throw new Error('找不到这个动作片段。');
      return JSON.parse(row.content);
    },
    import(input) {
      const name = boundedText(input?.name, 80);
      const rawFileName = boundedText(input?.fileName, 160);
      const fileName = path.win32.basename(rawFileName || (input?.format === 'ai' ? 'ai-motion.json' : ''));
      const { format, duration, tracks, poseKeyframes } = input ?? {};
      if (!name || !fileName || !['vrma', 'glb', 'bvh', 'vmd', 'ai'].includes(format)) {
        throw new Error('请填写动作名称并选择 VRMA、GLB、BVH、VMD 或 AI 自定义动作。');
      }
      if (countClips.get().count >= 64) throw new Error('动作库已满，最多保存 64 个导入片段。');
      const description = boundedText(input?.description, 240);
      if (format === 'ai') {
        const sanitizedKeyframes = validatePoseKeyframes(poseKeyframes, duration);
        const entry = {
          id: `motion-${randomUUID()}`,
          name,
          fileName,
          format,
          duration: Number(duration),
          bones: extractPoseKeyframeBones(sanitizedKeyframes),
          ...(description ? { description } : {}),
        };
        addClip.run(
          entry.id,
          JSON.stringify(entry),
          JSON.stringify({
            duration: Number(duration),
            tracks: [],
            poseKeyframes: sanitizedKeyframes,
            ...(description ? { description } : {}),
          }),
        );
        changed();
        return entry;
      }
      validateMotionTracks(tracks, duration);
      const sanitizedTracks = tracks.map(({ bone, times, values, step }) => ({
        bone,
        times: Array.from(times, Number),
        values: Array.from(values, Number),
        step: Boolean(step),
      }));
      const entry = { id: `motion-${randomUUID()}`, name, fileName, format, duration,
        bones: sanitizedTracks.filter(({ bone }) => bone !== 'lift' && bone !== 'rootPos').map(({ bone }) => bone) };
      addClip.run(entry.id, JSON.stringify(entry), JSON.stringify({ duration, tracks: sanitizedTracks }));
      changed();
      return entry;
    },
    deleteClip(id) {
      if (typeof id !== 'string') throw new Error('动作标识无效。');
      if (list().sequences.some(({ steps }) => steps.some(({ motionId }) => motionId === id))) {
        throw new Error('这个片段仍在编舞中使用，请先替换编舞中的动作。');
      }
      if (removeClip.run(id).changes) changed();
    },
    saveSequence(input) {
      const name = boundedText(input?.name, 80);
      if (!name) throw new Error('请填写编舞名称。');
      const prior = typeof input.id === 'string' && sequence.get(input.id);
      if (input.id != null && (!prior || prior.revision !== input.revision)) {
        throw new Error('这份编舞已经修改，请重新打开后保存。');
      }
      if (!prior && countSequences.get().count >= 24) throw new Error('最多保存 24 份自定义编舞。');
      const content = validateSequence(input, (id) => PRESET_ACTION_IDS.includes(id) || BUILTIN_MOTION_IDS.includes(id) || Boolean(hasClip.get(id)));
      const entry = { id: prior ? input.id : `sequence-${randomUUID()}`, name, revision: randomUUID(), ...content };
      saveSequence.run(entry.id, entry.revision, JSON.stringify(entry));
      changed();
      return entry;
    },
    deleteSequence(input) {
      const row = typeof input?.id === 'string' && sequence.get(input.id);
      if (!row || row.revision !== input.revision) throw new Error('这份编舞已经修改，请重新打开后移除。');
      removeSequence.run(input.id);
      changed();
    },
  };
}
