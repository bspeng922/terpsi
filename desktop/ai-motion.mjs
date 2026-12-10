/**
 * AiMotion — Pure prompt builders and deterministic JSON sanitizers for
 * AI custom 3D motion generation and AI natural-language choreography.
 *
 * CALLING SPEC:
 *   extractJsonObject(rawText: string) -> Record<string, unknown> | null
 *   buildCustomMotionPrompt(description: string, locale: string) -> { system: string; user: string }
 *   sanitizeGeneratedMotion(raw: unknown, description: string) -> MotionImport (format: 'ai')
 *   buildChoreographyPrompt(description: string, catalog: MoveCatalogItem[], locale: string) -> { system: string; user: string }
 *   sanitizeGeneratedChoreography(raw: unknown, knownMotion: (id: string) => boolean, fallbackName: string) -> SequenceDraft
 *   Side effects: None (pure deterministic prompt/validation tools).
 */
import {
  EMOTION_VALUES,
  HAND_POSE_VALUES,
  MAX_AI_MOTION_SECONDS,
  MAX_POSE_KEYFRAMES,
  MAX_SEQUENCE_STEPS,
  POSE_JOINT_BOUNDS,
  validatePoseKeyframes,
  validateSequence,
} from './motion-format.mjs';

function clean(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function extractJsonObject(rawText) {
  if (typeof rawText !== 'string') return null;
  const stripped = rawText.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    const parsed = JSON.parse(stripped);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* fall through to brace extraction */ }
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(stripped.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function buildCustomMotionPrompt(description, locale = 'zh-CN') {
  const langHint = locale === 'zh-CN'
    ? 'Use concise Simplified Chinese for "name".'
    : locale === 'ja'
      ? 'Use concise Japanese for "name".'
      : 'Use concise English for "name".';
  const system = [
    'You are a 3D character animation director who converts natural-language motion descriptions into standardized humanoid keyframe JSON.',
    langHint,
    'Return ONLY a valid JSON object (no markdown fences, no commentary) with this schema:',
    '{"name":"short motion title","duration":3.2,"keyframes":[{"at":0,...},{"at":0.5,...},{"at":1,...}]}',
    'Rules:',
    '- duration: seconds between 1.0 and 12.0 (typical single move: 2.0 to 5.0).',
    '- keyframes: 3 to 12 keyframes with strictly ascending "at" from 0 to 1, smoothly looping or returning cleanly at at=1.',
    '- All joint angles are in RADIANS. Only include joints that actively move; omitted joints stay relaxed.',
    '- Coordinate convention:',
    '  * hipsYOffset (-0.25..0.22): + jump/rise, - crouch/bounce; hipsX (-0.25..0.25): lateral sway.',
    '  * hipsRotY (-1.0..1.0), hipsRotZ (-0.4..0.4), spineRotX (-0.6..0.7, + lean forward/bow), spineRotY (-0.8..0.8), spineRotZ (-0.5..0.5).',
    '  * headRotX (-0.5..0.6, + nod down, - look up), headRotY (-0.9..0.9), headRotZ (-0.5..0.5).',
    '  * leftArmX/rightArmX (-2.6..1.4): NEGATIVE raises arm forward (-1.5 horizontal, -2.5 overhead), POSITIVE swings arm back.',
    '  * leftArmZ (0.1..2.7): left arm outward/up (+1.5 T-pose, +2.4 high up).',
    '  * rightArmZ (-2.7..-0.1): right arm outward/up (-1.5 T-pose, -2.4 high up; NEGATIVE for right!).',
    '  * leftForearmX/rightForearmX (-2.2..0): elbow bend (0 straight, -1.2 bent, -2.0 tight bend).',
    '  * leftLegX/rightLegX (-1.4..1.0): NEGATIVE kicks/lifts leg forward, POSITIVE extends leg back.',
    '  * leftLegZ (0..0.7), rightLegZ (-0.7..0): leg spread outward; leftKneeX/rightKneeX (0..1.8): knee bend.',
    '  * rootYaw (-6.28..6.28): whole-body spin/turn around vertical axis (6.28 = full 360 turn).',
    `  * leftHandPose / rightHandPose: one of ${HAND_POSE_VALUES.join(', ')}.`,
    `  * emotion: one of ${EMOTION_VALUES.join(', ')}.`,
    'Example (cheerful wave): {"name":"元气挥手","duration":2.6,"keyframes":[{"at":0,"rightArmZ":-0.3,"rightForearmX":-0.3,"emotion":"happy"},{"at":0.25,"hipsYOffset":0.03,"headRotZ":-0.12,"rightArmX":-0.5,"rightArmZ":-2.2,"rightForearmX":-0.7,"rightHandPose":"wave","emotion":"excited"},{"at":0.55,"rightArmX":-0.5,"rightArmZ":-1.7,"rightForearmX":-1.0,"rightHandPose":"wave"},{"at":0.8,"rightArmX":-0.5,"rightArmZ":-2.2,"rightForearmX":-0.7,"rightHandPose":"wave"},{"at":1,"rightArmZ":-0.25,"rightForearmX":-0.2,"rightHandPose":"relaxed","emotion":"happy"}]}',
  ].join('\n');
  return {
    system,
    user: `Describe and standardize this 3D character motion: ${clean(description, 600)}`,
  };
}

export function sanitizeGeneratedMotion(raw, description) {
  const parsed = typeof raw === 'string' ? extractJsonObject(raw) : raw;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('模型未能返回有效的动作 JSON，请换一种更具体的动作描述重试。');
  }
  const cleanDesc = clean(description, 240);
  const name = clean(parsed.name, 80) || cleanDesc.slice(0, 24) || 'AI 自定义动作';
  const rawDuration = Number(parsed.duration);
  const duration = Number.isFinite(rawDuration)
    ? Math.round(clamp(rawDuration, 0.8, Math.min(MAX_AI_MOTION_SECONDS, 16)) * 10) / 10
    : 3.2;
  const rawFrames = Array.isArray(parsed.keyframes) ? parsed.keyframes : [];
  if (rawFrames.length < 2) {
    throw new Error('生成的动作关键帧不足，请尝试补充动作的起止姿态描述。');
  }
  const limited = rawFrames.slice(0, MAX_POSE_KEYFRAMES);
  const indexed = limited.map((frame, i) => {
    const rawAt = Number(frame?.at);
    const fallbackAt = limited.length > 1 ? i / (limited.length - 1) : 0;
    return {
      frame: frame && typeof frame === 'object' ? frame : {},
      at: Number.isFinite(rawAt) ? clamp(rawAt, 0, 1) : fallbackAt,
      index: i,
    };
  });
  indexed.sort((a, b) => a.at - b.at || a.index - b.index);

  const keyframes = [];
  let prevAt = -1;
  for (let i = 0; i < indexed.length; i += 1) {
    const { frame } = indexed[i];
    let at = indexed[i].at;
    if (at <= prevAt) {
      const remaining = indexed.length - i;
      at = prevAt + Math.min(0.05, (1 - prevAt) / (remaining + 1));
    }
    if (at <= prevAt || at > 1) continue;
    prevAt = at;
    const cleanFrame = { at: Math.round(at * 1000) / 1000 };
    for (const [key, bounds] of Object.entries(POSE_JOINT_BOUNDS)) {
      if (frame[key] === undefined || frame[key] === null) continue;
      const num = Number(frame[key]);
      if (!Number.isFinite(num)) continue;
      cleanFrame[key] = Math.round(clamp(num, bounds[0], bounds[1]) * 1000) / 1000;
    }
    if (typeof frame.leftHandPose === 'string' && HAND_POSE_VALUES.includes(frame.leftHandPose)) {
      cleanFrame.leftHandPose = frame.leftHandPose;
    }
    if (typeof frame.rightHandPose === 'string' && HAND_POSE_VALUES.includes(frame.rightHandPose)) {
      cleanFrame.rightHandPose = frame.rightHandPose;
    }
    if (typeof frame.emotion === 'string' && EMOTION_VALUES.includes(frame.emotion)) {
      cleanFrame.emotion = frame.emotion;
    }
    keyframes.push(cleanFrame);
  }

  const validated = validatePoseKeyframes(keyframes, duration);
  return {
    name,
    fileName: 'ai-motion.json',
    format: 'ai',
    duration,
    tracks: [],
    poseKeyframes: validated,
    description: cleanDesc,
  };
}

export function buildChoreographyPrompt(description, catalog, locale = 'zh-CN') {
  const langHint = locale === 'zh-CN'
    ? 'Use concise Simplified Chinese for "name".'
    : locale === 'ja'
      ? 'Use concise Japanese for "name".'
      : 'Use concise English for "name".';
  const catalogLines = (Array.isArray(catalog) ? catalog : [])
    .slice(0, 180)
    .map((item) => `- ${item.id} (${item.label}${item.tag ? `, ${item.tag}` : ''})`)
    .join('\n');
  const system = [
    'You are a stage choreographer for a 3D music companion.',
    langHint,
    'Select and sequence motions strictly from the provided catalog IDs to match the user description.',
    'Return ONLY a valid JSON object (no markdown fences, no commentary) with this schema:',
    '{"name":"routine title","bpm":120,"loop":true,"steps":[{"motionId":"exact_id","beats":4,"transition":0.5}]}',
    'Rules:',
    '- bpm: integer 45..240 matching the requested mood/tempo.',
    '- loop: boolean (true for repeating stage performances, false for one-shot skits).',
    `- steps: 2 to ${MAX_SEQUENCE_STEPS} steps (typically 4 to 8 for a well-paced routine).`,
    '- motionId: MUST exactly match one of the IDs in the catalog below. Prefer user custom/AI clips when relevant to the request.',
    '- beats: integer 1..32 (typically 4 or 8 per move; 8..16 for full showcase clips).',
    '- transition: number 0..min(4, beats/2) in 0.25 increments (typically 0.5 or 1.0 for smooth blending).',
    'Available motion catalog:',
    catalogLines,
  ].join('\n');
  return {
    system,
    user: `Compose a stage choreography routine for: ${clean(description, 800)}`,
  };
}

export function sanitizeGeneratedChoreography(raw, knownMotion, fallbackName = 'AI 编舞') {
  const parsed = typeof raw === 'string' ? extractJsonObject(raw) : raw;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('模型未能返回有效的编舞 JSON，请重试。');
  }
  const name = clean(parsed.name, 80) || clean(fallbackName, 80) || 'AI 编舞';
  const rawBpm = Number(parsed.bpm);
  const bpm = Number.isFinite(rawBpm) ? Math.round(clamp(rawBpm, 45, 240)) : 120;
  const loop = typeof parsed.loop === 'boolean' ? parsed.loop : true;
  const rawSteps = Array.isArray(parsed.steps) ? parsed.steps : [];
  const steps = [];
  for (const item of rawSteps) {
    if (steps.length >= MAX_SEQUENCE_STEPS) break;
    const motionId = clean(item?.motionId, 120);
    if (!motionId || !knownMotion(motionId)) continue;
    const rawBeats = Number(item?.beats);
    const beats = Number.isFinite(rawBeats) ? Math.round(clamp(rawBeats, 1, 32)) : 4;
    const maxTrans = Math.min(4, beats / 2);
    const rawTrans = Number(item?.transition);
    const transition = Number.isFinite(rawTrans)
      ? Math.round(clamp(rawTrans, 0, maxTrans) * 4) / 4
      : Math.min(maxTrans, 0.5);
    steps.push({ motionId, beats, transition });
  }
  if (!steps.length) {
    throw new Error('模型未选中可用的动作片段，请尝试更具体地描述想要的舞步或风格。');
  }
  const validated = validateSequence({ bpm, loop, steps }, knownMotion);
  return { name, ...validated };
}
