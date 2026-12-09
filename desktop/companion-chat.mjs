import { boundedText } from './companion-db.mjs';
import { isMemoryQuestion } from './companion-memory.mjs';

function offlineRecall(facts) {
  const statements = facts.slice(0, 3).map(({ text }) => `「${text}」`).join('\n');
  return facts.length === 1 ? `我记得这条。\n${statements}` : `我找到了几条相关的记忆。\n${statements}`;
}

function workflowContext(version, requestedPaths = []) {
  const references = new Map(version.references.map(({ path, text }) => [path, text]));
  return {
    id: version.run.id,
    instructions: version.instructions.slice(0, 16_000),
    allowedTools: version.manifest.allowedTools,
    paths: [...references.keys()].slice(0, 120),
    references: requestedPaths.map((path) => {
      const text = references.get(path);
      return text === undefined ? { path, unavailable: true } : { path, text: text.slice(0, 12_000), truncated: text.length > 12_000 };
    }),
  };
}

export function createCompanionChat({ ai, memory, skills, organizer, canChat, fileGrant = () => ({ root: null }) }) {
  let active;

  function cancel(reason = '对话已取消。') {
    active?.controller.abort(new Error(reason));
  }

  function valid(context) {
    return context?.memoryRevision === memory.revision() && (!context.skillRun || skills.valid(context.skillRun))
      && (context.fileRevision === undefined || context.fileRevision === fileGrant().revision);
  }

  async function chat(body) {
    const message = boundedText(body?.message, 1500);
    if (!message) throw new Error('请输入对话内容。');
    cancel();
    const snapshot = memory.revision();
    const sameHistory = body.historyRevision === snapshot;
    const local = memory.command(message, body.requestId, sameHistory ? body.lastMemoryId : undefined);
    if (local) {
      return { reply: local.reply, functionCalls: [], local: true, memoryRevision: memory.revision(), memoryFactId: local.factId };
    }

    const request = { controller: new AbortController(), skillRun: null };
    active = request;
    const { signal } = request.controller;
    const collection = organizer.collection();
    const grant = fileGrant();
    const input = { ...body, message, history: sameHistory ? body.history : [] };
    const matches = memory.recall(message);
    const facts = matches.map(({ text }) => text);
    const recall = Boolean(matches.length && isMemoryQuestion(message) && !body.preferredSkill);
    const memoryFactId = recall && matches.length === 1 ? matches[0].id : undefined;
    const catalog = body.preferredSkill ? [] : skills.catalog();
    let version;
    function select(entry) {
      if (!entry || !skills.valid(entry)) throw new Error('这个技能正在暂歇或版本有变，请重新发起。');
      request.skillRun = { id: entry.id, activation: entry.activation };
      version = skills.load(request.skillRun);
      if (!version) throw new Error('这个技能的工作流暂时无法读取。');
    }

    try {
      if (body.preferredSkill) select(body.preferredSkill);
      if (!canChat() && recall) return { reply: offlineRecall(matches), functionCalls: [], local: true, memoryRevision: snapshot, memoryFactId };
      let result;
      if (!version) {
        result = await ai.chat(input, { facts, catalog, signal, fileRoot: grant.root });
        signal.throwIfAborted();
        const selection = result.functionCalls.find(({ name }) => name === 'load_agent_skill');
        if (selection) {
          const matched = catalog.find(({ id }) => id === selection.args.id);
          if (matched) {
            select(matched);
          } else {
            // Recover gracefully from hallucinated skill ID instead of aborting the user's turn
            result = await ai.chat(input, { facts, catalog: [], signal, fileRoot: grant.root });
            signal.throwIfAborted();
          }
        }
      }
      if (version) {
        result = await ai.chat(input, { facts, workflow: workflowContext(version), readReferences: true, signal, fileRoot: grant.root });
        signal.throwIfAborted();
        const paths = [...new Set(result.functionCalls.filter(({ name }) => name === 'read_skill_reference').map(({ args }) => args.path))];
        if (paths.length) {
          result = await ai.chat(input, { facts, workflow: workflowContext(version, paths.slice(0, 3)), signal, fileRoot: grant.root });
          signal.throwIfAborted();
        }
      }
      const fileTurn = result.functionCalls.some(({ name }) => name.startsWith('file_'));
      if (fileTurn && (!grant.root || grant.revision !== fileGrant().revision)) {
        throw new Error('文件工作目录已变更，请重新发起。');
      }
      const context = { memoryRevision: snapshot, skillRun: request.skillRun ?? undefined, fileRevision: fileTurn ? grant.revision : undefined };
      if (!valid(context)) throw new Error('本轮用到的日记或技能有变化，请重新发起。');
      const completed = version && result.reply && !result.functionCalls.length ? version.manifest : null;
      if (!recall && !fileTurn) {
        organizer.record(collection, message, completed, { persona: body.persona, reply: result.reply });
      }
      return { ...result, ...context, memoryFactId };
    } catch (error) {
      signal.throwIfAborted();
      if (recall && !version) {
        return { reply: offlineRecall(matches), functionCalls: [], local: true, memoryRevision: snapshot, memoryFactId };
      }
      throw error;
    } finally {
      if (active === request) active = undefined;
    }
  }

  return {
    chat,
    cancel,
    valid,
    invalidateMemory: () => cancel('日记本内容有变，请重新发起这次对话。'),
    invalidateSkill(id) {
      if (active?.skillRun?.id === id && !skills.valid(active.skillRun)) cancel('这个技能正在暂歇或版本有变，请重新发起。');
    },
  };
}
