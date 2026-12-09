import assert from 'node:assert/strict';
import test from 'node:test';
import { registerLoginItemSettings } from './login-items.mjs';

const appId = 'com.terpsi.desktop';

function loginItems(app, platform) {
  const handlers = new Map();
  registerLoginItemSettings({ app, appId, platform, handle: (channel, handler) => handlers.set(channel, handler) });
  return {
    getStatus: handlers.get('desktop:login-item-status'),
    setEnabled: handlers.get('desktop:set-login-item'),
  };
}

test('Windows uses the current user startup approval for the Terpsi entry', () => {
  const entry = { name: appId.toUpperCase(), scope: 'user', enabled: false };
  const otherEntries = [
    { name: appId, scope: 'machine', enabled: true },
    { name: 'other-launcher', scope: 'user', enabled: true },
  ];
  const settings = { openAtLogin: true, launchItems: [entry, ...otherEntries] };
  const writes = [];
  const { getStatus, setEnabled } = loginItems({
    isPackaged: true,
    getLoginItemSettings: () => settings,
    setLoginItemSettings: (options) => {
      writes.push(options);
      entry.enabled = true;
      settings.launchItems = options.openAtLogin ? [entry, ...otherEntries] : otherEntries;
    },
  }, 'win32');

  assert.equal(getStatus(), 'disabled');
  assert.equal(setEnabled(true), 'enabled');
  entry.enabled = false;
  assert.equal(getStatus(), 'disabled');
  assert.equal(setEnabled(false), 'disabled');
  assert.deepEqual(writes, [
    { openAtLogin: true, name: appId },
    { openAtLogin: false, name: appId },
  ]);
});

test('macOS reports pending approval and allows removing the login item', () => {
  let status = 'not-registered';
  const { getStatus, setEnabled } = loginItems({
    isPackaged: true,
    getLoginItemSettings: () => ({ status, openAtLogin: status === 'enabled' }),
    setLoginItemSettings: ({ openAtLogin }) => {
      status = openAtLogin ? 'requires-approval' : 'not-registered';
    },
  }, 'darwin');

  assert.equal(getStatus(), 'disabled');
  assert.equal(setEnabled(true), 'requires-approval');
  assert.equal(setEnabled(false), 'disabled');
  status = 'enabled';
  assert.equal(getStatus(), 'enabled');
});

test('Windows reports a startup entry that the OS silently failed to register', () => {
  const { setEnabled } = loginItems({
    isPackaged: true,
    getLoginItemSettings: () => ({ launchItems: [] }),
    setLoginItemSettings: () => {},
  }, 'win32');

  assert.throws(() => setEnabled(true), /系统未能保存/);
});

test('unsupported builds and invalid IPC arguments never touch the OS startup items', () => {
  for (const [platform, isPackaged] of [['win32', false], ['linux', true]]) {
    const { getStatus, setEnabled } = loginItems({
      isPackaged,
      getLoginItemSettings: () => assert.fail('unexpected login item read'),
      setLoginItemSettings: () => assert.fail('unexpected login item write'),
    }, platform);
    assert.equal(getStatus(), 'unavailable');
    assert.throws(() => setEnabled(true), /当前运行环境无法设置/);
  }

  const { setEnabled } = loginItems({ isPackaged: true }, 'win32');
  assert.throws(() => setEnabled('true'), /开机自启设置无效/);
});
