export type DanceStage = 'idle' | 'intro' | 'groove' | 'chorus' | 'outro';

export type EnergyLevel = 'low' | 'mid' | 'high';

export type DanceRoutine =
  | 'idle_breathe'
  | 'intro_headset'
  | 'groove_sway'
  | 'groove_step'
  | 'groove_combo'
  | 'chorus_idol'
  | 'chorus_funk'
  | 'chorus_spin'
  | 'outro_bow';

export type EmotionType =
  | 'neutral'
  | 'happy'
  | 'excited'
  | 'shy'
  | 'surprised'
  | 'thinking'
  | 'sleepy'
  | 'wink';

export type ActionType =
  | 'none'
  | 'wave'
  | 'cheer'
  | 'spin'
  | 'think'
  | 'knock_screen'
  | 'pat_head'
  | 'poke'
  | 'drag_dangle'
  | 'bow'
  | 'jump'
  | 'dance_combo'
  | 'dance_popping'
  | 'dance_locking'
  | 'dance_toprock'
  | 'dance_running_man'
  | 'shy_cover'
  | 'stretch'
  | 'peek'
  | 'nod'
  | 'clap'
  | 'salute'
  | 'curtsy'
  | 'welcome_open'
  | 'farewell_wave'
  | 'beckon'
  | 'high_five'
  | 'handshake_ready'
  | 'blow_kiss'
  | 'pray_wish'
  | 'shake_head'
  | 'shrug'
  | 'facepalm'
  | 'giggle_bounce'
  | 'shock_recoil'
  | 'pout_cross'
  | 'victory_v'
  | 'proud_chest'
  | 'sigh_slump'
  | 'cat_paw'
  | 'heart_hands'
  | 'wing_flap'
  | 'tilt_curious'
  | 'tiptoe_spin'
  | 'wink_pose'
  | 'peekaboo'
  | 'bunny_hop'
  | 'ear_wiggle'
  | 'tail_sway'
  | 'twirl_dip'
  | 'idol_pose'
  | 'rock_guitar'
  | 'air_piano'
  | 'conductor'
  | 'disco_point'
  | 'kick_step'
  | 'moon_glide'
  | 'waltz_sway'
  | 'hip_groove'
  | 'yawn_sleepy'
  | 'read_book'
  | 'typing_air'
  | 'sip_tea'
  | 'look_watch'
  | 'check_around'
  | 'nap_lean'
  | 'organize_desk'
  | 'jog_place'
  | 'jumping_jack'
  | 'squat_bounce'
  | 'yoga_tree'
  | 'ballet_arabesque'
  | 'swim_stroke'
  | 'skip_rope'
  | 'boxing_jab'
  | 'sword_draw'
  | 'hero_land'
  | 'float_zen'
  | 'magic_cast'
  | 'listen_ear'
  | 'whisper_secret'
  | 'dab_pose'
  | 'lean_rail'
  | 'star_gaze'
  | 'stumble_recover'
  | 'dance_waacking'
  | 'dance_house'
  | 'dance_shuffle'
  | 'dance_ballet_turn'
  | 'hair_flip'
  | 'finger_gun'
  | 'cheer_pom'
  | 'headphone_vibe'
  | 'shy_fidget'
  | 'magic_twirl'
  | 'camera_pose'
  | 'stretch_yawn'
  | 'hug_open'
  | 'angry_stomp'
  | 'cry_sob'
  | 'defeat_slump'
  | 'frustrated_shake'
  | 'scared_tremble'
  | 'freaky_wiggle'
  | 'swagger_strut'
  | 'sing_idol'
  | 'spin_turn'
  | 'fold_arms'
  | 'sit_relax'
  | 'make_call'
  | 'play_mobile'
  | 'play_gamepad'
  | 'scratch_head'
  | 'basketball_shot'
  | 'dribble_ball'
  | 'front_kick'
  | 'baseball_pitch'
  | 'volleyball_spike'
  | 'warm_up_stretch'
  | 'surf_balance'
  | 'slash_combo'
  | 'shoot_aim'
  | 'lift_heavy'
  | 'flee_sprint';

export type ProceduralAvatarId = 'lyra' | 'nova' | 'mochi';
export const BUILT_IN_AVATAR_IDS = ['lacrimosa', 'shibahu', 'hitori', 'nanally'] as const;
export type BuiltInAvatarId = typeof BUILT_IN_AVATAR_IDS[number];
export type AvatarId = BuiltInAvatarId | 'custom';

export function resolveBuiltInAvatarId(value: unknown): BuiltInAvatarId | undefined {
  return BUILT_IN_AVATAR_IDS.find((id) => id === value);
}

export type BackdropId = 'studio-dusk' | 'ivory-desk' | 'midnight-stage'
  | 'butterfly-garden' | 'cherry-blossom' | 'starlight' | 'snowfall';

export type PersonaId = 'muse' | 'assistant' | 'tsundere' | 'energetic' | 'chill' | 'custom';

export type AudioSourceMode = 'synth' | 'file' | 'mic' | 'system';

export interface TrackInfo {
  id: string;
  title: string;
  artist: string;
  genre: string;
  bpm: number;
  energyProfile: EnergyLevel;
  accentColor: string;
  durationSec: number;
}

export interface AudioAnalysisFrame {
  isPlaying: boolean;
  bass: number; // 0..1
  mid: number; // 0..1
  high: number; // 0..1
  rms: number; // 0..1
  bpm: number;
  isBeat: boolean;
  beatPhase: number; // 0..1 sawtooth synced to BPM
  energyLevel: EnergyLevel;
  bins: number[]; // normalized 48-bar spectrum
}

export interface DanceState {
  stage: DanceStage;
  routine: DanceRoutine;
  timeScale: number;
  stageElapsed: number;
  beatCount: number;
  energySmoothed: number;
  activeAction: ActionType;
  actionRemaining: number;
  activeEmotion: EmotionType;
  emotionRemaining: number;
}

export interface AvatarPalette {
  primary: string;
  secondary: string;
  accent: string;
  hair: string;
  eye: string;
  skin: string;
  boots?: string;
}

export interface AvatarPreset {
  id: ProceduralAvatarId;
  name: string;
  subtitle: string;
  role: string;
  palette: AvatarPalette;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  emotion?: EmotionType;
  action?: ActionType;
  timestamp: number;
}

export interface ReminderItem {
  id: string;
  title: string;
  createdAt: number;
  triggerAt: number;
  triggered: boolean;
  dismissed: boolean;
}

export interface McpToolSpec {
  name: string;
  description: string;
  requiresApproval: boolean;
  inputSchema?: Record<string, unknown>;
}

export type SkillCapability = 'mcp.tools' | 'companion.state' | 'companion.motion' | 'companion.bubble'
  | 'companion.speech' | 'companion.reminders' | 'companion.appearance' | 'companion.music'
  | 'companion.chatter.read' | 'companion.chatter.suggest';

export type SkillEvent =
  | { type: 'interaction'; interaction: string }
  | { type: 'music-changed'; playing: boolean }
  | { type: 'concert-changed'; active: boolean }
  | { type: 'awake-changed'; awake: boolean }
  | { type: 'reminder-due'; count: number }
  | { type: 'chatter.updated'; version: number };

export interface SkillHostConfig {
  capabilities: SkillCapability[];
  eventTool?: string;
  events: SkillEvent['type'][];
}

export interface McpServerConfig {
  id: string;
  name: string;
  skillVersion?: string;
  skillHost?: SkillHostConfig;
  transport: 'builtin' | 'http' | 'stdio';
  enabled: boolean;
  endpoint?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  description: string;
  tools: McpToolSpec[];
  status?: 'connected' | 'disabled' | 'error';
}

export interface SpecialDateItem {
  id: string;
  title: string;
  monthDay: string; // MM-DD
}

export interface CustomAvatarEntry {
  id: string;
  name: string;
  fileName: string;
  format: 'vrm' | 'glb' | 'gltf';
  sizeBytes: number;
  addedAt: number;
  quarterTurns: number;
}

export interface PendingToolCall {
  id: string;
  toolName: string;
  serverName: string;
  summary: string;
  args: Record<string, unknown>;
}
