import assert from 'node:assert/strict';
import test from 'node:test';
import { registerMicrophonePermissions } from './microphone-permissions.mjs';

const rendererUrl = 'file:///Terpsi.app/Contents/Resources/app.asar/dist/index.html';
const audio = { isMainFrame: true, requestingUrl: rendererUrl, mediaTypes: ['audio'], mediaType: 'audio' };

function setup(macMediaAccess) {
  const handlers = {};
  const webContents = {
    session: {
      setPermissionCheckHandler: (check) => { handlers.check = check; },
      setPermissionRequestHandler: (request) => { handlers.request = request; },
    },
    isDestroyed: () => false,
    getURL: () => rendererUrl,
  };
  registerMicrophonePermissions({ webContents, rendererUrl, macMediaAccess });
  return { ...handlers, webContents };
}

test('macOS microphone capture waits for the first system permission decision', async () => {
  let status = 'not-determined';
  const prompt = Promise.withResolvers();
  const { check, request, webContents } = setup({
    getMediaAccessStatus: () => status,
    askForMediaAccess: (mediaType) => {
      assert.equal(mediaType, 'microphone');
      return prompt.promise;
    },
  });

  assert.equal(check(webContents, 'media', 'file://', audio), false);
  const decisions = [];
  const pending = request(webContents, 'media', (allow) => decisions.push(allow), audio);
  assert.deepEqual(decisions, []);
  status = 'granted';
  prompt.resolve(true);
  await pending;
  assert.deepEqual(decisions, [true]);
  assert.equal(check(webContents, 'media', 'file://', audio), true);
});

test('macOS respects denial, rechecks on retry, and drops grants after navigation', async () => {
  let granted = false;
  const { request, webContents } = setup({ askForMediaAccess: async () => granted });
  const decisions = [];
  const decide = (allow) => decisions.push(allow);

  await request(webContents, 'media', decide, audio);
  granted = true;
  await request(webContents, 'media', decide, audio);
  const pending = request(webContents, 'media', decide, audio);
  webContents.getURL = () => 'about:blank';
  await pending;
  assert.deepEqual(decisions, [false, true, false]);
});

test('only the pet document can request microphone access and only for audio', async (t) => {
  const askForMediaAccess = t.mock.fn(async () => false);
  const { check, request, webContents } = setup({
    getMediaAccessStatus: () => assert.fail('untrusted permission check reached the OS'),
    askForMediaAccess,
  });
  const blocked = [
    [{}, 'media', audio],
    [webContents, 'media', { ...audio, isMainFrame: false }],
    [webContents, 'media', { ...audio, requestingUrl: 'about:blank' }],
    [webContents, 'display-capture', audio],
    [webContents, 'media', { ...audio, mediaType: 'video', mediaTypes: ['audio', 'video'] }],
  ];
  for (const [contents, permission, details] of blocked) {
    assert.equal(check(contents, permission, 'file://', details), false);
    const decisions = [];
    await request(contents, permission, (allow) => decisions.push(allow), details);
    assert.deepEqual(decisions, [false]);
  }
  assert.equal(askForMediaAccess.mock.callCount(), 0);
});

test('other platforms grant the pet document microphone access without a macOS prompt', async () => {
  const { check, request, webContents } = setup();
  assert.equal(check(webContents, 'media', 'file://', audio), true);
  const decisions = [];
  await request(webContents, 'media', (allow) => decisions.push(allow), audio);
  assert.deepEqual(decisions, [true]);
});
