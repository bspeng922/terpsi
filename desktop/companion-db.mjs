/**
 * CompanionDb — SQLite connection factory (WAL mode), nested SAVEPOINT transaction
 * helper, and CJK-aware search tokenization for Terpsi's local companion store.
 *
 * CALLING SPEC:
 *   openCompanionDatabase(file: string) -> DatabaseSync
 *   transaction(database: DatabaseSync, operation: () => T) -> T
 *   boundedText(value: unknown, maxLength: number) -> string
 *   normalizeSearch(value: string) -> string
 *   searchTokens(value: string) -> string[]
 *   Side effects: Creates parent directory and opens/configures SQLite database.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const savepointDepth = new WeakMap();

export function openCompanionDatabase(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(file);
  database.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000; PRAGMA secure_delete = ON;');
  if (file !== ':memory:') {
    database.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  }
  return database;
}

export function transaction(database, operation) {
  const depth = savepointDepth.get(database) ?? 0;
  const sp = `sp_${depth}`;
  if (depth === 0) database.exec('BEGIN IMMEDIATE');
  else database.exec(`SAVEPOINT ${sp}`);
  savepointDepth.set(database, depth + 1);
  try {
    const result = operation();
    if (depth === 0) database.exec('COMMIT');
    else database.exec(`RELEASE SAVEPOINT ${sp}`);
    return result;
  } catch (error) {
    try {
      if (depth === 0) database.exec('ROLLBACK');
      else database.exec(`ROLLBACK TO SAVEPOINT ${sp}; RELEASE SAVEPOINT ${sp}`);
    } catch {
      // Ignore rollback error if SQLite already auto-rolled back so original error surfaces
    }
    throw error;
  } finally {
    if (depth === 0) savepointDepth.delete(database);
    else savepointDepth.set(database, depth);
  }
}

export function boundedText(value, maxLength) {
  return typeof value === 'string' ? value.replaceAll('\0', '').trim().slice(0, maxLength) : '';
}

export function normalizeSearch(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function searchTokens(value) {
  const longTokens = new Set();
  const shortTokens = new Set();
  for (const word of normalizeSearch(value).match(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu) ?? []) {
    const letters = Array.from(word);
    const han = /^\p{Script=Han}/u.test(word);
    if (han) {
      if (letters.length === 1) {
        shortTokens.add(word);
      } else if (letters.length === 2) {
        shortTokens.add(word);
      } else {
        for (let i = 0; i <= letters.length - 3; i++) {
          longTokens.add(letters.slice(i, i + 3).join(''));
        }
        // Also emit CJK bigrams so 2-char entities inside longer phrases are never lost
        for (let i = 0; i <= letters.length - 2; i++) {
          shortTokens.add(letters.slice(i, i + 2).join(''));
        }
      }
    } else if (letters.length >= 2 && letters.length <= 40) {
      if (letters.length >= 3) longTokens.add(word);
      else shortTokens.add(word);
    }
  }
  return [...longTokens, ...shortTokens].slice(0, 64);
}
