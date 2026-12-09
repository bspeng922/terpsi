import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCustomAvatarStore } from './custom-avatars.mjs';
import { AVATAR_FILE_BYTES, AVATAR_FILE_MIB } from './motion-format.mjs';

test('custom avatar store lists, saves, reads, and removes models cleanly', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'terpsi-avatars-'));
  try {
    const store = createCustomAvatarStore(dir);
    assert.deepEqual(store.list(), []);

    const bytesA = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 1, 2, 3, 4]);
    const savedA = store.save({ fileName: 'C:\\models\\Anna.vrm', bytes: bytesA });
    assert.equal(savedA.entry.name, 'Anna');
    assert.equal(savedA.entry.fileName, 'Anna.vrm');
    assert.equal(savedA.entry.format, 'vrm');
    assert.equal(savedA.entry.sizeBytes, 8);
    assert.equal(savedA.items.length, 1);

    const bytesB = new Uint8Array([9, 8, 7, 6]);
    const savedB = store.save({ fileName: 'robot.glb', bytes: bytesB });
    assert.equal(store.list().length, 2);

    const loadedA = store.read(savedA.entry.id);
    assert.equal(loadedA.entry.name, 'Anna');
    assert.deepEqual(Array.from(loadedA.bytes), Array.from(bytesA));
    assert.equal(loadedA.entry.quarterTurns, 0);
    store.setQuarterTurns(loadedA.entry.id, 3);
    const rotated = createCustomAvatarStore(dir).read(loadedA.entry.id);
    assert.equal(rotated.entry.quarterTurns, 3);
    assert.deepEqual(rotated.bytes, loadedA.bytes);
    assert.throws(() => store.setQuarterTurns(loadedA.entry.id, 4), /无效/);

    const remaining = store.remove(savedA.entry.id);
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, savedB.entry.id);
    assert.equal(existsSync(path.join(dir, 'custom-avatars', `${savedA.entry.id}.vrm`)), false);
    assert.throws(() => store.read(savedA.entry.id), /找不到/);

    assert.throws(() => store.save({ fileName: 'bad.obj', bytes: bytesA }), /仅支持导入/);
    assert.throws(() => store.read('../escape'), /无效/);
    assert.equal(AVATAR_FILE_MIB, 256);
    assert.equal(AVATAR_FILE_BYTES, 256 * 1024 * 1024);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
