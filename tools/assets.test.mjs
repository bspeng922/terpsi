import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = path.join(root, 'assets');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngSize(buffer) {
  assert.ok(buffer.subarray(0, 8).equals(PNG_SIGNATURE), 'missing PNG signature');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

test('window and tray icons exist at the expected sizes', () => {
  assert.deepEqual(pngSize(readFileSync(path.join(assets, 'icon.png'))), { width: 512, height: 512 });
  assert.deepEqual(pngSize(readFileSync(path.join(assets, 'tray.png'))), { width: 32, height: 32 });
  assert.deepEqual(pngSize(readFileSync(path.join(assets, 'tray-16.png'))), { width: 16, height: 16 });
  assert.ok(existsSync(path.join(assets, 'icon.svg')));
  assert.ok(existsSync(path.join(assets, 'tray.svg')));
});

test('installer ICO packs PNG entries for every Windows scale', () => {
  const ico = readFileSync(path.join(assets, 'icon.ico'));
  assert.equal(ico.readUInt16LE(0), 0, 'reserved field');
  assert.equal(ico.readUInt16LE(2), 1, 'icon type');
  const count = ico.readUInt16LE(4);
  assert.equal(count, 6);

  const sizes = [];
  for (let index = 0; index < count; index++) {
    const entry = 6 + index * 16;
    const width = ico[entry] === 0 ? 256 : ico[entry];
    const height = ico[entry + 1] === 0 ? 256 : ico[entry + 1];
    assert.equal(width, height);
    const offset = ico.readUInt32LE(entry + 12);
    const length = ico.readUInt32LE(entry + 8);
    const image = ico.subarray(offset, offset + length);
    assert.ok(image.subarray(0, 8).equals(PNG_SIGNATURE), `entry ${width} is not a PNG`);
    sizes.push(width);
  }

  assert.deepEqual(sizes, [256, 128, 64, 48, 32, 16]);
});
