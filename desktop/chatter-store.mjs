import { randomUUID } from 'node:crypto';
import { boundedText, transaction } from './companion-db.mjs';

const SCENES = ['pat_head', 'poke', 'edge', 'drag_start', 'drag_end', 'idle'];
const PERSONAS = ['muse', 'assistant', 'tsundere', 'energetic', 'chill', 'custom'];
const MAX_PER_SCENE = 12;
const PRIVATE_TEXT = /https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\d{7,}|(?:密钥|密码|口令|验证码|API\s*KEY|Bearer\s)|\b[A-Za-z]:\\|\/(?:Users|home)\//iu;
const normal = (text) => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, '');

export function chatterSample(text, maxLength = 400) {
  if (typeof text !== 'string' || PRIVATE_TEXT.test(text)) return '';
  const value = boundedText(text, maxLength);
  return value;
}

function cleanLine(text) {
  const value = chatterSample(text, 81);
  return value && value.length <= 80 && !/[\r\n<>]/u.test(value) && normal(value) ? value : '';
}

export function createChatterStore(database, notify) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS chatter_settings (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), enabled INTEGER NOT NULL);
    INSERT OR IGNORE INTO chatter_settings VALUES (1, 0);
    CREATE TABLE IF NOT EXISTS chatter_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      source TEXT NOT NULL,
      entries TEXT NOT NULL,
      changes TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chatter_interactions (
      persona TEXT NOT NULL, category TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (persona, category)
    );
  `);
  const latest = database.prepare('SELECT * FROM chatter_versions ORDER BY id DESC LIMIT 1');
  const byId = database.prepare('SELECT * FROM chatter_versions WHERE id = ?');
  const metadata = database.prepare('SELECT id, created_at AS createdAt, source, changes FROM chatter_versions ORDER BY id DESC LIMIT 16');
  const add = database.prepare('INSERT INTO chatter_versions(created_at, source, entries, changes) VALUES (?, ?, ?, ?)');
  const prune = database.prepare('DELETE FROM chatter_versions WHERE id < ?');
  const readEnabled = database.prepare('SELECT enabled FROM chatter_settings WHERE singleton = 1');
  const setEnabled = database.prepare('UPDATE chatter_settings SET enabled = ? WHERE singleton = 1');
  const counts = database.prepare('SELECT persona, category, count FROM chatter_interactions WHERE count > 0 ORDER BY count DESC');
  const increase = database.prepare(`INSERT INTO chatter_interactions VALUES (?, ?, 1)
    ON CONFLICT (persona, category) DO UPDATE SET count = min(count + 1, 1000000)`);
  const consume = database.prepare('UPDATE chatter_interactions SET count = max(0, count - ?) WHERE persona = ? AND category = ?');

  function current() {
    const row = latest.get();
    return { version: row?.id ?? 0, entries: row ? JSON.parse(row.entries) : [] };
  }

  function save(entries, changes, source) {
    const result = add.run(Date.now(), source, JSON.stringify(entries), JSON.stringify(changes));
    prune.run(Number(result.lastInsertRowid) - 15);
    return Number(result.lastInsertRowid);
  }

  function apply(proposals, snapshot, source) {
    if (!Array.isArray(proposals) || !proposals.length || !enabled()) return 0;
    const { version, entries } = current();
    if (version !== snapshot.version) return 0;
    const changes = [];
    for (const proposal of proposals.slice(0, 12)) {
      const { persona, category, id } = proposal ?? {};
      if (!PERSONAS.includes(persona) || !SCENES.includes(category) || !snapshot.personas.includes(persona)) continue;
      const text = cleanLine(proposal.text);
      if (!text) continue;
      const pool = entries.filter((line) => line.persona === persona && line.category === category);
      const index = id == null ? -1 : entries.findIndex((line) => line.id === id && line.persona === persona && line.category === category);
      const prior = entries[index];
      if (id != null && (!prior || prior.locked)) continue;
      if (!prior && pool.length >= MAX_PER_SCENE) continue;
      if (pool.some((line) => normal(line.text) === normal(text))) continue;
      const item = { id: prior?.id ?? randomUUID(), persona, category, text, locked: false };
      if (prior) entries[index] = item;
      else entries.push(item);
      changes.push({ ...item, before: prior?.text, reason: chatterSample(proposal.reason, 120) || '根据近期互动整理' });
    }
    if (changes.length) save(entries, changes, source);
    return changes.length;
  }

  function enabled() {
    return Boolean(readEnabled.get().enabled);
  }
  const clearInteractions = () => database.exec('DELETE FROM chatter_interactions');

  return {
    enabled,
    current,
    list: () => ({ ...current(), enabled: enabled(), versions: metadata.all().map(({ changes, ...version }) => ({ ...version, changes: JSON.parse(changes) })) }),
    toggle(value) {
      if (typeof value !== 'boolean') throw new Error('请选择是否自动更新语录。');
      if (enabled() === value) return false;
      setEnabled.run(Number(value));
      if (!value) clearInteractions();
      notify('chatter-settings');
      return true;
    },
    interaction(input) {
      if (enabled() && PERSONAS.includes(input?.persona) && SCENES.includes(input?.category)) increase.run(input.persona, input.category);
    },
    clearInteractions,
    snapshot(samples) {
      if (!enabled()) return null;
      const interactions = counts.all();
      const persona = samples.at(-1)?.persona || interactions[0]?.persona;
      if (!PERSONAS.includes(persona)) return null;
      const { version, entries } = current();
      return {
        version, personas: [persona], interactions,
        context: {
          persona,
          interactions: interactions.filter((row) => row.persona === persona).map(({ category, count }) => ({ category, count })),
          entries: entries.filter((row) => row.persona === persona).slice(0, 72),
        },
      };
    },
    finish(proposals, snapshot) {
      if (!snapshot || !enabled() || current().version !== snapshot.version) return 0;
      for (const row of snapshot.interactions) {
        if (row.persona === snapshot.context.persona) consume.run(row.count, row.persona, row.category);
      }
      return apply(proposals, snapshot, 'AI 整理');
    },
    suggest(input) {
      const snapshot = { version: current().version, personas: [input?.persona] };
      const changed = transaction(database, () => apply([input], snapshot, '技能建议'));
      if (changed) notify('chatter');
      return changed;
    },
    edit(input) {
      const { id, persona, category, locked, remove } = input ?? {};
      const { entries, version } = current();
      if (input?.version !== version) throw new Error('语录已有新版本，请重新检查后保存。');
      const index = entries.findIndex((line) => line.id === id);
      const prior = entries[index];
      if (id != null && !prior) throw new Error('这条语录已变更，请重新选择。');
      if (remove && prior) {
        entries.splice(index, 1);
        save(entries, [{ ...prior, before: prior.text, text: '', reason: '手动移除' }], '手动编辑');
      } else {
        const text = cleanLine(input?.text);
        const targetPersona = prior?.persona ?? persona;
        const targetCategory = prior?.category ?? category;
        if (!text || !PERSONAS.includes(targetPersona) || !SCENES.includes(targetCategory)) throw new Error('请选择场景并填写 80 字以内的语录。');
        const pool = entries.filter((line) => line.persona === targetPersona && line.category === targetCategory && line.id !== id);
        if (pool.some((line) => normal(line.text) === normal(text))) throw new Error('这个场景已经有这条语录。');
        if (!prior && pool.length >= MAX_PER_SCENE) throw new Error('当前场景已满，请先移除一条语录。');
        const item = { id: prior?.id ?? randomUUID(), persona: targetPersona, category: targetCategory, text, locked: locked !== false };
        if (prior) entries[index] = item;
        else entries.push(item);
        save(entries, [{ ...item, before: prior?.text, reason: '手动编辑' }], '手动编辑');
      }
      notify('chatter');
    },
    restore(id) {
      const row = id === 0 ? { entries: '[]' } : Number.isSafeInteger(id) && byId.get(id);
      if (!row) throw new Error('这份语录版本已不在保留范围。');
      save(JSON.parse(row.entries), [], id === 0 ? '恢复内置语录' : `恢复版本 ${id}`);
      notify('chatter');
    },
  };
}
