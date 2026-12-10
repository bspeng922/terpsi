/**
 * FileSkill — Sandboxed workspace file skill with two-phase prepare/confirm,
 * root boundary enforcement, symlink rejection, copy byte caps, and TOCTOU checks.
 *
 * CALLING SPEC:
 *   FILE_TOOLS: tool definitions exposed to AI
 *   safeMoveFile(source: string, destination: string) -> Promise<void>
 *   createFileSkill({ saved, persist, trash, move?, protectedPaths?, now? }) -> FileSkill
 *   Side effects: Filesystem inspection and approved mutations inside the authorized workspace only.
 */
import { randomUUID } from 'node:crypto';
import { constants, lstatSync, mkdirSync, opendirSync, realpathSync } from 'node:fs';
import { copyFile, rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const MAX_COPY_BYTES = 512 * 1024 * 1024; // 512 MiB cap to prevent disk exhaustion DoS

const labels = {
  file_list: '列出目录', file_find: '查找文件', file_info: '查看文件信息', file_mkdir: '创建文件夹',
  file_copy: '复制', file_move: '移动', file_rename: '重命名', file_trash: '移到废纸篓',
};
const writes = new Set(['file_mkdir', 'file_copy', 'file_move', 'file_rename', 'file_trash']);
const pairs = new Set(['file_copy', 'file_move', 'file_rename']);
const pathProperty = { type: 'string', maxLength: 500 };
export const FILE_TOOLS = Object.entries(labels).map(([name, label]) => {
  const properties = name === 'file_find' ? { path: pathProperty, query: { type: 'string', maxLength: 120 } }
    : pairs.has(name) ? { path: pathProperty, destination: pathProperty } : { path: pathProperty };
  return {
    name, description: `${label}。路径填写已经授权的工作目录内的相对路径，工作目录本身使用 "."。`,
    parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
  };
});

function statOrMissing(file) {
  try { return lstatSync(file, { bigint: true }); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

const identity = (stat) => `${stat.dev}:${stat.ino}`;
const stamp = (stat) => `${identity(stat)}:${stat.mode}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
const display = (value) => value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,
  (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);

function assertInside(root, target) {
  const relative = path.relative(root, target);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('请选择已授权工作目录内的路径。');
  }
  return relative;
}

function normalizeForCompare(file) {
  const resolved = path.resolve(file);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSameOrInside(parent, candidate) {
  const rel = path.relative(normalizeForCompare(parent), normalizeForCompare(candidate));
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
}

function assertSafeGrantRoot(canonical, protectedPaths = []) {
  const parsed = path.parse(canonical);
  if (normalizeForCompare(canonical) === normalizeForCompare(parsed.root)) {
    throw new Error('不能直接授权磁盘根目录，请选择具体的工作文件夹。');
  }
  const home = os.homedir();
  const forbiddenExact = [home];
  const forbiddenInside = [
    ...protectedPaths,
    path.join(home, '.ssh'),
    path.join(home, '.gnupg'),
    path.join(home, '.aws'),
    ...(process.platform === 'win32'
      ? [process.env.SystemRoot || 'C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)']
      : ['/etc', '/usr', '/bin', '/sbin', '/System', '/Library', '/private/etc']),
  ].filter(Boolean);

  for (const exact of forbiddenExact) {
    if (normalizeForCompare(canonical) === normalizeForCompare(exact)) {
      throw new Error('不能直接授权整个用户主目录，请选择具体的子文件夹。');
    }
  }
  for (const restricted of forbiddenInside) {
    let target = restricted;
    try { target = realpathSync.native(restricted); } catch { /* path may not exist */ }
    if (isSameOrInside(target, canonical) || isSameOrInside(canonical, target)) {
      throw new Error('所选目录包含系统敏感路径或应用数据目录，无法授权。');
    }
  }
}

export async function safeMoveFile(source, destination) {
  if (statOrMissing(destination)) {
    throw new Error('目标路径已存在，已中止移动。');
  }
  await rename(source, destination);
}

function verifyEntry(file, stat) {
  if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) throw new Error('请使用普通文件或文件夹。');
  const real = realpathSync.native(file);
  if (normalizeForCompare(file) !== normalizeForCompare(real)) {
    throw new Error('路径指向了链接或重定向位置。');
  }
}

function describe(root, file, stat) {
  return {
    path: display(path.relative(root, file)) || '.', type: stat.isDirectory() ? '目录' : '文件',
    size: stat.isFile() ? Number(stat.size) : undefined,
    modifiedAt: new Date(Number(stat.mtimeMs)).toISOString(),
  };
}

function inspect(root, raw, { missing = false, allowRoot = false } = {}) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 500 || /[\u0000-\u001f]/u.test(raw)) {
    throw new Error('路径格式无效。');
  }
  const value = raw;
  if (/^[\\/]|^[a-z]:/iu.test(value)) throw new Error('请填写工作目录内的相对路径。');
  const parts = value.split(/[\\/]/u);
  if (parts.some((part) => part === '..'
    || (process.platform === 'win32' && (
      /[:<>|?*"]|\s$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part)
      || (part !== '.' && part.endsWith('.'))
    )))) {
    throw new Error('路径包含上级目录或系统保留名称。');
  }
  const file = path.resolve(root, ...parts);
  const relative = assertInside(root, file);
  if (!relative && !allowRoot) throw new Error('此操作需要选中工作目录内的文件或子目录。');
  let cursor = root;
  const chain = [];
  const segments = relative ? relative.split(path.sep) : [];
  for (const [index, segment] of segments.entries()) {
    cursor = path.join(cursor, segment);
    const stat = statOrMissing(cursor);
    const last = index === segments.length - 1;
    if (!stat) {
      if (last && missing) return { file, stat: null, chain };
      throw new Error(`找不到路径 ${display(path.relative(root, cursor))}`);
    }
    verifyEntry(cursor, stat);
    if (last) {
      if (missing) throw new Error(`目标已存在 ${display(path.relative(root, file))}`);
      return { file, stat, chain };
    }
    if (!stat.isDirectory()) throw new Error(`上级路径不是目录 ${display(path.relative(root, cursor))}`);
    chain.push(identity(stat));
  }
  return { file, stat: lstatSync(root, { bigint: true }), chain };
}

function scan(root, start, query = '') {
  const matches = [];
  let examined = 0;
  const needle = query.toLocaleLowerCase();
  const folders = [start];
  while (folders.length && examined < 4000 && matches.length < 40) {
    const folder = folders.pop();
    const folderStat = statOrMissing(folder);
    if (!folderStat?.isDirectory()) continue;
    verifyEntry(folder, folderStat);
    const dir = opendirSync(folder);
    try {
      while (examined < 4000 && matches.length < 40) {
        const entry = dir.readSync();
        if (!entry) break;
        examined++;
        const file = path.join(folder, entry.name);
        const stat = statOrMissing(file);
        if (!stat || stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) continue;
        try { verifyEntry(file, stat); } catch { continue; }
        if (entry.name.toLocaleLowerCase().includes(needle)) matches.push(describe(root, file, stat));
        if (needle && stat.isDirectory()) folders.push(file);
      }
    } finally {
      dir.closeSync();
    }
  }
  return { items: matches, limited: examined >= 4000 || matches.length === 40 };
}

function tree(file, limit = 10000, maxBytes = MAX_COPY_BYTES) {
  const items = [];
  const next = [file];
  let totalBytes = 0n;
  const maxBigBytes = BigInt(maxBytes);
  while (next.length) {
    const current = next.pop();
    const stat = lstatSync(current, { bigint: true });
    verifyEntry(current, stat);
    if (items.length >= limit) throw new Error('目录项过多，请分批处理。');
    if (stat.isFile()) {
      totalBytes += stat.size;
      if (totalBytes > maxBigBytes) throw new Error('待处理文件总大小超过安全上限（512 MiB），请分批操作。');
    }
    items.push({ relative: path.relative(file, current), stat });
    if (!stat.isDirectory()) continue;
    const dir = opendirSync(current);
    try {
      for (let item; (item = dir.readSync());) {
        if (next.length + items.length >= limit) throw new Error('目录项过多，请分批处理。');
        next.push(path.join(current, item.name));
      }
    } finally {
      dir.closeSync();
    }
  }
  return items.sort((a, b) => a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0);
}

export function createFileSkill({ saved, persist, trash, move = safeMoveFile, protectedPaths = [], now = Date.now }) {
  let grant = typeof saved?.path === 'string' && typeof saved.identity === 'string' ? saved : null;
  let revision = randomUUID();
  const pending = new Map();
  let running = false;
  const status = () => ({ root: grant?.path ?? null, revision });

  function authorizedRoot() {
    if (!grant) throw new Error('请先在「能力天赋」中选择文件工作目录。');
    const stat = statOrMissing(grant.path);
    if (!stat?.isDirectory() || identity(stat) !== grant.identity) throw new Error('工作目录已变更，请重新授权。');
    verifyEntry(grant.path, stat);
    return grant.path;
  }

  function plan(name, args) {
    const root = authorizedRoot();
    const source = inspect(root, args?.path, { missing: name === 'file_mkdir', allowRoot: !writes.has(name) });
    const target = pairs.has(name) ? inspect(root, args?.destination, { missing: true }) : null;
    if (target && !path.relative(source.file, target.file).startsWith(`..${path.sep}`)
      && !path.isAbsolute(path.relative(source.file, target.file)) && path.relative(source.file, target.file) !== '..') {
      throw new Error('目标不能位于源目录内部。');
    }
    if (name === 'file_rename' && path.relative(path.dirname(source.file), path.dirname(target.file)) !== '') {
      throw new Error('重命名需要在同一文件夹内。');
    }
    const manifest = source.stat && writes.has(name) ? tree(source.file) : [];
    const signature = JSON.stringify([source.chain, target?.chain, manifest.map((item) => [item.relative, stamp(item.stat)])]);
    return { root, source, target, manifest, signature };
  }

  return {
    status,
    grant(folder) {
      const canonical = realpathSync.native(folder);
      const stat = lstatSync(canonical, { bigint: true });
      if (!stat.isDirectory()) throw new Error('请选择文件夹。');
      assertSafeGrantRoot(canonical, protectedPaths);
      const next = { path: canonical, identity: identity(stat) };
      persist(next);
      grant = next;
      revision = randomUUID();
      pending.clear();
      return status();
    },
    revoke() {
      persist(null);
      grant = null;
      revision = randomUUID();
      pending.clear();
      return status();
    },
    prepare(name, args, context) {
      if (!Object.hasOwn(labels, name)) throw new Error('文件操作无效。');
      const action = plan(name, args);
      const { root, source, target } = action;
      if (name === 'file_info') {
        const item = describe(root, source.file, source.stat);
        return { result: [item.path, item.type, item.size === undefined ? '' : `${item.size} 字节`,
          `修改于 ${new Date(item.modifiedAt).toLocaleString('zh-CN')}`].filter(Boolean).join(' · ') };
      }
      if (name === 'file_list' || name === 'file_find') {
        if (!source.stat.isDirectory()) throw new Error('请选择要查看的目录。');
        const query = typeof args.query === 'string' ? args.query.trim() : '';
        if (name === 'file_find' && (!query || query.length > 120)) throw new Error('请输入要查找的文件名。');
        const { items, limited } = scan(root, source.file, query);
        const lines = items.map((item) => `${item.type === '目录' ? '📁' : '📄'} ${item.path}`);
        if (limited) lines.push('已达到本次查找上限。');
        return { result: lines.join('\n') || '没有找到匹配的文件或目录。' };
      }
      const token = randomUUID();
      const summary = `${labels[name]}\n${display(source.file)}${target ? `\n→ ${display(target.file)}` : ''}`;
      for (const [id, item] of pending) if (item.expires < now()) pending.delete(id);
      if (pending.size >= 24) throw new Error('请先完成已经在等待确认的文件操作。');
      pending.set(token, { name, args: { ...args }, root, signature: action.signature, context, revision, expires: now() + 120000 });
      return { token, summary };
    },
    discard(token) {
      if (token === undefined) pending.clear();
      else pending.delete(token);
    },
    async confirm(token, valid) {
      const prepared = typeof token === 'string' && pending.get(token);
      if (!prepared) throw new Error('文件操作确认已失效。');
      const { name, args, root, signature, context, expires } = prepared;
      pending.delete(token);
      if (running) throw new Error('上一项文件操作正在执行，请稍后重新发起。');
      if (now() > expires || prepared.revision !== revision || !valid(context)) throw new Error('文件操作已过期，请重新发起。');
      const current = plan(name, args);
      if (root !== current.root || signature !== current.signature) throw new Error('文件或目录在确认前发生变化，请重新检查。');
      const { source, target, manifest } = current;
      running = true;
      try {
        if (name === 'file_trash') {
          try { await trash(source.file); }
          catch { throw new Error(statOrMissing(source.file) ? `回收失败，原文件仍位于 ${source.file}` : '系统回收结果无法确认，请在文件管理器查看。'); }
        } else if (name === 'file_mkdir') {
          mkdirSync(source.file);
        } else if (name === 'file_copy') {
          const created = new Map();
          for (const item of manifest) {
            const from = path.join(source.file, item.relative);
            const to = path.join(target.file, item.relative);
            try {
              if (revision !== prepared.revision || !valid(context) || authorizedRoot() !== root) throw new Error('目录授权已变更。');
              const parent = path.dirname(to);
              const destinationParent = lstatSync(parent, { bigint: true });
              verifyEntry(parent, destinationParent);
              const expectedParent = created.get(parent) ?? target.chain.at(-1) ?? grant.identity;
              if (!destinationParent.isDirectory() || identity(destinationParent) !== expectedParent) throw new Error('目标目录已变更。');
              const stat = lstatSync(from, { bigint: true });
              verifyEntry(from, stat);
              if (stamp(stat) !== stamp(item.stat)) throw new Error('源文件已变更。');
              if (stat.isDirectory()) {
                mkdirSync(to);
                created.set(to, identity(lstatSync(to, { bigint: true })));
              } else await copyFile(from, to, constants.COPYFILE_EXCL);
            } catch (error) {
              throw new Error(`复制停止在 ${to}。已复制的项目可在目标目录查看。`, { cause: error });
            }
          }
        } else {
          await move(source.file, target.file);
        }
        return `已完成${labels[name]} ${display(target?.file ?? source.file)}`;
      } finally {
        running = false;
      }
    },
  };
}
