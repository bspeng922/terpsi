import { randomUUID } from 'node:crypto';
import { boundedText, normalizeSearch, transaction } from './companion-db.mjs';
import { chatterSample } from './chatter-store.mjs';

const HOUR = 3600000;
const INTERVALS = [24, 72, 168];
const RETRY_DELAYS = [15 * 60000, HOUR, 4 * HOUR];
const DRAIN_DELAY_MS = 5000;
const SAMPLE_LIFETIME = 30 * 24 * HOUR;
const SAMPLE_LIMIT = 500;
const BATCH_SIZE = 24;
const WORKFLOW_EXAMPLES = 3;
const SECRET_PATTERN = /(?:sk-[a-zA-Z0-9_-]{16,}|gh[pousr]_[a-zA-Z0-9]{20,}|-----BEGIN [A-Z ]+PRIVATE KEY-----|Bearer\s+[a-zA-Z0-9._-]{16,}|(?:密码|口令|密钥|验证码|token|password|api[_-]?key)\s*[：:=是]\s*\S+)/iu;

export function createCompanionOrganizer({ database, memory, skills, chatter, analyze, canRun, notify, now = Date.now }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS organizer_state (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      enabled INTEGER NOT NULL DEFAULT 0,
      interval_hours INTEGER NOT NULL DEFAULT 24,
      next_at INTEGER,
      last_at INTEGER,
      last_status TEXT NOT NULL DEFAULT '',
      retries INTEGER NOT NULL DEFAULT 0,
      cursor INTEGER NOT NULL DEFAULT 0
    );
    INSERT OR IGNORE INTO organizer_state(singleton) VALUES (1);
    CREATE TABLE IF NOT EXISTS organizer_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message TEXT NOT NULL,
      skill_id TEXT,
      skill_hash TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS organizer_skill_uses ON organizer_samples(skill_id, skill_hash, id);
    CREATE TABLE IF NOT EXISTS organizer_candidates (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      candidate_key TEXT NOT NULL UNIQUE,
      source_id INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);
  const sampleColumns = database.prepare('PRAGMA table_info(organizer_samples)').all();
  transaction(database, () => {
    for (const column of ['assistant', 'persona', 'chatter_message']) {
      if (!sampleColumns.some(({ name }) => name === column)) database.exec(`ALTER TABLE organizer_samples ADD COLUMN ${column} TEXT`);
    }
  });
  const readState = database.prepare('SELECT * FROM organizer_state WHERE singleton = 1');
  const writeSettings = database.prepare('UPDATE organizer_state SET enabled = ?, interval_hours = ?, next_at = ?, retries = 0 WHERE singleton = 1');
  const writeRun = database.prepare(`
    UPDATE organizer_state SET cursor = ?, next_at = ?, last_at = ?, last_status = ?, retries = ? WHERE singleton = 1
  `);
  const append = database.prepare('INSERT INTO organizer_samples(message, skill_id, skill_hash, created_at, assistant, persona, chatter_message) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const trimByDate = database.prepare('DELETE FROM organizer_samples WHERE created_at < ?');
  const trimByCount = database.prepare('DELETE FROM organizer_samples WHERE id <= (SELECT id FROM organizer_samples ORDER BY id DESC LIMIT 1 OFFSET ?)');
  const readBatch = database.prepare(`
    SELECT id, message, skill_id AS skillId, skill_hash AS skillHash, assistant, persona, chatter_message AS chatterMessage
    FROM organizer_samples WHERE id > ? AND created_at >= ? ORDER BY id LIMIT ?
  `);
  const readExamples = database.prepare(`
    SELECT id, message FROM organizer_samples WHERE skill_id = ? AND skill_hash = ?
      AND id <= ? AND created_at >= ? ORDER BY id DESC LIMIT ?
  `);
  const samplesPending = database.prepare('SELECT count(*) AS total FROM organizer_samples WHERE id > ? AND created_at >= ?');
  const addCandidate = database.prepare('INSERT OR IGNORE INTO organizer_candidates VALUES (?, ?, ?, ?, ?)');
  const trimCandidates = database.prepare(`
    DELETE FROM organizer_candidates WHERE id NOT IN (SELECT id FROM organizer_candidates ORDER BY created_at DESC, rowid DESC LIMIT 72)
  `);
  const candidateById = database.prepare('SELECT id, text FROM organizer_candidates WHERE id = ?');
  const removeCandidate = database.prepare('DELETE FROM organizer_candidates WHERE id = ?');
  const readCandidates = database.prepare(`
    SELECT c.id, c.text, c.created_at AS createdAt, s.message AS source
    FROM organizer_candidates c LEFT JOIN organizer_samples s ON c.source_id = s.id
    ORDER BY c.created_at DESC, c.rowid DESC
  `);
  let timer;
  let running;
  let closed = false;
  let collection = 0;
  const isEnabled = (state) => Boolean(state.enabled || chatter?.enabled());

  function cancel() {
    collection++;
    running?.abort();
  }

  function trim() {
    trimByDate.run(now() - SAMPLE_LIFETIME);
    trimByCount.run(SAMPLE_LIMIT);
  }

  function status() {
    const state = readState.get();
    return {
      enabled: Boolean(state.enabled), chatterEnabled: Boolean(chatter?.enabled()), intervalHours: state.interval_hours,
      nextAt: state.next_at, lastAt: state.last_at, lastStatus: state.last_status,
      running: Boolean(running && !running.signal.aborted),
      sampleCount: samplesPending.get(state.cursor, now() - SAMPLE_LIFETIME).total,
      candidates: readCandidates.all(),
    };
  }

  function schedule() {
    clearTimeout(timer);
    if (closed || running || !canRun()) return;
    const state = readState.get();
    if (!isEnabled(state)) return;
    const delay = Math.max(0, Math.min(state.interval_hours * HOUR, (state.next_at ?? now()) - now()));
    timer = setTimeout(() => { void run().catch(() => {}); }, delay);
    timer.unref();
  }

  function chooseWorkflow(batch) {
    const lastId = batch.at(-1).id;
    for (const sample of batch) {
      const state = sample.skillId && skills.stateOf(sample.skillId);
      if (!state?.enabled || state.hash !== sample.skillHash || skills.hasDraft(state.id)) continue;
      const examples = readExamples.all(state.id, state.hash, lastId, now() - SAMPLE_LIFETIME, WORKFLOW_EXAMPLES);
      if (examples.length < WORKFLOW_EXAMPLES) continue;
      const run = { id: state.id, activation: state.activation };
      const version = skills.load(run);
      if (version && version.instructions.length <= 8_000) return { run, version, examples };
    }
    return null;
  }

  async function run() {
    if (closed || running) return;
    const state = readState.get();
    if (!isEnabled(state)) throw new Error('请先开启定期整理或互动语录更新。');
    if (!canRun()) throw new Error('请先配置默认对话模型。');
    clearTimeout(timer);
    const controller = new AbortController();
    running = controller;
    const revision = memory.revision();
    notify('organizer');
    try {
      trim();
      const batch = readBatch.all(state.cursor, now() - SAMPLE_LIFETIME, BATCH_SIZE);
      const memoryBatch = state.enabled ? batch.filter(({ message }) => message) : [];
      const chatterSnapshot = chatter?.snapshot(batch);
      const batchLastId = batch.at(-1)?.id ?? state.cursor;
      if (!memoryBatch.length && !chatterSnapshot) {
        writeRun.run(batchLastId, now() + state.interval_hours * HOUR, now(), '最近没有新的对话片段。', 0);
        return;
      }
      const workflow = memoryBatch.length ? chooseWorkflow(memoryBatch) : null;
      const result = await analyze({
        samples: memoryBatch.map(({ id, message }) => ({ id, message })),
        workflow: workflow ? {
          name: workflow.run.id,
          instructions: workflow.version.instructions,
          examples: workflow.examples,
        } : null,
        chatter: chatterSnapshot ? {
          ...chatterSnapshot.context,
          exchanges: batch.filter(({ persona, chatterMessage }) => persona === chatterSnapshot.context.persona && chatterMessage)
            .map(({ chatterMessage, assistant }) => ({ user: chatterMessage, assistant: assistant || undefined })),
        } : null,
      }, controller.signal);
      if (closed || controller.signal.aborted || memory.revision() !== revision) return;
      const changes = transaction(database, () => {
        const ids = new Set(memoryBatch.map(({ id }) => id));
        let saved = 0;
        for (const item of result.candidates ?? []) {
          const text = boundedText(item?.text, 400);
          if (!text || !ids.has(item?.sourceId) || memory.hasText(text)) continue;
          saved += addCandidate.run(randomUUID(), text, normalizeSearch(text) || text.toLowerCase(), item.sourceId, now()).changes;
        }
        trimCandidates.run();
        const drafted = workflow && result.draft && skills.propose(result.draft, workflow.run, workflow.examples.length);
        const lines = chatter?.finish(result.chatterChanges, chatterSnapshot) ?? 0;
        const notes = [saved ? `${saved} 条记忆候选` : '', drafted ? '1 份技能草稿' : '', lines ? `${lines} 条语录更新` : ''].filter(Boolean);
        const hasMore = batch.length === BATCH_SIZE && samplesPending.get(batchLastId, now() - SAMPLE_LIFETIME).total > 0;
        const nextAt = now() + (hasMore ? DRAIN_DELAY_MS : state.interval_hours * HOUR);
        writeRun.run(batchLastId, nextAt, now(),
          notes.length ? `整理好了，新增${notes.join('、')}。` : '整理完成，这批对话暂无可采纳的新内容。', 0);
        return { drafted, lines };
      });
      if (changes.drafted) notify('skills');
      if (changes.lines) notify('chatter');
    } catch (error) {
      if (closed || controller.signal.aborted) return;
      const reason = boundedText(error instanceof Error ? error.message : '', 160);
      if (state.retries < RETRY_DELAYS.length) {
        const delay = RETRY_DELAYS[state.retries];
        writeRun.run(state.cursor, now() + delay, now(), `整理遇到问题，会再试一次。${reason ? ` ${reason}` : ''}`, state.retries + 1);
      } else {
        // Quarantine poison batch after max retries so subsequent samples are never permanently blocked
        const stuck = readBatch.all(state.cursor, now() - SAMPLE_LIFETIME, BATCH_SIZE);
        const nextCursor = stuck.at(-1)?.id ?? state.cursor;
        writeRun.run(nextCursor, now() + state.interval_hours * HOUR, now(),
          `多次整理失败，已跳过异常批次并等待下个周期。${reason ? ` ${reason}` : ''}`, 0);
      }
    } finally {
      running = undefined;
      if (!closed) {
        schedule();
        notify('organizer');
      }
    }
  }

  function purgeInputs(clearCandidates = false) {
    database.exec('DELETE FROM organizer_samples');
    chatter?.clearInteractions();
    if (clearCandidates) {
      database.exec("DELETE FROM organizer_candidates; UPDATE organizer_state SET last_status = '', last_at = NULL, retries = 0");
      skills.clearDrafts();
    }
  }

  return {
    status,
    start() {
      trim();
      schedule();
    },
    wake() {
      trim();
      schedule();
    },
    setPreferences(input) {
      if (typeof input?.enabled !== 'boolean' || !INTERVALS.includes(input.intervalHours)) throw new Error('整理设置无效。');
      const previous = readState.get();
      if (Boolean(previous.enabled) === input.enabled && previous.interval_hours === input.intervalHours) return status();
      transaction(database, () => {
        writeSettings.run(Number(input.enabled), input.intervalHours, isEnabled(input) ? now() + input.intervalHours * HOUR : null);
        if (!input.enabled) database.exec(`
          DELETE FROM organizer_samples WHERE chatter_message IS NULL;
          UPDATE organizer_samples SET message = '', skill_id = NULL, skill_hash = NULL;
        `);
      });
      cancel();
      schedule();
      notify('organizer');
      return status();
    },
    providerChanged() {
      cancel();
      schedule();
      notify('organizer');
    },
    collection: () => collection,
    record(expectedCollection, message, skill, exchange) {
      if (closed || collection !== expectedCollection) return;
      const state = readState.get();
      if (!isEnabled(state)) return;
      const text = boundedText(message, 400);
      if (!text || SECRET_PATTERN.test(text)) return;
      const cleanedReply = typeof exchange?.reply === 'string'
        ? exchange.reply.replace(/[\[【]\s*(?:emotion|action)\s*[:：]\s*[a-z0-9_-]+\s*[\]】]/gi, '').trim()
        : exchange?.reply;
      const chatterMessage = chatter?.enabled() && chatterSample(message);
      if (!state.enabled && !chatterMessage) return;
      transaction(database, () => {
        append.run(state.enabled ? text : '', state.enabled ? skill?.id ?? null : null,
          state.enabled ? skill?.hash ?? null : null, now(),
          chatterMessage ? chatterSample(cleanedReply, 300) : null,
          chatterMessage ? exchange?.persona ?? null : null, chatterMessage || null);
        trim();
      });
      notify('organizer');
    },
    run,
    chatterChanged(enabled) {
      const state = readState.get();
      transaction(database, () => {
        if (!enabled) database.exec(`
          DELETE FROM organizer_samples WHERE message = '';
          UPDATE organizer_samples SET assistant = NULL, persona = NULL, chatter_message = NULL;
        `);
        if (!state.enabled) writeSettings.run(0, state.interval_hours, enabled ? now() + state.interval_hours * HOUR : null);
      });
      cancel();
      schedule();
      notify('organizer');
    },
    purgeInputs,
    discard() {
      transaction(database, () => purgeInputs());
      cancel();
      schedule();
      notify('organizer');
    },
    memoryChanged() {
      cancel();
      schedule();
      notify('organizer');
    },
    review(input) {
      if (input?.action !== 'accept' && input?.action !== 'dismiss') throw new Error('记忆候选操作无效。');
      const item = typeof input.id === 'string' && candidateById.get(input.id);
      if (!item) throw new Error('这条候选已经移除。');
      const fact = transaction(database, () => {
        const saved = input.action === 'accept' ? memory.accept(input.text ?? item.text).fact : null;
        removeCandidate.run(item.id);
        return saved;
      });
      notify('organizer');
      if (fact) notify('memory');
      return fact;
    },
    close() {
      closed = true;
      clearTimeout(timer);
      cancel();
    },
  };
}
