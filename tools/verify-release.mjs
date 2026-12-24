import assert from 'node:assert/strict';
import { sign } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { dump, load } from 'js-yaml';
import { signingPayload, updatePackage, updatePublicKey, verifyPackage } from '../desktop/update-package.mjs';

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
const [platform, directory = 'release'] = process.argv.slice(2);
const tag = `v${version}`;
assert.ok(['darwin', 'win32'].includes(platform));
if (process.env.GITHUB_REF_TYPE === 'tag') assert.equal(process.env.GITHUB_REF_NAME, tag);
const manifest = path.join(directory, platform === 'darwin' ? 'latest-mac.yml' : 'latest.yml');
const info = load(await readFile(manifest, 'utf8'));
assert.equal(info.version, version);
assert.ok(!Object.hasOwn(info, 'tag'));
const target = updatePackage({ ...info, tag }, platform, null);
for (const file of info.files) await verifyPackage(path.join(directory, file.url), { ...file, name: file.url });
assert.ok((await stat(path.join(directory, `${target.name}.blockmap`))).size > 0);
if (platform === 'darwin') assert.ok((await stat(path.join(directory, `Terpsi-${version}-mac-arm64.dmg`))).size > 0);
const privateKey = process.env.TERPSI_UPDATE_PRIVATE_KEY;
if (privateKey) {
  assert.ok(updatePublicKey, 'Commit desktop/update-public.pem before signing releases');
  info.terpsiSignature = sign(null, signingPayload(target), privateKey).toString('base64');
  updatePackage({ ...info, tag }, platform);
  await writeFile(manifest, dump(info, { lineWidth: -1 }));
} else if (process.env.GITHUB_REF_TYPE === 'tag' || info.terpsiSignature) {
  updatePackage({ ...info, tag }, platform);
}
console.log(`Verified ${target.name} and ${path.basename(manifest)}`);
