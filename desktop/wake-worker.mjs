import { parentPort, workerData } from 'node:worker_threads';
import { createWakeDetector } from './wake-keywords.mjs';

const detector = createWakeDetector(workerData);
parentPort.postMessage({ type: 'ready' });
let active;
parentPort.on('message', (input) => {
  if (input.type === 'reset') {
    active = input.id;
    try {
      detector.reset(input.word);
      parentPort.postMessage({ type: 'configured', id: active, ok: true });
    } catch (error) {
      active = undefined;
      parentPort.postMessage({
        type: 'configured',
        id: input.id,
        ok: false,
        error: error instanceof Error ? error.message : '唤醒词编译失败。',
      });
    }
  } else if (input.type === 'audio' && input.id === active) {
    const word = detector.accept(input.samples);
    parentPort.postMessage({ type: 'processed', id: active, word });
  }
});

process.once('exit', () => detector.dispose());
