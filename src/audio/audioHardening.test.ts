import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { cancelMicrophone, claimMicrophone, getMicrophoneOwner } from './microphone';
import { createMusicTelemetryStore, IDLE_AUDIO_FRAME } from '../utils/musicTelemetry';
import { createInitialDanceState } from '../engine/danceStateMachine';
import { SystemAudioAnalysis } from './systemAudioAnalysis';
import { createGlbFacePose } from '../scene/avatarFace';
import { paginateBubbleText } from '../utils/bubblePagination';

test('microphone arbiter enforces realtime > voice > music > wake preemption', () => {
  cancelMicrophone();
  const cancelled: string[] = [];

  const wake = claimMicrophone('wake', () => cancelled.push('wake'));
  assert.equal(getMicrophoneOwner(), 'wake');

  // Music preempts wake
  const music = claimMicrophone('music', () => cancelled.push('music'));
  assert.equal(getMicrophoneOwner(), 'music');
  assert.deepEqual(cancelled, ['wake']);

  // Lower priority wake rejected while music is active
  assert.throws(() => claimMicrophone('wake', () => {}));

  // Voice preempts music
  const voice = claimMicrophone('voice', () => cancelled.push('voice'));
  assert.equal(getMicrophoneOwner(), 'voice');
  assert.deepEqual(cancelled, ['wake', 'music']);

  // Realtime preempts voice
  const realtime = claimMicrophone('realtime', () => cancelled.push('realtime'));
  assert.equal(getMicrophoneOwner(), 'realtime');
  assert.deepEqual(cancelled, ['wake', 'music', 'voice']);

  // Same or lower priority rejected while realtime is active
  assert.throws(() => claimMicrophone('voice', () => {}));
  assert.throws(() => claimMicrophone('realtime', () => {}));

  realtime.release();
  assert.equal(getMicrophoneOwner(), null);
  wake.release();
  music.release();
  voice.release();
});

test('system audio analyzer detects beats on compressed music and octave-folds BPM into 75..155', () => {
  const analyzer = new SystemAudioAnalysis();
  // Warm up with continuous compressed bed (high floor ~0.55 bass) + 120 BPM kicks (every 500ms)
  const dt = 1 / 60;
  let beatCount = 0;
  let lastBpm = 118;
  for (let i = 0; i < 60 * 5; i++) {
    const t = i * dt;
    const nowMs = t * 1000;
    const phase = t % 0.5;
    const isKick = phase < 0.05;
    const bass = isKick ? 0.85 : 0.52;
    const mid = isKick ? 0.56 : 0.48;
    const high = 0.42;
    const rms = isKick ? 0.72 : 0.55;
    const bins = Array.from({ length: 48 }, (_, b) => (b < 8 ? bass : b < 24 ? mid : high));
    analyzer.push({ bass, mid, high, rms, bins }, nowMs);
    const frame = analyzer.sample(nowMs);
    if (frame.isBeat) beatCount++;
    lastBpm = frame.bpm;
  }
  assert.ok(beatCount >= 5, `expected at least 5 beats on compressed 120 BPM track, got ${beatCount}`);
  assert.ok(lastBpm >= 105 && lastBpm <= 135, `expected BPM near 120, got ${lastBpm}`);
});

test('GLB morph-target face pose drives speech visemes and eye blinks smoothly', () => {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.morphTargetDictionary = {
    eyeBlinkLeft: 0,
    eyeBlinkRight: 1,
    mouthSmile: 2,
    viseme_aa: 3,
    viseme_oh: 4,
  };
  mesh.morphTargetInfluences = [0, 0, 0, 0, 0];

  const root = new THREE.Group();
  root.add(mesh);
  root.updateMatrixWorld(true);

  const applyFacePose = createGlbFacePose(new Map(), root);
  assert.ok(applyFacePose, 'morph-target-only GLB must produce a face pose driver');

  // Drive wink + happy + speech visemes over several frames
  for (let i = 0; i < 20; i++) {
    applyFacePose(
      'wink',
      false,
      0,
      0,
      1 / 60,
      { active: true, amplitude: 0.8, aa: 0.9, ih: 0, ou: 0, ee: 0, oh: 0.4 },
    );
  }

  assert.ok(mesh.morphTargetInfluences[1] > 0.7, 'wink emotion should drive eyeBlinkRight');
  assert.ok(mesh.morphTargetInfluences[2] > 0.5, 'wink emotion should drive mouthSmile');
  assert.ok(mesh.morphTargetInfluences[3] > 0.6, 'speech.aa should drive viseme_aa');
  assert.ok(mesh.morphTargetInfluences[4] > 0.25, 'speech.oh should drive viseme_oh');

  geometry.dispose();
  material.dispose();
});

test('bubble pagination keeps short lines single-page and splits long replies cleanly at sentence boundaries', () => {
  assert.deepEqual(paginateBubbleText('你好呀，今天也要元气满满！'), ['你好呀，今天也要元气满满！']);

  const longReply = '今天天气真不错，阳光洒在桌面上暖洋洋的！我已经帮你整理好了下午的待办事项，先喝口水活动一下肩膀吧。等会儿三点半有个产品评审会，到时候我会准时敲屏幕提醒你，别担心忘掉哦。晚上想听点轻快的律动音乐吗？';
  const pages = paginateBubbleText(longReply, 74);
  assert.ok(pages.length >= 2, `expected multi-page split, got ${pages.length}`);
  assert.ok(pages[0].endsWith('。') || pages[0].endsWith('！'), `page 1 should end cleanly on sentence boundary: ${pages[0]}`);
  assert.equal(pages.join(''), longReply, 'rejoining paginated Chinese sentences should preserve full text');
});

test('music meters see every frame while playback controls only update on displayed status changes', () => {
  const telemetry = createMusicTelemetryStore();
  const idle = createInitialDanceState();
  const initial = telemetry.getPlayback();
  let updates = 0;
  const unsubscribe = telemetry.subscribe(() => { updates++; });
  const levels = { ...IDLE_AUDIO_FRAME, bass: 0.35, high: 0.18 };
  telemetry.publish(levels, { ...idle, stageElapsed: 1 });
  assert.equal(telemetry.getPlayback(), initial);
  assert.equal(telemetry.getSnapshot().audioFrame, levels);
  const playing = { ...levels, isPlaying: true, bpm: 135 };
  telemetry.publish(playing, idle);
  assert.equal(telemetry.getPlayback().isPlaying, true);
  assert.equal(telemetry.getPlayback().bpm, 135);
  telemetry.publish(playing, { ...idle, stage: 'groove', routine: 'groove_step', timeScale: 1.125 });
  assert.deepEqual(telemetry.getPlayback(), {
    isPlaying: true, bpm: 135, stage: 'groove', routine: 'groove_step', timeScale: 1.125,
  });
  unsubscribe();
  telemetry.publish(IDLE_AUDIO_FRAME, idle);
  assert.equal(updates, 3);
  assert.deepEqual(telemetry.getPlayback(), initial);
});
