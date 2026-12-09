import type {
  ActionType,
  AudioAnalysisFrame,
  DanceRoutine,
  DanceStage,
  DanceState,
  EmotionType,
  EnergyLevel,
} from '../types/terpsi';

export const BASE_CHOREOGRAPHY_BPM = 120;
export const MIN_TIME_SCALE = 0.7;
export const MAX_TIME_SCALE = 1.4;
const INTRO_DURATION = 0.75;
const OUTRO_DURATION = 1.5;

const GROOVE_ROUTINES: DanceRoutine[] = ['groove_combo', 'groove_step', 'groove_sway'];
const CHORUS_ROUTINES: DanceRoutine[] = ['groove_combo', 'chorus_idol', 'chorus_funk', 'chorus_spin'];

export function createInitialDanceState(): DanceState {
  return {
    stage: 'idle',
    routine: 'idle_breathe',
    timeScale: 1.0,
    stageElapsed: 0,
    beatCount: 0,
    energySmoothed: 0,
    activeAction: 'none',
    actionRemaining: 0,
    activeEmotion: 'neutral',
    emotionRemaining: 0,
  };
}

export function computeTempoScale(bpm: number, baseBpm: number = BASE_CHOREOGRAPHY_BPM): number {
  if (!Number.isFinite(bpm) || bpm <= 0 || !Number.isFinite(baseBpm) || baseBpm <= 0) return 1.0;
  const raw = bpm / baseBpm;
  return Math.max(MIN_TIME_SCALE, Math.min(MAX_TIME_SCALE, Number(raw.toFixed(3))));
}

export function classifyEnergy(bass: number, mid: number, high: number, rms: number): EnergyLevel {
  const composite = bass * 0.45 + mid * 0.3 + high * 0.15 + rms * 0.1;
  if (composite >= 0.52) return 'high';
  if (composite >= 0.24) return 'mid';
  return 'low';
}

export function triggerGesture(
  state: DanceState,
  action: ActionType,
  emotion: EmotionType = state.activeEmotion,
  durationSec: number = 2.4,
): DanceState {
  return {
    ...state,
    activeAction: action,
    actionRemaining: action === 'none' ? 0 : Math.max(0.4, durationSec),
    activeEmotion: emotion,
    emotionRemaining: emotion === 'neutral' ? 0 : Math.max(1.2, durationSec + 1.0),
  };
}

export function stepDanceStateMachine(
  prev: DanceState,
  audio: AudioAnalysisFrame,
  dt: number,
): DanceState {
  const safeDt = Math.max(0, Math.min(dt, 0.25));
  const rawEnergy = audio.isPlaying
    ? audio.bass * 0.45 + audio.mid * 0.3 + audio.high * 0.15 + audio.rms * 0.1
    : 0;
  const smoothFactor = 1 - Math.exp(-5.0 * safeDt);
  const energySmoothed = prev.energySmoothed + (rawEnergy - prev.energySmoothed) * smoothFactor;

  let stage: DanceStage = prev.stage;
  let routine: DanceRoutine = prev.routine;
  let stageElapsed = prev.stageElapsed + safeDt;
  let beatCount = prev.beatCount + (audio.isPlaying && audio.isBeat ? 1 : 0);

  // Decrement action and emotion timers
  const actionRemaining = Math.max(0, prev.actionRemaining - safeDt);
  let activeAction: ActionType = prev.activeAction;
  if (actionRemaining <= 0) {
    activeAction = 'none';
  }

  let emotionRemaining = Math.max(0, prev.emotionRemaining - safeDt);
  let activeEmotion: EmotionType = prev.activeEmotion;
  if (emotionRemaining <= 0) {
    activeEmotion = audio.isPlaying ? (stage === 'chorus' ? 'excited' : 'happy') : 'neutral';
  }

  // Stage transition logic (4-stage music-to-dance machine)
  if (!audio.isPlaying) {
    if (stage === 'intro' || stage === 'groove' || stage === 'chorus') {
      stage = 'outro';
      routine = 'outro_bow';
      stageElapsed = 0;
      beatCount = 0;
    } else if (stage === 'outro' && stageElapsed >= OUTRO_DURATION) {
      stage = 'idle';
      routine = 'idle_breathe';
      stageElapsed = 0;
    } else if (stage === 'idle') {
      routine = 'idle_breathe';
    }
  } else {
    // Music is actively playing
    if (stage === 'idle' || stage === 'outro') {
      stage = 'intro';
      routine = 'intro_headset';
      stageElapsed = 0;
      beatCount = 0;
      if (emotionRemaining <= 0) {
        activeEmotion = 'surprised';
        emotionRemaining = 0.8;
      }
    } else if (stage === 'intro') {
      if (stageElapsed >= INTRO_DURATION) {
        if (audio.energyLevel === 'high' || energySmoothed >= 0.5) {
          stage = 'chorus';
          routine = CHORUS_ROUTINES[0];
        } else {
          stage = 'groove';
          routine = GROOVE_ROUTINES[0];
        }
        stageElapsed = 0;
      }
    } else if (stage === 'groove') {
      // Escalate to chorus on sustained high energy or big bass drop
      if ((audio.energyLevel === 'high' && energySmoothed >= 0.44) || energySmoothed >= 0.52) {
        stage = 'chorus';
        routine = CHORUS_ROUTINES[beatCount % CHORUS_ROUTINES.length];
        stageElapsed = 0;
      } else if (beatCount > 0 && beatCount % 16 === 0 && audio.isBeat) {
        const idx = Math.floor(beatCount / 16) % GROOVE_ROUTINES.length;
        routine = GROOVE_ROUTINES[idx];
      }
    } else if (stage === 'chorus') {
      // Drop back to groove only with hysteresis to avoid jitter
      if (audio.energyLevel === 'low' && energySmoothed < 0.30 && stageElapsed > 2.5) {
        stage = 'groove';
        routine = GROOVE_ROUTINES[beatCount % GROOVE_ROUTINES.length];
        stageElapsed = 0;
      } else if (beatCount > 0 && beatCount % 16 === 0 && audio.isBeat) {
        const idx = Math.floor(beatCount / 16) % CHORUS_ROUTINES.length;
        routine = CHORUS_ROUTINES[idx];
      }
    }
  }

  const timeScale = audio.isPlaying ? computeTempoScale(audio.bpm) : 1.0;

  return {
    stage,
    routine,
    timeScale,
    stageElapsed,
    beatCount,
    energySmoothed,
    activeAction,
    actionRemaining,
    activeEmotion,
    emotionRemaining,
  };
}

export function getStageDisplayLabel(stage: DanceStage): string {
  switch (stage) {
    case 'idle':
      return '待机陪伴';
    case 'intro':
      return '闻歌起势';
    case 'groove':
      return '节拍律动';
    case 'chorus':
      return '高能热舞';
    case 'outro':
      return '优雅谢幕';
  }
}

export function getRoutineDisplayLabel(routine: DanceRoutine): string {
  switch (routine) {
    case 'idle_breathe':
      return '自然呼吸';
    case 'intro_headset':
      return '戴上耳机';
    case 'groove_sway':
      return '轻盈摇摆';
    case 'groove_step':
      return '踏步打拍';
    case 'groove_combo':
      return '八拍舞台组合';
    case 'chorus_idol':
      return '星光舞台舞';
    case 'chorus_funk':
      return '都市放克律动';
    case 'chorus_spin':
      return '缪斯回旋舞';
    case 'outro_bow':
      return '谢幕致意';
  }
}
