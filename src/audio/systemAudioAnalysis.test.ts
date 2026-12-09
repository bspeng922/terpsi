import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialDanceState, stepDanceStateMachine } from '../engine/danceStateMachine';
import { SystemAudioAnalysis, type SystemSpectrum } from './systemAudioAnalysis';

const sound: SystemSpectrum = { bass: 0.15, mid: 0.5, high: 0.3, rms: 0.025, bins: new Array<number>(48).fill(0.2) };
const silence: SystemSpectrum = { bass: 0, mid: 0, high: 0, rms: 0, bins: new Array<number>(48).fill(0) };

test('a brief notification leaves the pet idle, sustained system audio starts dancing', () => {
  const analysis = new SystemAudioAnalysis();
  for (let time = 0; time <= 120; time += 30) analysis.push(sound, time);
  for (let time = 150; time < 990; time += 30) analysis.push(silence, time);
  assert.equal(analysis.sample(990).isPlaying, false);

  for (let time = 1000; time <= 1440; time += 40) analysis.push(sound, time);
  assert.equal(analysis.sample(1440).isPlaying, false);
  assert.equal(analysis.push(sound, 1480), true, 'sustained sound wakes an idle renderer');
  let state = stepDanceStateMachine(createInitialDanceState(), analysis.sample(1480), 0.03);
  assert.equal(state.stage, 'intro');
  assert.equal(analysis.push(sound, 1510), false, 'subsequent audio frames do not repeatedly wake it');

  assert.equal(analysis.sample(1720).bass, 0, 'stale spectrum bars clear after packets stop');
  state = stepDanceStateMachine(state, analysis.sample(2420), 0.03);
  assert.equal(state.stage, 'outro');
});

test('bass onsets report one beat each and estimate tempo from recent intervals', () => {
  const analysis = new SystemAudioAnalysis();
  let beats = 0;
  for (let time = 0; time <= 3000; time += 30) {
    analysis.push({ ...sound, bass: time % 600 === 0 ? 0.75 : 0.12 }, time);
    if (analysis.sample(time).isBeat) beats++;
    assert.equal(analysis.sample(time + 5).isBeat, false);
  }
  assert.equal(beats, 5);
  assert.equal(analysis.sample(3020).bpm, 100);
  analysis.reset();
  assert.equal(analysis.sample(3020).isPlaying, false);
});
