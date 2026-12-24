import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BrowserWindow, dialog, screen, shell } from 'electron';
import { readAgentSkillPackage } from './agent-skill-package.mjs';
import { createAgentSkillStore } from './agent-skill-store.mjs';
import { createCompanionChat } from './companion-chat.mjs';
import { openCompanionDatabase } from './companion-db.mjs';
import { createCompanionMemory } from './companion-memory.mjs';
import { createCompanionOrganizer } from './companion-organizer.mjs';
import { createChatterStore } from './chatter-store.mjs';
import { desktopMenuLabels } from './desktop-i18n.mjs';
import { createFileSkill, safeMoveFile } from './file-skill.mjs';
import { openGlassDialog } from './glass-dialog.mjs';
import { createMcpTrustRegistry } from './mcp-trust.mjs';
import { BUILTIN_MOTION_IDS, PRESET_ACTION_IDS } from './motion-format.mjs';
import { createMotionStore } from './motion-store.mjs';

export function registerCompanionFeatures({ userDir, ai, canChat, handle, listen, send, owner, moveFile, getLocale, iconPath, icon }) {
  const database = openCompanionDatabase(path.join(userDir, 'companion.sqlite3'));
  database.exec('CREATE TABLE IF NOT EXISTS file_skill_grant (id INTEGER PRIMARY KEY CHECK (id=1), grant_json TEXT)');
  const writeGrant = database.prepare('INSERT OR REPLACE INTO file_skill_grant VALUES (1, ?)');
  const savedGrant = database.prepare('SELECT grant_json FROM file_skill_grant WHERE id=1').get();
  const files = createFileSkill({
    saved: savedGrant ? JSON.parse(savedGrant.grant_json) : null,
    persist: (grant) => writeGrant.run(JSON.stringify(grant)),
    trash: (file) => shell.trashItem(file),
    move: moveFile ?? safeMoveFile,
    protectedPaths: [userDir],
  });
  const mcpTrust = createMcpTrustRegistry({
    database,
    async confirm({ command, args }) {
      const parent = owner?.();
      const cmdLine = [command, ...args].join(' ').slice(0, 260);
      const labels = desktopMenuLabels(getLocale?.(), {});
      const controller = openGlassDialog({
        BrowserWindow,
        screen,
        parent,
        iconPath,
        icon,
        locale: getLocale?.(),
        height: 344,
        tone: 'warning',
        badge: labels.mcpConfirmBadge,
        title: labels.mcpConfirmTitle,
        detail: labels.mcpConfirmDetail,
        codeBlock: cmdLine,
        statusNote: { text: labels.mcpConfirmCaution, tone: 'caution' },
        confirmLabel: labels.mcpConfirmAllow,
        cancelLabel: labels.mcpConfirmCancel,
        closeLabel: labels.close,
        confirmIcon: 'shield',
      });
      return controller.promise;
    },
  });
  let chat;
  let organizer;
  let prepared;
  let picking = false;
  let pickingRoot = false;
  const actions = new Set();
  const notify = (area) => send('companion:changed', area);
  const motions = createMotionStore(database, notify);

  function abortInvalidActions() {
    for (const request of actions) {
      if (!chat.valid(request.context)) request.controller.abort(new Error('本轮用到的日记或技能有变化。'));
    }
  }

  const skills = createAgentSkillStore(database, (id) => {
    chat?.invalidateSkill(id);
    abortInvalidActions();
    notify('skills');
  });
  const memory = createCompanionMemory(database, (invalidating) => {
    if (invalidating) {
      chat?.invalidateMemory();
      abortInvalidActions();
      files.discard();
      organizer.memoryChanged();
      notify('skills');
    }
    notify(invalidating ? 'memory-invalidated' : 'memory');
  }, () => organizer.purgeInputs(true));
  const chatter = createChatterStore(database, notify);
  organizer = createCompanionOrganizer({ database, memory, skills, chatter, analyze: ai.organize, canRun: canChat, notify });
  chat = createCompanionChat({ ai, memory, skills, organizer, canChat, fileGrant: files.status });

  function cancelActions() {
    for (const request of actions) request.controller.abort(new Error('对话已结束。'));
  }

  handle('ai:chat', chat.chat);
  handle('companion:check-chat-context', chat.valid);
  handle('companion:clear-conversation', () => {
    chat.cancel();
    cancelActions();
    files.discard();
    organizer.discard();
  });

  handle('companion:list-skills', skills.list);
  handle('companion:preview-skill', async (kind) => {
    if (picking) return null;
    if (kind !== 'folder' && kind !== 'file') throw new Error('请选择技能文件夹或技能文件。');
    prepared = undefined;
    picking = true;
    try {
      const choice = await dialog.showOpenDialog(owner(), kind === 'folder'
        ? { title: '选择 Agent Skill 文件夹', properties: ['openDirectory'] }
        : { title: '选择 SKILL.md 或 ZIP', properties: ['openFile'], filters: [{ name: 'Agent Skill', extensions: ['md', 'zip'] }] });
      if (choice.canceled || !choice.filePaths[0]) return null;
      const version = await readAgentSkillPackage(choice.filePaths[0]);
      const previous = skills.stateOf(version.manifest.id);
      const token = randomUUID();
      prepared = { token, version, activation: previous?.activation ?? null, expiresAt: Date.now() + 15 * 60000 };
      return {
        ...version.manifest, token, update: Boolean(previous), sameVersion: previous?.hash === version.manifest.hash,
        instructions: version.content.instructions, references: version.content.references.map(({ path: relative }) => relative),
      };
    } finally {
      picking = false;
    }
  });
  handle('companion:install-skill', (token) => {
    if (!prepared || token !== prepared.token || prepared.expiresAt < Date.now()) throw new Error('预览已失效，请重新选择技能文件。');
    skills.install(prepared.version, prepared.activation);
    prepared = undefined;
  });
  listen('companion:discard-preview', (token) => {
    if (prepared?.token === token) prepared = undefined;
  });
  handle('companion:update-skill', skills.update);
  handle('companion:read-draft', skills.draftDetails);
  handle('companion:review-draft', skills.review);

  handle('companion:list-memory', memory.list);
  handle('companion:save-memory', (input) => input?.id == null ? memory.add(input?.text) : memory.edit(input.id, input.text));
  handle('companion:delete-memory', (id) => {
    if (typeof id !== 'string') throw new Error('请选择要移除的记忆。');
    return memory.delete(id);
  });
  handle('companion:clear-memory', () => { memory.clear(); });
  handle('companion:export-memory', async () => {
    const result = await dialog.showSaveDialog(owner(), {
      title: '导出日记本',
      defaultPath: 'Terpsi-日记本.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return false;
    const data = { schemaVersion: 1, exportedAt: new Date().toISOString(), facts: memory.export() };
    await writeFile(result.filePath, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    return true;
  });
  handle('companion:organizer-status', organizer.status);
  handle('companion:organizer-preferences', organizer.setPreferences);
  handle('companion:organize-now', organizer.run);
  handle('companion:review-memory', organizer.review);
  handle('companion:chatter-list', chatter.list);
  handle('companion:chatter-edit', chatter.edit);
  handle('companion:chatter-restore', chatter.restore);
  handle('companion:chatter-settings', (enabled) => {
    if (chatter.toggle(enabled)) organizer.chatterChanged(enabled);
  });
  handle('companion:chatter-suggest', chatter.suggest);
  listen('companion:chatter-interaction', chatter.interaction);
  handle('companion:file-status', files.status);
  handle('companion:file-choose-root', async () => {
    if (pickingRoot) return files.status();
    pickingRoot = true;
    const { revision } = files.status();
    try {
      const choice = await dialog.showOpenDialog(owner(), { title: '授权文件工作目录', properties: ['openDirectory'] });
      if (choice.canceled || !choice.filePaths[0] || files.status().revision !== revision) return files.status();
      const status = files.grant(choice.filePaths[0]);
      notify('files');
      return status;
    } finally {
      pickingRoot = false;
    }
  });
  handle('companion:file-revoke', () => {
    const status = files.revoke();
    notify('files');
    return status;
  });
  handle('companion:file-prepare', (input) => {
    if (!input?.context?.fileRevision || !chat.valid(input.context)) throw new Error('工作目录或本轮对话有变化，请重新发起文件操作。');
    return files.prepare(input.name, input.args, input.context);
  });
  handle('companion:file-confirm', (token) => files.confirm(token, chat.valid));
  listen('companion:file-discard', (token) => files.discard(token));
  handle('motion:list', motions.list);
  handle('motion:read', motions.read);
  handle('motion:import', motions.import);
  handle('motion:delete', motions.deleteClip);
  handle('motion:save-sequence', motions.saveSequence);
  handle('motion:delete-sequence', motions.deleteSequence);
  handle('motion:generate-ai', (input) => ai.generateMotion(input));
  handle('motion:compose-ai', (input) => {
    const clipIds = new Set(motions.list().clips.map(({ id }) => id));
    return ai.generateChoreography(
      input,
      (id) => PRESET_ACTION_IDS.includes(id) || BUILTIN_MOTION_IDS.includes(id) || clipIds.has(id),
    );
  });
  organizer.start();

  return {
    runChatAction(context, operation) {
      if (context == null) return operation();
      if (!chat.valid(context)) throw new Error('本轮用到的日记或技能有变化，请重新发起。');
      const controller = new AbortController();
      const request = { context, controller };
      actions.add(request);
      return Promise.resolve().then(async () => {
        controller.signal.throwIfAborted();
        const result = await operation(controller.signal);
        controller.signal.throwIfAborted();
        return result;
      }).finally(() => actions.delete(request));
    },
    resume: organizer.wake,
    providerChanged: organizer.providerChanged,
    authorizeStdioMcp: mcpTrust.authorize,
    close() {
      chat.cancel();
      cancelActions();
      organizer.close();
      database.close();
    },
  };
}
