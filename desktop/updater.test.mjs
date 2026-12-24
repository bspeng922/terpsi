import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { createUpdater } from './updater.mjs';
import { signingPayload, updatePackage, verifyPackage } from './update-package.mjs';
import { createUpdateClient, prepareMacUpdate } from './update-install.mjs';

const bytes = Buffer.from('Terpsi test package');
const sha512 = createHash('sha512').update(bytes).digest('base64');
function release(version = '1.0.1', mac = false) {
  const url = mac ? `Terpsi-${version}-mac-arm64.zip` : `Terpsi-Setup-${version}-x64.exe`;
  return { version, tag: `v${version}`, files: [{ url, size: bytes.length, sha512 }] };
}

function fixture(t, options = {}) {
  const userDir = mkdtempSync(path.join(tmpdir(), 'terpsi-updater-'));
  const info = release();
  const file = path.join(userDir, info.files[0].url);
  writeFileSync(file, bytes);
  const actions = [];
  const status = [];
  const client = Object.assign(new EventEmitter(), {
    async checkForUpdates() {
      actions.push('check');
      return { updateInfo: info, isUpdateAvailable: true, cancellationToken: { cancel: () => actions.push('cancel') } };
    },
    async downloadUpdate() {
      actions.push('download');
      this.emit('download-progress', { percent: 65.6 });
      return [file];
    },
  });
  const instances = [];
  function create(overrides = {}) {
    const updater = createUpdater({
      platform: 'win32', version: '1.0.0', userDir, publicKey: null, createClient: () => client,
      publish: value => status.push(value), canPrompt: () => true,
      prompt: async version => { actions.push(`prompt ${version}`); return false; },
      install: async target => { actions.push(`install ${target.version}`); },
      ...options, ...overrides,
    });
    instances.push(updater);
    return updater;
  }
  t.after(() => {
    for (const instance of instances) instance.dispose();
    rmSync(userDir, { recursive: true, force: true });
  });
  return { updater: create(), create, actions, status, client, info, file, userDir };
}

test('parallel checks download once, later survives relaunch, manual review requires consent', async t => {
  const { updater, create, actions, client, status } = fixture(t);
  await Promise.all([updater.check(), updater.check()]);
  assert.deepEqual(actions, ['check', 'download', 'prompt 1.0.1']);
  assert.deepEqual(status.map(s => s.phase), ['checking', 'downloading', 'downloading', 'verifying', 'ready']);
  assert.equal(status[2].percent, 65);
  assert.equal(client.autoDownload, false);
  assert.equal(client.autoInstallOnAppQuit, false);
  assert.equal(client.allowDowngrade, false);
  assert.equal(client.allowPrerelease, false);
  assert.equal(client.disableWebInstaller, true);
  assert.equal(client.listenerCount('download-progress'), 0);
  updater.dispose();
  const next = create({ prompt: async () => true });
  await next.check();
  assert.deepEqual(actions.slice(3), ['check', 'download']);
  await Promise.all([next.review(true), next.review(true), next.check()]);
  assert.deepEqual(actions.slice(5), ['install 1.0.1']);
  assert.equal(next.getStatus().phase, 'installing');
  const failed = create();
  assert.deepEqual(failed.getStatus(), { phase: 'error', reason: 'install' });
  failed.start();
  await failed.check();
  assert.equal(actions.filter(a => a.startsWith('install')).length, 1);
});

test('startup check, resume and snooze timers do not overlap', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  const { updater, actions } = fixture(t);
  updater.start();
  t.mock.timers.tick(29_999);
  updater.resume();
  assert.deepEqual(actions, []);
  t.mock.timers.tick(1);
  await t.waitFor(() => assert.equal(actions.length, 3));
  t.mock.timers.tick(6 * 3600_000 - 1);
  assert.equal(actions.length, 3);
  t.mock.timers.tick(1);
  await t.waitFor(() => assert.equal(updater.getStatus().phase, 'ready'));
  assert.equal(actions.length, 5);
  t.mock.timers.tick(18 * 3600_000);
  await t.waitFor(() => assert.equal(actions.length, 8));
  assert.equal(actions.at(-1), 'prompt 1.0.1');
});

test('busy users get a deferred prompt, ordinary exit cancels even a pending dialog', async t => {
  let busy = true;
  const answer = Promise.withResolvers();
  const { updater, actions } = fixture(t, { canPrompt: () => !busy, prompt: () => answer.promise });
  await updater.check();
  assert.equal(updater.getStatus().phase, 'ready');
  busy = false;
  const reviewing = updater.review();
  updater.dispose();
  answer.resolve(true);
  await reviewing;
  assert.deepEqual(actions, ['check', 'download']);
});

test('quit cancels active downloads and never emits a late prompt', async t => {
  const download = Promise.withResolvers();
  const { updater, client, actions, file } = fixture(t);
  client.downloadUpdate = () => download.promise;
  const pending = updater.check();
  await Promise.resolve();
  updater.dispose();
  download.resolve([file]);
  await pending;
  assert.deepEqual(actions, ['check', 'cancel']);
});

test('older, equal and prerelease versions are never downloaded', async t => {
  const { updater, info, actions } = fixture(t);
  for (const version of ['0.9.9', '1.0.0', '1.2.3-beta.1']) {
    Object.assign(info, release(version));
    await updater.check();
    assert.equal(updater.getStatus().phase, 'current');
  }
  assert.deepEqual(actions, ['check', 'check', 'check']);
});

test('rejects corrupt bytes both before prompting and after confirmation', async t => {
  const { updater, file, actions } = fixture(t, { prompt: async () => {
    writeFileSync(file, Buffer.alloc(bytes.length));
    return true;
  } });
  writeFileSync(file, 'incomplete');
  await updater.check();
  assert.deepEqual(updater.getStatus(), { phase: 'error', reason: 'invalid' });
  writeFileSync(file, bytes);
  await updater.check();
  assert.deepEqual(updater.getStatus(), { phase: 'error', reason: 'invalid' });
  assert.deepEqual(actions, ['check', 'download', 'check', 'download']);
});

test('rejects unexpected release tags, filenames, architectures, formats and package metadata', () => {
  for (const info of [
    { ...release(), tag: 'v1.0.2' }, release('1.0.0-beta.3'), release('1.0.1', true),
    { ...release(), packages: {} }, { ...release(), files: [] },
    ...['../x.exe', 'https://example.org/update.exe', 'Terpsi-Setup-1.0.1-arm64.exe'].map(url => ({
      ...release(), files: [{ ...release().files[0], url }],
    })),
  ]) assert.throws(() => updatePackage(info, 'win32', null), { code: 'ERR_INVALID_UPDATE' });
  const mac = release('1.0.1', true);
  mac.files.unshift({ ...mac.files[0], url: 'Terpsi-1.0.1-mac-arm64.dmg' });
  assert.equal(updatePackage(mac, 'darwin', null).name, 'Terpsi-1.0.1-mac-arm64.zip');
});

test('pinned release keys reject missing signatures and changed metadata', async t => {
  const { info, file } = fixture(t);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  assert.throws(() => updatePackage(info, 'win32', publicKey));
  const target = updatePackage(info, 'win32', null);
  info.terpsiSignature = sign(null, signingPayload(target), privateKey).toString('base64');
  await verifyPackage(file, updatePackage(info, 'win32', publicKey));
  info.files[0].size += 1;
  assert.throws(() => updatePackage(info, 'win32', publicKey));
});

test('network failures are retryable and a failed save never authorizes a later update', async t => {
  const { updater, client, actions, userDir } = fixture(t, { prompt: async () => true, install: async () => {
    throw Object.assign(new Error('preferences unavailable'), { code: 'ERR_UPDATE_SAVE' });
  } });
  const check = client.checkForUpdates;
  client.checkForUpdates = async () => { throw new Error('offline'); };
  await updater.check();
  assert.deepEqual(updater.getStatus(), { phase: 'error', reason: 'check' });
  client.checkForUpdates = check;
  await updater.check();
  assert.deepEqual(updater.getStatus(), { phase: 'error', reason: 'save' });
  assert.deepEqual(actions, ['check', 'download']);
  const saved = JSON.parse(readFileSync(path.join(userDir, 'updates.json')));
  assert.equal(saved.attempt, undefined);
  assert.equal(saved.deferred, '1.0.1');
});

test('macOS helper receives an explicit commit only after the old app is ready', async t => {
  const resources = process.resourcesPath;
  process.resourcesPath = '/Applications/Terpsi.app/Contents/Resources';
  t.after(() => { if (resources) process.resourcesPath = resources; else delete process.resourcesPath; });
  for (const commit of [false, true]) {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), exitCode: null, unref() {} });
    const staging = prepareMacUpdate({ file: 'update.zip', version: '1.0.1' }, (_helper, args) => {
      assert.deepEqual(args, ['update.zip', '1.0.1']);
      return child;
    });
    child.stdout.write(Buffer.from([1]));
    const staged = await staging;
    assert.equal(child.stdin.readableLength, 0);
    if (commit) await staged.commit();
    else staged.cancel();
    assert.equal(child.stdin.read()?.toString() ?? '', commit ? 'install\n' : '');
  }
});

// Exercise the actual GitHub provider, cache and NSIS flags. Stub out network I/O
// and process creation, so this test cannot run an installer or exit Electron.
for (const platform of ['win32', 'darwin']) {
  test(`${platform} downloads the expected GitHub asset through electron-updater`, async t => {
    const mac = platform === 'darwin';
    const info = release('1.0.1', mac);
    const name = info.files[0].url;
    const { userDir, create } = fixture(t);
    const appUpdateConfigPath = path.join(userDir, 'app-update.yml');
    writeFileSync(appUpdateConfigPath, JSON.stringify({
      provider: 'github', owner: 'bspeng922', repo: 'terpsi', updaterCacheDirName: 'test-cache',
    }));
    const urls = [];
    const base = '/bspeng922/terpsi/releases';
    const client = createUpdateClient(platform, {
      version: '1.0.0', isPackaged: true, whenReady: async () => {},
      appUpdateConfigPath, userDataPath: userDir, baseCachePath: userDir,
      onQuit: () => assert.fail('must not register install-on-quit'),
    });
    client.logger = null;
    client.disableDifferentialDownload = true;
    client._testOnlyOptions = { platform };
    client.httpExecutor = {
      async request({ path: route }) {
        urls.push(route);
        if (route === `${base}.atom`) return `<feed><entry><title>Release</title><link href="${base}/tag/v1.0.1"/><content>Notes</content></entry></feed>`;
        if (route === `${base}/latest`) return JSON.stringify({ tag_name: info.tag });
        if (route === `${base}/download/v1.0.1/${mac ? 'latest-mac' : 'latest'}.yml`) {
          return JSON.stringify({ version: info.version, files: info.files });
        }
        throw new Error(`Unexpected feed request ${route}`);
      },
      async download(url, destination, options) {
        urls.push(url.href);
        assert.equal(options.sha512, sha512);
        writeFileSync(destination, bytes);
      },
    };
    const update = create({ platform, createClient: () => client });
    await update.check();
    assert.equal(urls.at(-1), `https://github.com${base}/download/v1.0.1/${name}`);
    assert.equal(update.getStatus().phase, 'ready');
    assert.equal(client.autoInstallOnAppQuit, false);
    if (!mac) {
      let launched;
      client.spawnLog = async (filename, args) => { launched = [path.basename(filename), args]; };
      assert.equal(client.install(true, true), true);
      assert.deepEqual(launched, [name, ['--updated', '/S', '--force-run']]);
    }
  });
}
