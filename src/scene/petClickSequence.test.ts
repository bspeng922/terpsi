import test from 'node:test';
import assert from 'node:assert/strict';
import { createPetClickSequence, PET_CLICK_GAP_MS } from './petClickSequence';

test('only the tenth rapid click on the avatar launches the concert', () => {
  const clicks = createPetClickSequence();
  for (let i = 0; i < 9; i++) {
    assert.equal(clicks.add(i % 2 ? 'head' : 'body', i * 100), false);
  }
  assert.equal(clicks.add('leg', 900), true);
  assert.deepEqual(clicks.finish(), []);
});

test('a timeout or cancelled press breaks the chain', () => {
  const clicks = createPetClickSequence();
  for (let i = 0; i < 9; i++) clicks.add('head', i * 100);
  assert.equal(clicks.add('head', 800 + PET_CLICK_GAP_MS), false);
  assert.deepEqual(clicks.finish(), ['head']);
  for (let i = 0; i < 9; i++) clicks.add('leg', i * 100);
  clicks.reset();
  assert.equal(clicks.add('leg', 900), false);
  assert.deepEqual(clicks.finish(), ['leg']);
});

test('one and two clicks still produce body reactions and open chat', () => {
  const clicks = createPetClickSequence();
  clicks.add('head', 0);
  assert.deepEqual(clicks.finish(), ['head']);
  clicks.add('arm', 0);
  clicks.add('arm', 100);
  assert.deepEqual(clicks.finish(), ['double_click']);
  clicks.add('arm', 0);
  clicks.add('leg', 100);
  assert.deepEqual(clicks.finish(), ['arm', 'leg']);
});
