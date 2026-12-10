import { randomUUID } from 'node:crypto';
import { makeSkillVersion } from './agent-skill-package.mjs';
import { boundedText, transaction } from './companion-db.mjs';

const SKILL_LIMIT = 32;
const VERSION_LIMIT = 8;

export function createAgentSkillStore(database, onChange = () => {}) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS agent_skills (
      id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL,
      hash TEXT NOT NULL,
      activation TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agent_skill_versions (
      skill_id TEXT NOT NULL REFERENCES agent_skills(id) ON DELETE CASCADE,
      hash TEXT NOT NULL,
      manifest TEXT NOT NULL,
      content TEXT NOT NULL,
      installed_at INTEGER NOT NULL,
      PRIMARY KEY (skill_id, hash)
    );
    CREATE TABLE IF NOT EXISTS agent_skill_drafts (
      skill_id TEXT PRIMARY KEY REFERENCES agent_skills(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      base_hash TEXT NOT NULL,
      instructions TEXT NOT NULL,
      summary TEXT NOT NULL,
      example_count INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  const getSkill = database.prepare('SELECT id, enabled, hash, activation FROM agent_skills WHERE id = ?');
  const getVersion = database.prepare('SELECT manifest, content FROM agent_skill_versions WHERE skill_id = ? AND hash = ?');
  const versions = database.prepare('SELECT manifest, installed_at AS installedAt FROM agent_skill_versions WHERE skill_id = ? ORDER BY installed_at DESC, rowid DESC');
  const currentSkills = database.prepare(`
    SELECT s.id, s.enabled, s.activation, v.manifest, v.installed_at AS installedAt
    FROM agent_skills s JOIN agent_skill_versions v ON v.skill_id = s.id AND v.hash = s.hash
    ORDER BY s.id
  `);
  const putSkill = database.prepare(`
    INSERT INTO agent_skills VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, hash = excluded.hash, activation = excluded.activation
  `);
  const putVersion = database.prepare('INSERT OR IGNORE INTO agent_skill_versions VALUES (?, ?, ?, ?, ?)');
  const prune = database.prepare(`
    DELETE FROM agent_skill_versions WHERE skill_id = ? AND hash != ?
      AND hash NOT IN (SELECT hash FROM agent_skill_versions WHERE skill_id = ? AND hash != ?
        ORDER BY installed_at DESC, rowid DESC LIMIT ?)
  `);
  const removeSkill = database.prepare('DELETE FROM agent_skills WHERE id = ?');
  const draftBySkill = database.prepare(`
    SELECT id, base_hash AS baseHash, instructions, summary, example_count AS exampleCount, created_at AS createdAt
    FROM agent_skill_drafts WHERE skill_id = ?
  `);
  const putDraft = database.prepare('INSERT OR IGNORE INTO agent_skill_drafts VALUES (?, ?, ?, ?, ?, ?, ?)');
  const deleteDraft = database.prepare('DELETE FROM agent_skill_drafts WHERE skill_id = ?');

  const stateOf = (id) => typeof id === 'string' ? getSkill.get(id) : undefined;
  function activate(id, hash, enabled) {
    const activation = randomUUID();
    putSkill.run(id, Number(enabled), hash, activation);
    return activation;
  }

  function installVersion(skillVersion, enabled) {
    const { manifest, content } = skillVersion;
    const { id, hash } = manifest;
    const current = stateOf(id);
    if (current?.hash === hash && Boolean(current.enabled) === enabled) return false;
    if (!current && currentSkills.all().length >= SKILL_LIMIT) throw new Error('Agent Skill 已达上限，请先卸下一项 Agent Skill。');
    activate(id, hash, enabled);
    putVersion.run(id, hash, JSON.stringify(manifest), JSON.stringify(content), Date.now());
    prune.run(id, hash, id, hash, VERSION_LIMIT - 1);
    if (current?.hash !== hash) deleteDraft.run(id);
    return true;
  }

  function load(run) {
    const state = stateOf(run?.id);
    if (!state?.enabled || state.activation !== run.activation) return null;
    const row = getVersion.get(state.id, state.hash);
    return row ? { run, manifest: JSON.parse(row.manifest), ...JSON.parse(row.content) } : null;
  }

  function valid(run) {
    const state = stateOf(run?.id);
    return Boolean(state?.enabled && state.activation === run?.activation);
  }

  return {
    stateOf,
    list() {
      return currentSkills.all().map(({ id, enabled, activation, manifest, installedAt }) => {
        const draft = draftBySkill.get(id);
        return {
          ...JSON.parse(manifest), enabled: Boolean(enabled), activation, installedAt,
          versions: versions.all(id).map((row) => ({ ...JSON.parse(row.manifest), installedAt: row.installedAt })),
          draft: draft ? { id: draft.id, summary: draft.summary, exampleCount: draft.exampleCount, createdAt: draft.createdAt } : null,
        };
      });
    },
    catalog() {
      return currentSkills.all().filter(({ enabled }) => enabled).map(({ id, activation, manifest }) => {
        const { description } = JSON.parse(manifest);
        return { id, activation, description: description.slice(0, 240) };
      });
    },
    load,
    valid,
    install(skillVersion, expectedActivation) {
      const id = skillVersion.manifest.id;
      if ((stateOf(id)?.activation ?? null) !== expectedActivation) throw new Error('技能状态有变，请重新预览导入。');
      if (transaction(database, () => installVersion(skillVersion, true))) onChange(id);
    },
    update(input) {
      const state = stateOf(input?.id);
      if (!state || state.activation !== input.activation) throw new Error('技能状态有变，请重新查看后操作。');
      if (input.action === 'toggle') {
        activate(state.id, state.hash, !state.enabled);
      } else if (input.action === 'rollback') {
        if (typeof input.hash !== 'string' || !getVersion.get(state.id, input.hash)) throw new Error('所选技能版本已经移除。');
        if (state.hash === input.hash) return;
        transaction(database, () => {
          activate(state.id, input.hash, Boolean(state.enabled));
          deleteDraft.run(state.id);
        });
      } else if (input.action === 'uninstall') {
        removeSkill.run(state.id);
      } else {
        throw new Error('技能操作无效。');
      }
      onChange(state.id);
    },
    draftDetails(id) {
      const draft = typeof id === 'string' && draftBySkill.get(id);
      if (!draft) throw new Error('这份草稿已经移除。');
      const row = getVersion.get(id, draft.baseHash);
      return { ...draft, previousInstructions: JSON.parse(row.content).instructions };
    },
    hasDraft: (id) => Boolean(draftBySkill.get(id)),
    propose(candidate, state, exampleCount) {
      if (!valid(state)) return false;
      const old = load(state);
      const instructions = boundedText(candidate?.instructions, 12_000);
      const summary = boundedText(candidate?.summary, 360);
      if (!summary || !instructions || instructions === old.instructions) return false;
      return putDraft.run(state.id, randomUUID(), old.manifest.hash, instructions, summary, exampleCount, Date.now()).changes > 0;
    },
    review(input) {
      const state = stateOf(input?.id);
      const draft = state && draftBySkill.get(state.id);
      if (!draft || draft.id !== input.draftId || draft.baseHash !== state.hash) throw new Error('这份草稿已失效，请刷新「能力天赋」。');
      if (input.action !== 'accept' && input.action !== 'dismiss') throw new Error('草稿操作无效。');
      transaction(database, () => {
        if (input.action === 'accept') {
          const row = getVersion.get(state.id, state.hash);
          const old = JSON.parse(row.content);
          const version = makeSkillVersion(JSON.parse(row.manifest), { ...old, instructions: draft.instructions }, 'AI 整理');
          installVersion(version, Boolean(state.enabled));
        }
        deleteDraft.run(state.id);
      });
      onChange(state.id);
    },
    clearDrafts: () => database.exec('DELETE FROM agent_skill_drafts'),
  };
}
