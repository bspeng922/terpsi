/**
 * EnLocale — English dynamic catalog labels for Terpsi (UI strings use English keys directly).
 *
 * CALLING SPEC:
 *   EN_BUNDLE: LocaleBundle
 *   Side effects: None (pure static dictionary).
 */
import type { LocaleBundle } from './types';

export const EN_BUNDLE: LocaleBundle = {
  messages: {},
  avatarNames: {
    lacrimosa: 'Lacrimosa',
    shibahu: 'Shibahu',
    hitori: 'Hitori Gotou',
    nanally: 'Nanally',
  },
  actionCategories: {
    all: 'All',
    greeting: 'Greeting',
    emotion: 'Emotion',
    cute: 'Cute',
    dance: 'Dance',
    daily: 'Daily',
    sport: 'Sport',
    special: 'Special',
  },
  actions: {
    wave: 'Wave', bow: 'Bow', salute: 'Salute', curtsy: 'Curtsy', welcome_open: 'Welcome',
    farewell_wave: 'Farewell', beckon: 'Beckon', high_five: 'High Five', handshake_ready: 'Handshake', blow_kiss: 'Blow Kiss',
    cheer: 'Cheer', shy_cover: 'Shy Cover', clap: 'Clap', nod: 'Nod', shake_head: 'Shake Head',
    shrug: 'Shrug', facepalm: 'Facepalm', giggle_bounce: 'Giggle', shock_recoil: 'Shock', pout_cross: 'Pout', victory_v: 'Peace V',
    pat_head: 'Head Pat', poke: 'Poke Bounce', peek: 'Peek', cat_paw: 'Cat Paw', heart_hands: 'Heart Hands',
    wing_flap: 'Wing Flap', tilt_curious: 'Head Tilt', tiptoe_spin: 'Tiptoe Sway', wink_pose: 'Wink Pose', peekaboo: 'Peekaboo', bunny_hop: 'Bunny Hop',
    spin: 'Muse Spin', dance_combo: '8-Beat Combo', dance_popping: 'Popping', dance_locking: 'Locking',
    dance_toprock: 'Toprock', dance_running_man: 'Running Man', jump: 'Happy Jump', twirl_dip: 'Twirl Dip',
    idol_pose: 'Idol Pose', rock_guitar: 'Air Guitar', air_piano: 'Air Piano', conductor: 'Conductor',
    disco_point: 'Disco Point', kick_step: 'Tap Kick', waltz_sway: 'Waltz Sway',
    think: 'Think', knock_screen: 'Knock Screen', stretch: 'Stretch', yawn_sleepy: 'Yawn', read_book: 'Read Book',
    typing_air: 'Code Typing', sip_tea: 'Sip Tea', look_watch: 'Check Watch', check_around: 'Look Around', proud_chest: 'Proud',
    jog_place: 'Jog', jumping_jack: 'Jumping Jack', squat_bounce: 'Squat', yoga_tree: 'Yoga Tree',
    ballet_arabesque: 'Arabesque', swim_stroke: 'Swim', skip_rope: 'Jump Rope', boxing_jab: 'Boxing Jab',
    sword_draw: 'Sword Draw', hero_land: 'Hero Land',
    drag_dangle: 'Dangle Feet', float_zen: 'Zen Float', magic_cast: 'Magic Cast', listen_ear: 'Listen',
    whisper_secret: 'Whisper', pray_wish: 'Pray Wish', dab_pose: 'Dab Pose', lean_rail: 'Lean Rest',
    star_gaze: 'Stargaze', stumble_recover: 'Stumble', moon_glide: 'Moonwalk', hip_groove: 'Hip Groove',
    sigh_slump: 'Sigh Slump', ear_wiggle: 'Ear Wiggle', tail_sway: 'Happy Sway', nap_lean: 'Nap Lean', organize_desk: 'Tidy Desk',
    dance_waacking: 'Waacking', dance_house: 'House', dance_shuffle: 'Shuffle', dance_ballet_turn: 'Ballet Turn',
    hair_flip: 'Hair Flip', finger_gun: 'Finger Gun', cheer_pom: 'Cheer Pom', headphone_vibe: 'Headphone Vibe',
    shy_fidget: 'Shy Fidget', magic_twirl: 'Magic Twirl', camera_pose: 'Camera Pose', stretch_yawn: 'Big Stretch',
    hug_open: 'Warm Hug', angry_stomp: 'Angry Stomp', cry_sob: 'Cry & Sob', defeat_slump: 'Defeat Slump',
    frustrated_shake: 'Frustrated', scared_tremble: 'Scared Tremble', freaky_wiggle: 'Goofy Wiggle', swagger_strut: 'Swagger Strut',
    sing_idol: 'Sing Idol', spin_turn: 'Graceful Turn', fold_arms: 'Fold Arms', sit_relax: 'Sit & Relax',
    make_call: 'Phone Call', play_mobile: 'Mobile Game', play_gamepad: 'Video Game', scratch_head: 'Scratch Head',
    basketball_shot: 'Jump Shot', dribble_ball: 'Dribble', front_kick: 'Front Kick', baseball_pitch: 'Baseball Pitch',
    volleyball_spike: 'Volleyball Spike', warm_up_stretch: 'Warm Up', surf_balance: 'Surf Balance', slash_combo: 'Sword Slash',
    shoot_aim: 'Aim & Shoot', lift_heavy: 'Lift Heavy', flee_sprint: 'Panic Flee',
  },
  builtinMotions: {
    'builtin-nanally-skill': {
      name: 'Skill Combo',
      description: 'Full 7.7s combat skill: crouch, 360° aerial spin strike, and finisher pose (native full-rig on Nanally)',
    },
    'builtin-nanally-spin': {
      name: 'Spin Strike',
      description: 'Snappy 3.6s aerial spin highlight for quick showcase or 8-beat choreography',
    },
    'builtin-lacrimosa-show': {
      name: 'Stage Showcase',
      description: 'Graceful 13.2s seamless looping idle performance (native full-rig on Lacrimosa)',
    },
    'builtin-shibahu-show': {
      name: 'Groove Solo',
      description: 'Upbeat 10.6s rhythm dance and stylish turn (native full-rig on Shibahu)',
    },
  },
  backdrops: {
    'studio-dusk': { label: 'Warm Studio', hint: 'Soft golden key light' },
    'ivory-desk': { label: 'Ivory Desk', hint: 'Clean daylight tone' },
    'midnight-stage': { label: 'Midnight Stage', hint: 'Deep concert contrast' },
    'butterfly-garden': { label: 'Butterfly Garden', hint: 'Floating luminous butterflies' },
    'cherry-blossom': { label: 'Cherry Blossom', hint: 'Drifting sakura petals' },
    starlight: { label: 'Starlight Night', hint: 'Twinkling night stars' },
    snowfall: { label: 'Pine Snowfall', hint: 'Gentle drifting snow' },
  },
  personas: {
    muse: { label: 'Muse Dancer', tagline: 'Warm, rhythmic & expressive', description: 'Lively desktop muse who reacts to music, chats warmly, and cheers you on.' },
    assistant: { label: 'Focus Butler', tagline: 'Calm, structured & reliable', description: 'Concise productivity partner focused on reminders, organization, and clear advice.' },
    tsundere: { label: 'Tsundere Coach', tagline: 'Sharp tongue, soft heart', description: 'Playfully teasing motivator who secretly cares about your rest and progress.' },
    energetic: { label: 'Genki Idol', tagline: 'Bright, upbeat & cheerful', description: 'High-energy idol partner full of encouragement, sparkle, and stage spirit.' },
    chill: { label: 'Cozy Cat', tagline: 'Laid-back, soothing & gentle', description: 'Relaxed low-pressure companion for late-night coding, music, and quiet company.' },
    custom: { label: 'Custom Soul', tagline: 'Authored via SOUL.md', description: 'Completely customized personality and speaking style defined in your SOUL.md.' },
  },
  danceStages: {
    idle: 'Idle',
    intro: 'Warm-up',
    groove: 'Groove',
    chorus: 'Peak Chorus',
    outro: 'Cool-down',
  },
};
