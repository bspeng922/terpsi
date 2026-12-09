import { randomUUID } from 'node:crypto';
import { boundedText, normalizeSearch, searchTokens, transaction } from './companion-db.mjs';

const PAGE_SIZE = 24;
const FACT_LIMIT = 1000;
const REQUEST_TTL_MS = 30 * 86400000;
const QUERY_FILLERS = new Set([
  '用户', '什么', '我的', '你的', '记得', '你还记', '还记得', '日记本', '记忆里', '叫什么', '是什么',
  '我还', '你还', '吗', '的', '了', '喜欢', '常用', '怎么', '知道', '请问', '一下', '有没有',
  'the', 'is', 'in', 'on', 'what', 'who', 'which', 'when', 'where', 'remember', 'you', 'that', 'there', 'way',
]);
const REMINDER_INTENT = /(?:提醒我|叫我|闹钟|定时|倒计时|分钟后|小时后|明天|后天|下周|\d{1,2}[:：点]\d{0,2})/u;
const FORGET_QUESTION = /(?:怎么办|咋办|怎么|如何|为什么|为啥|找回|重置|恢复)/u;
const recallQuestion = /还记得|记得.{0,30}吗|记忆[里中]|日记本|叫什么|是什么|是谁|什么时[候间]|哪[天里个]|几[点号月]|(?:do you remember|what(?:'s| is)|who is|when is)\b/iu;
const remember = /^(?:(?:请你?|麻烦你|帮我|能不能|你能|可以|给我)\s*)*(?:记住|记下(?:来)?|记一下|记着|别忘了|remember\b)\s*[：:，,]?\s*(.+)$/isu;
const forget = /^(?:(?:请你?|帮我)\s*)*(?:忘记|忘掉|(?:从)?(?:日记本|记忆)(?:里|中)?(?:删掉|删除)|forget\b)\s*[：:，,]?\s*(.+)$/isu;
const replace = /^(?:请|帮我|请帮我)?\s*(?:(?:把|将)(?:(?:记忆|日记本)(?:里|中)的)?|(?:记忆|日记本)(?:里|中)的)(.+?)\s*(?:改为|改成|换成|更正为|纠正为)\s*(.+)$/su;
const referent = /^(?:这(?:件事|条(?:记忆|记录)?)|刚才那(?:件事|条(?:记忆|记录)?)|that|this)$/iu;

function phrase(value, limit = 1500) {
  return boundedText(value, limit).replace(/^(?:「|『|“|")/u, '').replace(/[。.!！\s]+$/u, '')
    .replace(/(?:」|』|”|")$/u, '').trim();
}

function factKey(value) {
  return normalizeSearch(value);
}

function factText(value) {
  const text = boundedText(value, FACT_LIMIT + 1);
  if (text.length > FACT_LIMIT) throw new Error('一条记忆最多可写 1000 个字符。');
  if (!text) throw new Error('请写下要记住的内容。');
  return text;
}

export function parseMemoryCommand(message) {
  const save = remember.exec(message);
  if (save) {
    const value = phrase(save[1]);
    if (value && !/[？?]$/u.test(value)
      && !REMINDER_INTENT.test(value)
      && !/^(?:了[吗没]|了吗|吗|没|了吗[。！]?|什么|怎么|如何|没有|没错|this|that|这件事|刚才说的)$/iu.test(value)) {
      return { kind: 'save', value };
    }
  }
  const remove = forget.exec(message);
  if (remove) {
    const value = phrase(remove[1]);
    if (value && !/[？?]$/u.test(value) && !FORGET_QUESTION.test(value)) return { kind: 'delete', value };
  }
  const change = replace.exec(message);
  if (change) {
    const value = phrase(change[1], 200);
    const replacement = phrase(change[2], 400);
    const qualified = /记忆[里中]|日记本/u.test(message);
    if (value && replacement && !/[？?]$/u.test(replacement)
      && (qualified || !/(?:你|桌宠|伙伴|角色)的?(?:名字|名称|性格|比例|大小)|^(?:名字|名称|性格|比例|大小)$/u.test(value))) {
      return { kind: 'replace', value, replacement, qualified };
    }
  }
  return null;
}

export function isMemoryQuestion(message) {
  return recallQuestion.test(message) || /[？?]\s*$/u.test(message);
}

export function createCompanionMemory(database, onChange = () => {}, invalidateInputs = () => {}) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS diary_state (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      revision INTEGER NOT NULL DEFAULT 0
    );
    INSERT OR IGNORE INTO diary_state(singleton) VALUES (1);
    CREATE TABLE IF NOT EXISTS diary_facts (
      id TEXT PRIMARY KEY,
      text TEXT NOT NULL,
      fact_key TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS diary_facts_updated ON diary_facts(updated_at DESC, id);
    CREATE TABLE IF NOT EXISTS diary_requests (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      fact_id TEXT REFERENCES diary_facts(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS diary_search USING fts5(fact_key, content='diary_facts', content_rowid='rowid', tokenize='trigram');
    INSERT INTO diary_search(diary_search, rank) VALUES ('secure-delete', 1);
    CREATE TRIGGER IF NOT EXISTS diary_insert AFTER INSERT ON diary_facts BEGIN
      INSERT INTO diary_search(rowid, fact_key) VALUES (new.rowid, new.fact_key);
    END;
    CREATE TRIGGER IF NOT EXISTS diary_delete AFTER DELETE ON diary_facts BEGIN
      INSERT INTO diary_search(diary_search, rowid, fact_key) VALUES ('delete', old.rowid, old.fact_key);
    END;
    CREATE TRIGGER IF NOT EXISTS diary_update AFTER UPDATE OF fact_key ON diary_facts BEGIN
      INSERT INTO diary_search(diary_search, rowid, fact_key) VALUES ('delete', old.rowid, old.fact_key);
      INSERT INTO diary_search(rowid, fact_key) VALUES (new.rowid, new.fact_key);
    END;
  `);

  const columns = 'id, text, source, created_at AS createdAt, updated_at AS updatedAt';
  const byId = database.prepare(`SELECT ${columns} FROM diary_facts WHERE id = ?`);
  const byKey = database.prepare(`SELECT ${columns} FROM diary_facts WHERE fact_key = ?`);
  const byRequest = database.prepare('SELECT kind, fact_id AS factId FROM diary_requests WHERE id = ?');
  const addRequest = database.prepare('INSERT INTO diary_requests VALUES (?, ?, ?, ?)');
  const pruneRequests = database.prepare('DELETE FROM diary_requests WHERE created_at < ?');
  const addFact = database.prepare('INSERT INTO diary_facts VALUES (?, ?, ?, ?, ?, ?)');
  const updateFact = database.prepare('UPDATE diary_facts SET text = ?, fact_key = ?, updated_at = ? WHERE id = ?');
  const removeFact = database.prepare('DELETE FROM diary_facts WHERE id = ?');
  const contains = database.prepare(`SELECT ${columns} FROM diary_facts WHERE instr(text, ?) > 0 ORDER BY updated_at DESC LIMIT 5`);
  const revision = database.prepare('SELECT revision FROM diary_state WHERE singleton = 1');
  const bump = database.prepare('UPDATE diary_state SET revision = revision + 1 WHERE singleton = 1');
  const ordered = database.prepare(`SELECT ${columns} FROM diary_facts ORDER BY updated_at DESC, id LIMIT ? OFFSET ?`);
  const searchPage = database.prepare(`SELECT ${columns} FROM diary_facts WHERE instr(fact_key, ?) > 0 ORDER BY updated_at DESC, id LIMIT ? OFFSET ?`);
  const searchIndex = database.prepare(`
    SELECT f.id, f.text, f.source, f.created_at AS createdAt, f.updated_at AS updatedAt, s.rank AS bm25
    FROM diary_search s
    JOIN diary_facts f ON f.rowid = s.rowid
    WHERE diary_search MATCH ?
    ORDER BY s.rank LIMIT 64
  `);

  function save(text, source) {
    const cleaned = factText(text);
    const key = factKey(cleaned);
    const existing = byKey.get(key);
    if (existing) return { fact: existing, changed: false };
    const id = randomUUID();
    const now = Date.now();
    addFact.run(id, cleaned, key, source, now, now);
    return { fact: byId.get(id), changed: true };
  }

  // Privacy changes invalidate snapshots before the next request can read them.
  function change(operation, invalidate) {
    let result;
    transaction(database, () => {
      result = operation();
      if (result?.changed && invalidate) {
        bump.run();
        invalidateInputs();
      }
    });
    if (result?.changed) onChange(invalidate);
    return result;
  }

  function update(id, text) {
    const current = byId.get(id);
    if (!current) throw new Error('这条记忆已经移除。');
    const cleaned = factText(text);
    if (current.text === cleaned) return { fact: current, changed: false };
    const key = factKey(cleaned);
    const duplicate = byKey.get(key);
    if (duplicate && duplicate.id !== id) throw new Error('日记本已记下这句话，可以移除重复的记录。');
    updateFact.run(cleaned, key, Date.now(), id);
    return { fact: byId.get(id), changed: true };
  }

  function matchingFacts(value, lastFactId) {
    if (referent.test(value)) {
      const lastFact = typeof lastFactId === 'string' && byId.get(lastFactId);
      return lastFact ? [lastFact] : [];
    }
    const exact = byKey.get(factKey(value));
    return exact ? [exact] : contains.all(value);
  }

  function command(message, requestId, lastFactId) {
    const action = parseMemoryCommand(message);
    if (!action) return null;
    const validId = typeof requestId === 'string' && /^[\da-f-]{36}$/i.test(requestId);
    if (validId) {
      const replay = byRequest.get(requestId);
      if (replay) {
        const fact = replay.factId && byId.get(replay.factId);
        return {
          reply: fact ? `这条记忆已经处理过了。「${fact.text}」` : '这条记忆操作已经处理过了。',
          factId: fact?.id,
        };
      }
    }
    const matches = action.kind === 'save' ? [] : matchingFacts(action.value, lastFactId);
    if (action.kind !== 'save' && matches.length !== 1) {
      if (!matches.length && action.kind === 'replace' && !action.qualified) return null;
      return {
        reply: matches.length
          ? `我找到了多条记忆。可以在日记本选择一条，或说出更完整的内容。\n${matches.map(({ text }) => `「${text}」`).join('\n')}`
          : '我还找不到你指的那条记忆。你可以说出它的内容，或在日记本里选一条。',
      };
    }
    const result = change(() => {
      const now = Date.now();
      const target = matches[0];
      let output;
      if (action.kind === 'save') {
        const saved = save(action.value, 'explicit');
        output = { ...saved, reply: `${saved.changed ? '我记下了' : '我已经记下过'}。「${saved.fact.text}」` };
      } else if (action.kind === 'replace') {
        const text = factKey(target.text) === factKey(action.value) || referent.test(action.value)
          ? action.replacement : target.text.replaceAll(action.value, () => action.replacement);
        const edited = update(target.id, text);
        output = { ...edited, reply: `日记本里的这条记忆已经更新。「${edited.fact.text}」` };
      } else {
        removeFact.run(target.id);
        output = { changed: true, reply: '我已经从日记本忘掉这条记忆了。' };
      }
      if (validId) {
        addRequest.run(requestId, action.kind, output.fact?.id ?? null, now);
        pruneRequests.run(now - REQUEST_TTL_MS);
      }
      return output;
    }, action.kind !== 'save');
    return { reply: result.reply, factId: result.fact?.id };
  }

  function recall(question) {
    const allTokens = searchTokens(boundedText(question, 600)).filter((token) => !QUERY_FILLERS.has(token));
    if (!allTokens.length) return [];
    const long = allTokens.filter((token) => Array.from(token).length >= 3);
    const short = allTokens.filter((token) => Array.from(token).length === 2);
    const single = allTokens.filter((token) => Array.from(token).length === 1);
    const results = new Map();
    const bm25Map = new Map();
    if (long.length) {
      const ftsQuery = long.slice(0, 20).map((token) => `"${token.replaceAll('"', '')}"`).join(' OR ');
      for (const row of searchIndex.all(ftsQuery)) {
        const { bm25, ...fact } = row;
        results.set(fact.id, fact);
        bm25Map.set(fact.id, Number.isFinite(bm25) ? -bm25 : 0);
      }
    }
    // Always merge 2-char entity hits so incidental 3-gram matches cannot starve short Chinese entities
    for (const token of short.slice(0, 8)) {
      for (const row of searchPage.all(token, 12, 0)) {
        if (!results.has(row.id)) results.set(row.id, row);
      }
    }
    if (!results.size && single.length) {
      for (const token of single.slice(0, 4)) {
        for (const row of searchPage.all(token, 8, 0)) {
          if (!results.has(row.id)) results.set(row.id, row);
        }
      }
    }
    return [...results.values()].map((row) => {
      const value = normalizeSearch(row.text);
      const strong = long.filter((token) => value.includes(token)).length;
      const weak = short.filter((token) => value.includes(token)).length;
      const tiny = !strong && !weak ? single.filter((token) => value.includes(token)).length : 0;
      const bm25Bonus = Math.min(3, bm25Map.get(row.id) ?? 0);
      return { row, score: strong * 3.5 + weak * 1.5 + tiny * 0.5 + bm25Bonus, hits: strong + weak + tiny };
    }).filter(({ hits }) => hits > 0)
      .sort((a, b) => b.score - a.score || b.row.updatedAt - a.row.updatedAt)
      .slice(0, 5).map(({ row }) => row);
  }

  return {
    revision: () => revision.get().revision,
    hasText: (text) => Boolean(byKey.get(factKey(text))),
    command,
    recall,
    list(input) {
      const query = factKey(boundedText(input?.query, 300));
      const offset = Number.isSafeInteger(input?.offset) ? Math.max(0, input.offset) : 0;
      const rows = query ? searchPage.all(query, PAGE_SIZE + 1, offset) : ordered.all(PAGE_SIZE + 1, offset);
      return {
        items: rows.slice(0, PAGE_SIZE), previousOffset: offset ? Math.max(0, offset - PAGE_SIZE) : null,
        nextOffset: rows.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
      };
    },
    add: (text) => change(() => save(text, 'explicit'), false).fact,
    accept: (text) => save(text, 'reviewed'),
    edit: (id, text) => change(() => update(id, text), true).fact,
    delete: (id) => change(() => ({ changed: removeFact.run(id).changes > 0 }), true).changed,
    clear: () => change(() => {
      database.exec('DELETE FROM diary_facts; DELETE FROM diary_requests');
      return { changed: true };
    }, true),
    export: () => ordered.all(-1, 0),
  };
}
