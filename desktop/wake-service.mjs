/**
 * WakeService — Main-process coordinator for local Sherpa-ONNX wake-word detection worker,
 * supporting both built-in presets and user-defined custom wake words with zero-copy PCM transfer.
 *
 * CALLING SPEC:
 *   registerWakeService({ directory, handle, listen, send, available }) -> { stop, dispose }
 *   Side effects: Spawns/terminates worker_threads wake detector and registers Electron IPC handlers.
 */
import { Worker } from 'node:worker_threads';
import { sanitizeWakeWord } from './wake-phonemes.mjs';

export function registerWakeService({ directory, handle, listen, send, available }) {
  let worker;
  let active;
  let idleTimer;

  function dispose() {
    clearTimeout(idleTimer);
    const current = worker;
    worker = undefined;
    active = undefined;
    if (current) {
      current.reject(new Error('本地唤醒服务已暂停。'));
      void current.thread.terminate();
    }
  }

  function load() {
    if (worker) return worker;
    const thread = new Worker(new URL('./wake-worker.mjs', import.meta.url), { workerData: directory });
    const ready = Promise.withResolvers();
    // Prevent unhandled rejection if the worker exits during idle cooldown when nobody awaits ready
    ready.promise.catch(() => {});
    const current = { thread, ready: ready.promise, reject: ready.reject, pendingConfig: null };
    worker = current;
    const failed = () => {
      const message = '本地唤醒服务启动失败，请检查安装包中的语音模型。';
      ready.reject(new Error(message));
      current.pendingConfig?.reject(new Error(message));
      current.pendingConfig = null;
      if (worker !== current) return;
      const previous = active;
      dispose();
      if (previous) send('wake:state', { id: previous.id, error: message });
    };
    thread.on('error', failed);
    thread.on('exit', () => { if (worker === current) failed(); });
    thread.on('message', (message) => {
      if (message.type === 'ready') ready.resolve();
      if (message.type === 'configured' && current.pendingConfig?.id === message.id) {
        const pending = current.pendingConfig;
        current.pendingConfig = null;
        if (message.ok) pending.resolve(true);
        else pending.reject(new Error(message.error || '唤醒词设置失败。'));
      }
      if (message.type !== 'processed' || !active || active.id !== message.id) return;
      active.queued = Math.max(0, active.queued - 1);
      if (message.word && active.word === message.word && available()) {
        const { id } = active;
        stop(id);
        send('wake:state', { id, word: message.word });
      }
    });
    return current;
  }

  function stop(id) {
    if (id && active?.id !== id) return;
    active = undefined;
    clearTimeout(idleTimer);
    if (worker) idleTimer = setTimeout(dispose, 30_000).unref();
  }

  handle('wake:start', async (input) => {
    const cleanWord = sanitizeWakeWord(input?.word);
    if (typeof input?.id !== 'string' || !/^[\da-f-]{36}$/i.test(input.id) || cleanWord.length < 2 || !available()) {
      throw new Error('请填写至少 2 个字的唤醒词再开启语音唤醒。');
    }
    clearTimeout(idleTimer);
    const request = { id: input.id, word: cleanWord, queued: 0, ready: false };
    active = request;
    const current = load();
    await current.ready;
    if (active !== request || worker !== current || !available()) return false;
    const configured = Promise.withResolvers();
    current.pendingConfig = { id: request.id, resolve: configured.resolve, reject: configured.reject };
    current.thread.postMessage({ type: 'reset', id: request.id, word: cleanWord });
    await configured.promise;
    if (active !== request || worker !== current || !available()) return false;
    request.ready = true;
    return true;
  });
  listen('wake:audio', (id, samples) => {
    if (!active?.ready || active.id !== id || active.queued >= 4 || !available()
      || !(samples instanceof Float32Array) || samples.length !== 1600) return;
    active.queued++;
    const copy = samples.byteOffset === 0 && samples.byteLength === samples.buffer.byteLength
      ? samples
      : samples.slice();
    worker.thread.postMessage({ type: 'audio', id, samples: copy }, [copy.buffer]);
  });
  listen('wake:stop', stop);
  return { stop, dispose };
}
