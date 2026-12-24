import { createHash, verify } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';

const keyFile = new URL('./update-public.pem', import.meta.url);
export const updatePublicKey = existsSync(keyFile) ? readFileSync(keyFile, 'utf8') : null;

function invalid() {
  throw Object.assign(new Error('Invalid Terpsi update package'), { code: 'ERR_INVALID_UPDATE' });
}

export function signingPayload({ version, name, size, sha512 }) {
  return Buffer.from(JSON.stringify(['com.terpsi.desktop', version, name, size, sha512]));
}

// The release job and desktop client enforce the same filename and platform rules.
export function updatePackage(info, platform, publicKey = updatePublicKey) {
  const { version, tag, files } = info;
  if (!semver.valid(version) || semver.valid(version) !== version || semver.prerelease(version)
    || tag !== `v${version}` || info.packages || !Array.isArray(files)) invalid();
  const mac = platform === 'darwin';
  const name = mac ? `Terpsi-${version}-mac-arm64.zip` : `Terpsi-Setup-${version}-x64.exe`;
  const allowed = new Set([name]);
  if (mac) allowed.add(`Terpsi-${version}-mac-arm64.dmg`);
  for (const file of files) {
    if (!allowed.delete(file?.url) || !Number.isSafeInteger(file.size) || file.size <= 0
      || typeof file.sha512 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512)) invalid();
  }
  const file = files.find(item => item.url === name);
  if (!file) invalid();
  const target = { version, name, size: file.size, sha512: file.sha512 };
  if (publicKey && (typeof info.terpsiSignature !== 'string'
    || !verify(null, signingPayload(target), publicKey, Buffer.from(info.terpsiSignature, 'base64')))) invalid();
  return target;
}

export async function verifyPackage(file, target) {
  const stat = await lstat(file);
  if (!stat.isFile() || path.basename(file) !== target.name || stat.size !== target.size) invalid();
  const hash = createHash('sha512');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  if (hash.digest('base64') !== target.sha512) invalid();
}
