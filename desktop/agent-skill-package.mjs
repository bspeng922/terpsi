import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import yaml from 'js-yaml';
import yauzl from 'yauzl';
import { boundedText } from './companion-db.mjs';

const MAX_ARCHIVE_BYTES = 32 * 1024 * 1024;
const MAX_PACKAGE_TEXT_BYTES = 512 * 1024;
const MAX_PATHS = 512;
const MAX_SKILL_BYTES = 64 * 1024;
const MAX_REFERENCE_BYTES = 40 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });
const textExtensions = new Set(['.md', '.txt', '.json', '.yaml', '.yml', '.csv', '.tsv', '.toml']);

function isManifest(file) {
  return path.posix.basename(file).toUpperCase() === 'SKILL.MD';
}

function textLimit(file) {
  if (isManifest(file)) return MAX_SKILL_BYTES;
  return /(?:^|\/)references\//i.test(file) && textExtensions.has(path.posix.extname(file).toLowerCase())
    ? MAX_REFERENCE_BYTES : 0;
}

function excluded(file) {
  return /(?:^|\/)(?:__MACOSX|\.git|\.DS_Store|node_modules)(?:\/|$)/.test(file);
}

async function readText(stream, limit) {
  let total = 0;
  const chunks = [];
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > limit) throw new Error('技能说明或引用文件超过大小上限。');
    chunks.push(chunk);
  }
  return decoder.decode(Buffer.concat(chunks)).replace(/\r\n?/g, '\n');
}

function createPackageFiles() {
  const files = new Map();
  const names = new Set();
  let total = 0;
  return {
    files,
    note(file) {
      const key = file.toLowerCase();
      if (names.size >= MAX_PATHS) throw new Error('技能包内的文件与目录数量超过上限。');
      if (names.has(key)) throw new Error('技能包内存在重名文件或目录。');
      names.add(key);
    },
    add(file, value) {
      total += Buffer.byteLength(value);
      if (total > MAX_PACKAGE_TEXT_BYTES) throw new Error('技能包内的文本文件总大小超过上限。');
      files.set(file, value);
    },
  };
}

async function readFolder(root, selectedManifest) {
  const collection = createPackageFiles();
  async function visit(folder, relative = '') {
    const entries = await readdir(folder, { withFileTypes: true });
    for (const entry of entries) {
      const file = `${relative}${entry.name}`;
      if (excluded(file)) continue;
      if (selectedManifest && !relative && ![selectedManifest, 'references', 'scripts', 'assets'].includes(entry.name)) continue;
      collection.note(file);
      const absolute = path.join(folder, entry.name);
      if (entry.isSymbolicLink()) throw new Error('技能包不能包含符号链接。');
      if (entry.isDirectory()) {
        await visit(absolute, `${file}/`);
      } else if (entry.isFile()) {
        const limit = textLimit(file);
        const contents = limit ? await readText(createReadStream(absolute), limit) : null;
        collection.add(file, contents ?? '');
      }
    }
  }
  await visit(root);
  return collection.files;
}

async function readArchive(file) {
  const zip = await yauzl.openPromise(file, { lazyEntries: true, autoClose: false, strictFileNames: true });
  try {
    if (zip.entryCount > MAX_PATHS) throw new Error('技能包内的文件与目录数量超过上限。');
    const collection = createPackageFiles();
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName.replace(/\/$/, '');
      if (excluded(name)) continue;
      if (name.split('/').some((part) => !part || part === '.' || part === '..' || /[\0:\\]/.test(part))) {
        throw new Error('技能包包含无效的相对路径。');
      }
      collection.note(name);
      const unixMode = entry.externalFileAttributes >>> 16;
      if ((unixMode & 0o170000) === 0o120000) throw new Error('技能包不能包含符号链接。');
      if (entry.fileName.endsWith('/')) continue;
      const limit = textLimit(name);
      if (limit && entry.uncompressedSize > limit) throw new Error('技能说明或引用文件超过大小上限。');
      collection.add(name, limit ? await readText(await zip.openReadStreamPromise(entry), limit) : '');
    }
    return collection.files;
  } finally {
    zip.close();
  }
}

export function makeSkillVersion(manifest, content, source, version) {
  const { id, description, compatibility, allowedTools, hasScripts } = manifest;
  const properties = { id, description, compatibility, allowedTools, hasScripts };
  const hash = createHash('sha256').update(JSON.stringify({ ...properties, content, version: version || undefined })).digest('hex');
  return {
    manifest: { ...properties, hash, source, version: version || hash.slice(0, 10), referenceCount: content.references.length },
    content,
  };
}

function parsePackage(files, source, selectedManifest) {
  const manifests = [...files.keys()].filter(isManifest);
  const entry = selectedManifest ?? (manifests.length === 1 ? manifests[0] : manifests.find((file) => !file.includes('/')));
  if (!entry || !files.has(entry)) {
    throw new Error(manifests.length ? '技能包包含多个 SKILL.md，请选择其中一个技能目录。' : '技能包中找不到 SKILL.md。');
  }
  const prefix = entry.slice(0, entry.lastIndexOf('/') + 1);
  const parts = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/.exec(files.get(entry));
  if (!parts) throw new Error('SKILL.md 开头需要包含 YAML 的 name 和 description。');
  const metadata = yaml.load(parts[1], { schema: yaml.JSON_SCHEMA });
  const id = typeof metadata?.name === 'string' ? metadata.name.trim() : '';
  const description = typeof metadata?.description === 'string' ? metadata.description.trim() : '';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 64) throw new Error('技能 name 需要使用不超过 64 个字符的小写字母、数字和连字符。');
  if (!description || description.length > 1024) throw new Error('技能 description 必须包含 1 至 1024 个字符。');
  const instructions = parts[2].trim();
  if (!instructions) throw new Error('SKILL.md 中缺少工作步骤。');
  const references = [...files.keys()].sort().flatMap((file) => {
    const relative = file.startsWith(prefix) ? file.slice(prefix.length) : '';
    if (!relative.toLowerCase().startsWith('references/') || !files.get(file) || isManifest(file)) return [];
    return [{ path: relative, text: files.get(file) }];
  });
  return makeSkillVersion({
    id, description,
    compatibility: boundedText(metadata?.compatibility, 500),
    allowedTools: boundedText(metadata?.['allowed-tools'], 1000),
    hasScripts: [...files.keys()].some((file) => file.startsWith(`${prefix}scripts/`)),
  }, { instructions, references }, source, boundedText(metadata?.metadata?.version, 48));
}

export async function readAgentSkillPackage(file) {
  const stat = await lstat(file);
  const source = path.basename(file);
  if (stat.isDirectory()) return parsePackage(await readFolder(file), source);
  if (!stat.isFile()) throw new Error('请选择技能文件夹、SKILL.md 或 ZIP。');
  if (isManifest(source)) return parsePackage(await readFolder(path.dirname(file), source), source, source);
  if (path.extname(source).toLowerCase() !== '.zip') throw new Error('请选择技能文件夹、SKILL.md 或 ZIP。');
  if (stat.size > MAX_ARCHIVE_BYTES) throw new Error('技能压缩包不能超过 32 MB。');
  return parsePackage(await readArchive(file), source);
}
