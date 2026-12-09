const SCALE_STEPS = [1, .85, .7, .55];
const TARGET_FPS = 45;
const SAMPLE_MS = 1200;
const WARMUP_MS = 1200;

export function createConcertResolution() {
  let step = 0;
  let lastFrame = -Infinity;
  let sampleStart = Infinity;
  let frames = 0;
  let previousFps = 0;
  let settled = false;

  return {
    get scale() { return SCALE_STEPS[step]; },
    reset() {
      step = 0;
      lastFrame = -Infinity;
      previousFps = 0;
      settled = false;
    },
    sample(now: number) {
      if (settled) return false;
      if (now - lastFrame > 1000) {
        sampleStart = now + WARMUP_MS;
        frames = 0;
      }
      lastFrame = now;
      if (now <= sampleStart) return false;
      frames++;
      const elapsed = now - sampleStart;
      if (elapsed < SAMPLE_MS) return false;

      const fps = frames * 1000 / elapsed;
      frames = 0;
      sampleStart = now;
      if (previousFps && fps < previousFps + 3) {
        // A display refresh limit or unrelated CPU work won't improve when
        // rendering fewer pixels. Restore the last more detailed buffer.
        step--;
        settled = true;
        return true;
      }
      if (fps >= TARGET_FPS || step === SCALE_STEPS.length - 1) {
        previousFps = 0;
        return false;
      }
      step++;
      previousFps = fps;
      sampleStart = now + 400;
      return true;
    },
  };
}
