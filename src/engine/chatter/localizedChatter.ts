/**
 * LocalizedChatter — English and Japanese offline interactive chatter banks for all
 * 6 categories (pat_head, poke, edge, drag_start, drag_end, idle), generating 48+ distinct
 * natural lines per category so offline clicks and edge pulls match the active UI language.
 *
 * CALLING SPEC:
 *   getLocalizedChatterLines(locale: 'en' | 'ja', category: ChatterCategory) -> readonly string[]
 *   Side effects: None (pure deterministic expansion).
 */
import type { ChatterCategory } from './types';

interface CategorySpec {
  openers: readonly string[];
  bodies: readonly string[];
  closers: readonly string[];
}

const EN_SPECS: Record<ChatterCategory, CategorySpec> = {
  pat_head: {
    openers: ['Hehe,', 'Aww,', 'Mhm,', 'Yay,'],
    bodies: [
      'head pats give {name} instant energy',
      'that feels super warm and cozy',
      'keep going, {name} loves that',
      'you always know how to cheer {name} up',
    ],
    closers: ['!', '~', ' ✨'],
  },
  poke: {
    openers: ['Hey!', 'Boop!', 'Whoa,', 'Hehe,'],
    bodies: [
      '{name} felt that poke right away',
      'need a break or a quick chat',
      'tag, you poked {name}',
      '{name} is right here whenever you need company',
    ],
    closers: ['!', '?', ' ~'],
  },
  edge: {
    openers: ['Whoa!', 'Wait—', 'Hey,', 'Hold on,'],
    bodies: [
      "don't push {name} off the screen",
      '{name} wants to stay right here with you',
      'it gets chilly out on the monitor edge',
      'pull {name} back inside so we can hang out',
    ],
    closers: ['!', '~', ' ✨'],
  },
  drag_start: {
    openers: ['Whee!', 'Up we go,', 'Whoa,', 'Lift-off!'],
    bodies: [
      'where are we moving {name} today',
      'flying across the desktop with you',
      '{name} is ready for a new vantage point',
      'hold tight, smooth landing please',
    ],
    closers: ['!', '~', ' ✨'],
  },
  drag_end: {
    openers: ['Touchdown!', 'Nice spot,', 'Comfy!', 'All settled,'],
    bodies: [
      '{name} likes this corner of your desk',
      'perfect view from right here',
      'ready to keep you company from here',
      'safe and sound on the desktop',
    ],
    closers: ['!', '~', ' ✨'],
  },
  idle: {
    openers: ['Hey,', 'Psst,', 'Just checking in—', 'Friendly nudge:'],
    bodies: [
      'remember to sip some water and rest your eyes',
      '{name} is cheering you on quietly',
      'want to play a track and take a breather',
      'stretch your shoulders for a moment',
    ],
    closers: ['!', '~', ' ✨'],
  },
};

const JA_SPECS: Record<ChatterCategory, CategorySpec> = {
  pat_head: {
    openers: ['えへへ、', 'わぁ、', 'ふふ、', 'やった、'],
    bodies: [
      'なでなでされると{name}は元気が出るよ',
      'すごくあったかくて落ち着くね',
      'もっと撫でてくれてもいいんだよ',
      'いつも優しくしてくれてありがとう',
    ],
    closers: ['！', '〜', ' ✨'],
  },
  poke: {
    openers: ['あっ、', 'ぷにっ！', 'ねえねえ、', 'ふふっ、'],
    bodies: [
      '{name}をつついたね？お話しようか',
      'ちょっと休憩したくなったのかな',
      'いつでもここでお返事できるよ',
      'くすぐったいよ、もう一回やってみる？',
    ],
    closers: ['！', '〜', ' ♪'],
  },
  edge: {
    openers: ['わわっ、', '待って！', 'ねえ、', 'あぶないっ、'],
    bodies: [
      '画面の端っこはちょっと寂しいよ',
      '{name}を置いていかないでね',
      'もう少し真ん中に戻してほしいな',
      'ずっとそばで見守っていたいんだよ',
    ],
    closers: ['！', '〜', ' ✨'],
  },
  drag_start: {
    openers: ['わーい！', 'ふわっ、', 'おっと、', '出発！'],
    bodies: [
      '今日はどこへお引っ越しするのかな',
      'デスクトップを飛ぶのって楽しいね',
      '{name}、新しい定位置へ移動中だよ',
      'やさしく着地させてね',
    ],
    closers: ['！', '〜', ' ✨'],
  },
  drag_end: {
    openers: ['着地成功！', 'いい場所だね、', '落ち着いたよ、', 'ばっちり！'],
    bodies: [
      'ここからの眺め、{name}のお気に入りだよ',
      '作業の邪魔にならないように見守るね',
      'いつでも話しかけてくれて大丈夫だよ',
      'ここでゆっくり一緒に過ごそうね',
    ],
    closers: ['！', '〜', ' ✨'],
  },
  idle: {
    openers: ['ねえねえ、', 'おつかれさま、', 'ちょっとひと息、', 'ふふ、'],
    bodies: [
      'お水を飲んで肩を伸ばしてみようか',
      '{name}はずっとここで応援してるよ',
      '好きな音楽を流してリフレッシュしない？',
      '無理しすぎず自分のペースでいこうね',
    ],
    closers: ['！', '〜', ' ✨'],
  },
};

function expand(spec: CategorySpec): string[] {
  const out: string[] = [];
  for (const opener of spec.openers) {
    for (const body of spec.bodies) {
      for (const closer of spec.closers) {
        const spacer = /^[a-zA-Z0-9]/.test(body) && !opener.endsWith('—') ? ' ' : '';
        out.push(`${opener}${spacer}${body}${closer}`);
      }
    }
  }
  return out;
}

const CACHE: Record<'en' | 'ja', Record<ChatterCategory, string[]>> = {
  en: {
    pat_head: expand(EN_SPECS.pat_head),
    poke: expand(EN_SPECS.poke),
    edge: expand(EN_SPECS.edge),
    drag_start: expand(EN_SPECS.drag_start),
    drag_end: expand(EN_SPECS.drag_end),
    idle: expand(EN_SPECS.idle),
  },
  ja: {
    pat_head: expand(JA_SPECS.pat_head),
    poke: expand(JA_SPECS.poke),
    edge: expand(JA_SPECS.edge),
    drag_start: expand(JA_SPECS.drag_start),
    drag_end: expand(JA_SPECS.drag_end),
    idle: expand(JA_SPECS.idle),
  },
};

export function getLocalizedChatterLines(locale: 'en' | 'ja', category: ChatterCategory): readonly string[] {
  return CACHE[locale][category];
}
