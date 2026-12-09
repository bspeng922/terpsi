/**
 * CustomAvatarStore — Persistent disk storage for user-imported 3D avatar models (.vrm/.glb/.gltf).
 *
 * CALLING SPEC:
 *   const store = createCustomAvatarStore(userDir);
 *   store.list() -> CustomAvatarEntry[]
 *   store.save({ fileName, bytes }) -> { entry: CustomAvatarEntry, items: CustomAvatarEntry[] }
 *   store.read(id) -> { entry: CustomAvatarEntry, bytes: Uint8Array }
 *   store.remove(id) -> CustomAvatarEntry[]
 *   store.setQuarterTurns(id, quarterTurns) -> CustomAvatarEntry[]
 *   Side effects: Reads and writes custom-avatars.json and binary files inside userDir/custom-avatars.
 */
import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { AVATAR_FILE_BYTES, AVATAR_FILE_MIB } from './motion-format.mjs';

const ALLOWED_FORMATS = new Set(['vrm', 'glb', 'gltf']);
const MAX_FILE_BYTES = AVATAR_FILE_BYTES;
const MAX_AVATARS = 32;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

function clean(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function toBuffer(rawBytes) {
  if (Buffer.isBuffer(rawBytes)) return rawBytes;
  if (rawBytes instanceof Uint8Array) return Buffer.from(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
  if (rawBytes instanceof ArrayBuffer) return Buffer.from(rawBytes);
  if (ArrayBuffer.isView(rawBytes)) return Buffer.from(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
  return null;
}

function atomicWriteJson(file, data) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  renameSync(temp, file);
}

function sanitizeEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = clean(entry.id, 64);
  const format = clean(entry.format, 8).toLowerCase();
  if (!SAFE_ID_RE.test(id) || !ALLOWED_FORMATS.has(format)) return null;
  const fileName = path.win32.basename(clean(entry.fileName, 160) || `${id}.${format}`);
  const name = clean(entry.name, 80) || path.basename(fileName, path.extname(fileName)) || '自定义模型';
  const sizeBytes = Number.isFinite(entry.sizeBytes) && entry.sizeBytes > 0 ? Math.round(entry.sizeBytes) : 0;
  const addedAt = Number.isFinite(entry.addedAt) && entry.addedAt > 0 ? Math.round(entry.addedAt) : Date.now();
  const quarterTurns = validQuarterTurns(entry.quarterTurns) ? entry.quarterTurns : 0;
  return { id, name, fileName, format, sizeBytes, addedAt, quarterTurns };
}

function validQuarterTurns(value) {
  return Number.isInteger(value) && value >= 0 && value < 4;
}

export function createCustomAvatarStore(userDir) {
  const indexFile = path.join(userDir, 'custom-avatars.json');
  const modelsDir = path.join(userDir, 'custom-avatars');

  function modelPath(entry) {
    return path.join(modelsDir, `${entry.id}.${entry.format}`);
  }

  function loadIndex() {
    try {
      const parsed = JSON.parse(readFileSync(indexFile, 'utf8'));
      if (!Array.isArray(parsed)) return [];
      const seen = new Set();
      return parsed.flatMap((item) => {
        const cleanEntry = sanitizeEntry(item);
        if (!cleanEntry || seen.has(cleanEntry.id) || !existsSync(modelPath(cleanEntry))) return [];
        seen.add(cleanEntry.id);
        return [cleanEntry];
      }).sort((a, b) => b.addedAt - a.addedAt);
    } catch {
      return [];
    }
  }

  function saveIndex(items) {
    atomicWriteJson(indexFile, items);
  }

  return {
    list() {
      return loadIndex();
    },

    save(input) {
      const rawName = clean(input?.fileName, 200);
      if (!rawName) throw new Error('缺少模型文件名');
      const baseFileName = path.win32.basename(rawName);
      const ext = path.extname(baseFileName).replace(/^\./, '').toLowerCase();
      if (!ALLOWED_FORMATS.has(ext)) {
        throw new Error('仅支持导入 .vrm、.glb 或自包含的 .gltf 文件');
      }

      const buffer = toBuffer(input?.bytes);
      if (!buffer || buffer.byteLength === 0) throw new Error('模型文件内容为空');
      if (buffer.byteLength > MAX_FILE_BYTES) {
        throw new Error(`单个模型文件不能超过 ${AVATAR_FILE_MIB} MB`);
      }

      const current = loadIndex();
      if (current.length >= MAX_AVATARS) {
        throw new Error(`最多保存 ${MAX_AVATARS} 个已导入模型，请先删除不需要的模型`);
      }

      const id = `custom-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
      const entry = {
        id,
        name: clean(path.basename(baseFileName, path.extname(baseFileName)), 80) || '自定义模型',
        fileName: baseFileName,
        format: ext,
        sizeBytes: buffer.byteLength,
        addedAt: Date.now(),
        quarterTurns: 0,
      };

      mkdirSync(modelsDir, { recursive: true });
      const target = modelPath(entry);
      const tempModel = `${target}.${crypto.randomUUID().slice(0, 8)}.tmp`;
      const next = [entry, ...current];
      let installed = false;
      try {
        writeFileSync(tempModel, buffer, { mode: 0o600 });
        renameSync(tempModel, target);
        installed = true;
        saveIndex(next);
      } catch (error) {
        try {
          rmSync(installed ? target : tempModel, { force: true });
        } catch (cleanupError) {
          console.error('无法清理未完成导入的模型', cleanupError.message);
        }
        throw error;
      }
      return { entry, items: next };
    },

    read(id) {
      const targetId = clean(id, 64);
      if (!SAFE_ID_RE.test(targetId)) throw new Error('无效的模型标识');
      const items = loadIndex();
      const entry = items.find((item) => item.id === targetId);
      if (!entry) throw new Error('找不到该已导入的 3D 模型，可能已被删除');
      const fileBytes = readFileSync(modelPath(entry));
      return {
        entry,
        bytes: new Uint8Array(fileBytes.buffer, fileBytes.byteOffset, fileBytes.byteLength),
      };
    },

    setQuarterTurns(id, quarterTurns) {
      const targetId = clean(id, 64);
      if (!SAFE_ID_RE.test(targetId) || !validQuarterTurns(quarterTurns)) throw new Error('无效的模型朝向');
      const items = loadIndex();
      const entry = items.find((item) => item.id === targetId);
      if (!entry) throw new Error('找不到该已导入的 3D 模型');
      entry.quarterTurns = quarterTurns;
      saveIndex(items);
      return items;
    },

    remove(id) {
      const targetId = clean(id, 64);
      if (!SAFE_ID_RE.test(targetId)) throw new Error('无效的模型标识');
      const items = loadIndex();
      const target = items.find((item) => item.id === targetId);
      if (target) {
        const next = items.filter((item) => item.id !== targetId);
        saveIndex(next);
        try {
          rmSync(modelPath(target), { force: true });
        } catch (error) {
          console.error('无法清理已删除模型的文件', error.message);
        }
        return next;
      }
      return items;
    },
  };
}
