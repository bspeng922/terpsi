/**
 * StorageIo — Atomic JSON file persistence (with unique temp filenames to prevent race clobbers)
 * and OS-backed safeStorage encryption/decryption wrappers.
 *
 * CALLING SPEC:
 *   readJson(file: string, fallback: T) -> T
 *   saveJson(file: string, data: unknown) -> void
 *   protectKey(safeStorage, key: string) -> string
 *   unprotectKey(safeStorage, encoded: string) -> string
 *   Side effects: Synchronous atomic file writes with 0o600 permissions.
 */
import crypto from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) ?? fallback;
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(`无法读取 ${path.basename(file)}：${error.message}`);
    return fallback;
  }
}

export function saveJson(file, data) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, file);
}

export function protectKey(safeStorage, key) {
  if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
    throw new Error('操作系统密钥存储不可用。无密钥的本地供应商仍可配置。');
  }
  return safeStorage.encryptString(key).toString('base64');
}

export function unprotectKey(safeStorage, value) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('操作系统密钥存储当前不可用。');
  }
  return safeStorage.decryptString(Buffer.from(value, 'base64'));
}
