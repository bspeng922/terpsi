/**
 * SystemAudioCapture — Manages the native WASAPI / Core Audio Tap sidecar lifecycle
 * with clean teardown, overlap prevention, and exponential-backoff watchdog auto-restart.
 *
 * CALLING SPEC:
 *   createSystemAudioCapture(executable: string, send: (channel, value) => void) -> { start(), stop(), stopAndWait() }
 *   Side effects: Spawns and monitors the native system-audio capture process.
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const MAX_RESTARTS = 5;
const BASE_BACKOFF_MS = 1000;

export function createSystemAudioCapture(executable, send) {
  let current = null;
  let wantRunning = false;
  let restartTimer = null;
  let restarts = 0;
  const stopping = new Set();

  function terminateChild(child, lines) {
    lines?.close();
    if (!child) return;
    try { child.stdin.end(); } catch { /* ignore */ }
    const timeout = setTimeout(() => {
      try { if (!child.killed) child.kill(); } catch { /* ignore */ }
    }, 1500);
    timeout.unref();
    const closed = new Promise(resolve => child.once('close', resolve));
    stopping.add(closed);
    void closed.then(() => { clearTimeout(timeout); stopping.delete(closed); });
  }

  function stop() {
    wantRunning = false;
    clearTimeout(restartTimer);
    restartTimer = null;
    restarts = 0;
    const active = current;
    current = null;
    if (active) terminateChild(active.child, active.lines);
  }

  function spawnCapture() {
    if (!wantRunning || current) return;
    const child = spawn(executable, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const entry = { child, lines };
    current = entry;

    child.stdin.on('error', () => {});
    child.stderr.on('data', (chunk) => console.error(String(chunk).trimEnd()));
    lines.on('line', (line) => {
      if (current !== entry) return;
      try {
        const value = JSON.parse(line);
        if (value.status === 'ready' || value.status === 'waiting') {
          if (value.status === 'ready') restarts = 0;
          send('audio:system-status', value.status);
        } else if (Array.isArray(value.bins) && value.bins.length === 48) {
          send('audio:system-frame', value);
        }
      } catch (error) {
        console.error('无法解析系统音频数据', error.message);
      }
    });

    const handleFailure = () => {
      if (current !== entry) return;
      current = null;
      lines.close();
      if (!wantRunning) return;
      if (restarts < MAX_RESTARTS) {
        const delay = BASE_BACKOFF_MS * Math.pow(2, restarts);
        restarts += 1;
        send('audio:system-status', 'waiting');
        restartTimer = setTimeout(() => {
          restartTimer = null;
          spawnCapture();
        }, delay);
        restartTimer.unref();
      } else {
        send('audio:system-status', 'unavailable');
      }
    };
    child.on('error', handleFailure);
    child.on('exit', handleFailure);
  }

  function start() {
    wantRunning = true;
    clearTimeout(restartTimer);
    restartTimer = null;
    if (!current) spawnCapture();
  }

  async function stopAndWait() {
    stop();
    if (!stopping.size) return;
    let timer;
    try {
      await Promise.race([
        Promise.all(stopping),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Audio helper still running')), 4000); }),
      ]);
    } finally { clearTimeout(timer); }
  }

  return { start, stop, stopAndWait };
}
