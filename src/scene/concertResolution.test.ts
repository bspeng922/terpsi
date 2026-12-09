import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createConcertResolution } from './concertResolution';

function advance(resolution: ReturnType<typeof createConcertResolution>, start: number, duration: number, fps: number) {
  for (let offset = 0; offset < duration; offset += 1000 / fps) resolution.sample(start + offset);
  return start + duration;
}

test('full-screen rendering keeps native resolution when frames are on time', () => {
  const resolution = createConcertResolution();
  advance(resolution, 0, 6000, 60);
  assert.equal(resolution.scale, 1);
});

test('the stage lowers its buffer scale after a sustained slowdown and restores quality on resize or re-entry', () => {
  const resolution = createConcertResolution();
  const end = advance(resolution, 0, 2500, 32);
  assert.equal(resolution.scale, .85);
  advance(resolution, end, 4200, 55);
  assert.equal(resolution.scale, .85);
  resolution.reset();
  assert.equal(resolution.scale, 1);
});

test('a display or CPU limit rolls back a resolution change that did not help', () => {
  const resolution = createConcertResolution();
  const end = advance(resolution, 0, 4200, 30);
  assert.equal(resolution.scale, 1);
  advance(resolution, end, 4200, 30);
  assert.equal(resolution.scale, 1);
});
