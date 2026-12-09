/**
 * WakePhonemes — Deterministic custom wake-word compiler converting arbitrary Chinese Hanzi,
 * Pinyin (toned or untoned), and English words into Sherpa-ONNX `keywords.txt` phoneme lines
 * strictly validated against `assets/voice-wake/tokens.txt`.
 *
 * CALLING SPEC:
 *   DEFAULT_WAKE_WORDS: readonly string[]
 *   sanitizeWakeWord(raw: unknown) -> string
 *   loadTokenSet(directory: string) -> Set<string>
 *   compileWakeWord(rawWord: string, tokenSet: ReadonlySet<string>) -> {
 *     word: string,
 *     label: string,
 *     lines: string[],
 *     tokenCount: number,
 *   }
 *   Side effects: Pure deterministic compilation (loadTokenSet reads tokens.txt synchronously).
 */
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_WAKE_WORDS = ['你好搭子', '嗨搭子'];
export const MAX_WAKE_WORD_LEN = 24;

const PRESET_LINES = {
  '你好搭子': [
    'n ǐ h ǎo d ā z i',
    'n ǐ h ǎo d ā z ǐ',
  ],
  '嗨搭子': [
    'h āi d ā z i',
    'h āi d ā z ǐ',
  ],
};

// Curated toned dictionary for high-frequency Chinese wake/greeting/companion characters
const TONED_HANZI = {
  你: 'nǐ', 好: 'hǎo', 嗨: 'hāi', 哈: 'hā', 喽: 'lou', 喂: 'wèi', 嘿: 'hēi',
  小: 'xiǎo', 大: 'dà', 老: 'lǎo', 阿: 'ā', 搭: 'dā', 子: 'zi', 伙: 'huǒ', 伴: 'bàn',
  星: 'xīng', 灵: 'líng', 宝: 'bǎo', 贝: 'bèi', 仔: 'zǎi', 助: 'zhù', 手: 'shǒu',
  秘: 'mì', 书: 'shū', 管: 'guǎn', 家: 'jiā', 桌: 'zhuō', 宠: 'chǒng', 朋: 'péng', 友: 'yǒu',
  同: 'tóng', 学: 'xué', 师: 'shī', 妹: 'mèi', 姐: 'jiě', 哥: 'gē', 弟: 'dì',
  喵: 'miāo', 咪: 'mī', 猫: 'māo', 酱: 'jiàng', 岚: 'lán', 梦: 'mèng', 露: 'lù',
  娜: 'nà', 莉: 'lì', 艾: 'ài', 爱: 'ài', 乐: 'lè', 音: 'yīn', 舞: 'wǔ', 甜: 'tián',
  心: 'xīn', 可: 'kě', 乖: 'guāi', 萌: 'méng', 糖: 'táng', 果: 'guǒ', 桃: 'táo', 樱: 'yīng',
  花: 'huā', 雪: 'xuě', 月: 'yuè', 光: 'guāng', 云: 'yún', 朵: 'duǒ', 晴: 'qíng', 暖: 'nuǎn',
  蓝: 'lán', 白: 'bái', 黑: 'hēi', 红: 'hóng', 粉: 'fěn', 金: 'jīn', 银: 'yín', 玉: 'yù',
  诗: 'shī', 琪: 'qí', 瑶: 'yáo', 琳: 'lín', 晓: 'xiǎo', 晨: 'chén', 晚: 'wǎn', 安: 'ān',
  早: 'zǎo', 帮: 'bāng', 我: 'wǒ', 醒: 'xǐng', 来: 'lái', 啦: 'la', 呀: 'ya', 哟: 'yo',
  听: 'tīng', 说: 'shuō', 聊: 'liáo', 天: 'tiān', 团: 'tuán', 球: 'qiú', 豆: 'dòu', 丁: 'dīng',
  泡: 'pào', 芙: 'fú', 布: 'bù', 奶: 'nǎi', 茶: 'chá', 咖: 'kā', 啡: 'fēi', 橘: 'jú',
  橙: 'chéng', 柚: 'yòu', 莓: 'méi', 梨: 'lí', 芝: 'zhī', 士: 'shì', 麻: 'má', 薯: 'shǔ',
  糯: 'nuò', 米: 'mǐ', 柴: 'chái', 犬: 'quǎn', 狐: 'hú', 狸: 'lí', 兔: 'tù', 熊: 'xióng',
  鹿: 'lù', 鸟: 'niǎo', 龙: 'lóng', 鲸: 'jīng', 鱼: 'yú', 蝶: 'dié', 羽: 'yǔ', 翼: 'yì',
  影: 'yǐng', 墨: 'mò', 琴: 'qín', 歌: 'gē', 曲: 'qǔ', 节: 'jié', 拍: 'pāi', 智: 'zhì',
  能: 'néng', 仙: 'xiān', 女: 'nǚ', 魔: 'mó', 法: 'fǎ', 少: 'shào', 宇: 'yǔ', 宙: 'zhòu',
  河: 'hé', 极: 'jí', 虹: 'hóng', 风: 'fēng', 雨: 'yǔ', 铃: 'líng', 铛: 'dāng', 叮: 'dīng',
  当: 'dāng', 特: 'tè', 丝: 'sī', 普: 'pǔ', 西: 'xī', 赛: 'sài', 缪: 'miù', 斯: 'sī',
  美: 'měi', 丽: 'lì', 佳: 'jiā', 欣: 'xīn', 怡: 'yí', 涵: 'hán', 宇: 'yǔ', 轩: 'xuān',
  然: 'rán', 诺: 'nuò', 希: 'xī', 望: 'wàng', 语: 'yǔ', 熙: 'xī', 瑞: 'ruì', 泽: 'zé',
  请: 'qǐng', 问: 'wèn', 看: 'kàn', 召: 'zhào', 唤: 'huàn', 出: 'chū', 现: 'xiàn', 吧: 'ba',
};

// Boundary anchors sorted by ICU `zh-Hans-CN-u-co-pinyin` order covering standard Mandarin syllables
const PINYIN_ANCHORS = [
  ['a', '阿'], ['ai', '哎'], ['an', '安'], ['ang', '肮'], ['ao', '凹'],
  ['ba', '八'], ['bai', '白'], ['ban', '班'], ['bang', '帮'], ['bao', '包'],
  ['bei', '杯'], ['ben', '奔'], ['beng', '崩'], ['bi', '逼'], ['bian', '边'],
  ['biao', '标'], ['bie', '憋'], ['bin', '宾'], ['bing', '冰'], ['bo', '波'], ['bu', '不'],
  ['ca', '擦'], ['cai', '猜'], ['can', '餐'], ['cang', '仓'], ['cao', '操'],
  ['ce', '册'], ['cen', '参'], ['ceng', '曾'], ['cha', '插'], ['chai', '拆'],
  ['chan', '搀'], ['chang', '昌'], ['chao', '超'], ['che', '车'], ['chen', '尘'],
  ['cheng', '撑'], ['chi', '吃'], ['chong', '充'], ['chou', '抽'], ['chu', '出'],
  ['chuai', '揣'], ['chuan', '川'], ['chuang', '窗'], ['chui', '吹'], ['chun', '春'],
  ['chuo', '戳'], ['ci', '刺'], ['cong', '聪'], ['cou', '凑'], ['cu', '粗'],
  ['cuan', '蹿'], ['cui', '催'], ['cun', '村'], ['cuo', '搓'],
  ['da', '搭'], ['dai', '呆'], ['dan', '单'], ['dang', '当'], ['dao', '刀'],
  ['de', '得'], ['dei', '得'], ['deng', '登'], ['di', '低'], ['dian', '颠'],
  ['diao', '雕'], ['die', '爹'], ['ding', '丁'], ['diu', '丢'], ['dong', '东'],
  ['dou', '都'], ['du', '督'], ['duan', '端'], ['dui', '堆'], ['dun', '吨'], ['duo', '多'],
  ['e', '鹅'], ['en', '恩'], ['er', '儿'],
  ['fa', '发'], ['fan', '帆'], ['fang', '方'], ['fei', '飞'], ['fen', '分'],
  ['feng', '风'], ['fo', '佛'], ['fou', '否'], ['fu', '夫'],
  ['ga', '咖'], ['gai', '该'], ['gan', '干'], ['gang', '刚'], ['gao', '高'],
  ['ge', '哥'], ['gei', '给'], ['gen', '根'], ['geng', '耕'], ['gong', '工'],
  ['gou', '勾'], ['gu', '姑'], ['gua', '瓜'], ['guai', '乖'], ['guan', '关'],
  ['guang', '光'], ['gui', '归'], ['gun', '滚'], ['guo', '锅'],
  ['ha', '哈'], ['hai', '嗨'], ['han', '酣'], ['hang', '夯'], ['hao', '蒿'],
  ['he', '喝'], ['hei', '黑'], ['hen', '痕'], ['heng', '哼'], ['hong', '轰'],
  ['hou', '猴'], ['hu', '呼'], ['hua', '花'], ['huai', '怀'], ['huan', '欢'],
  ['huang', '荒'], ['hui', '灰'], ['hun', '昏'], ['huo', '豁'],
  ['ji', '机'], ['jia', '加'], ['jian', '间'], ['jiang', '江'], ['jiao', '交'],
  ['jie', '阶'], ['jin', '斤'], ['jing', '京'], ['jiong', '窘'], ['jiu', '纠'],
  ['ju', '居'], ['juan', '捐'], ['jue', '撅'], ['jun', '军'],
  ['ka', '咖'], ['kai', '开'], ['kan', '刊'], ['kang', '康'], ['kao', '考'],
  ['ke', '科'], ['ken', '肯'], ['keng', '坑'], ['kong', '空'], ['kou', '抠'],
  ['ku', '枯'], ['kua', '夸'], ['kuai', '快'], ['kuan', '宽'], ['kuang', '筐'],
  ['kui', '亏'], ['kun', '昆'], ['kuo', '阔'],
  ['la', '拉'], ['lai', '来'], ['lan', '兰'], ['lang', '郎'], ['lao', '捞'],
  ['le', '乐'], ['lei', '雷'], ['leng', '冷'], ['li', '梨'], ['lia', '俩'],
  ['lian', '连'], ['liang', '良'], ['liao', '聊'], ['lie', '列'], ['lin', '林'],
  ['ling', '灵'], ['liu', '溜'], ['long', '龙'], ['lou', '楼'], ['lu', '撸'],
  ['luan', '乱'], ['lue', '略'], ['lun', '论'], ['luo', '罗'], ['lv', '驴'],
  ['ma', '妈'], ['mai', '埋'], ['man', '蛮'], ['mang', '忙'], ['mao', '猫'],
  ['me', '么'], ['mei', '眉'], ['men', '门'], ['meng', '萌'], ['mi', '咪'],
  ['mian', '眠'], ['miao', '苗'], ['mie', '灭'], ['min', '民'], ['ming', '明'],
  ['miu', '谬'], ['mo', '摸'], ['mou', '谋'], ['mu', '木'],
  ['na', '拿'], ['nai', '奶'], ['nan', '南'], ['nang', '囊'], ['nao', '挠'],
  ['ne', '呢'], ['nei', '内'], ['nen', '嫩'], ['neng', '能'], ['ni', '妮'],
  ['nian', '年'], ['niang', '娘'], ['niao', '鸟'], ['nie', '捏'], ['nin', '您'],
  ['ning', '宁'], ['niu', '牛'], ['nong', '农'], ['nu', '奴'], ['nuan', '暖'],
  ['nue', '虐'], ['nuo', '挪'], ['nv', '女'],
  ['o', '哦'], ['ou', '欧'],
  ['pa', '趴'], ['pai', '拍'], ['pan', '攀'], ['pang', '胖'], ['pao', '抛'],
  ['pei', '胚'], ['pen', '喷'], ['peng', '烹'], ['pi', '批'], ['pian', '偏'],
  ['piao', '飘'], ['pie', '撇'], ['pin', '拼'], ['ping', '乒'], ['po', '坡'],
  ['pou', '剖'], ['pu', '扑'],
  ['qi', '七'], ['qia', '掐'], ['qian', '千'], ['qiang', '枪'], ['qiao', '敲'],
  ['qie', '切'], ['qin', '亲'], ['qing', '青'], ['qiong', '穷'], ['qiu', '秋'],
  ['qu', '区'], ['quan', '圈'], ['que', '缺'], ['qun', '群'],
  ['ran', '然'], ['rang', '壤'], ['rao', '饶'], ['re', '热'], ['ren', '人'],
  ['reng', '扔'], ['ri', '日'], ['rong', '容'], ['rou', '柔'], ['ru', '如'],
  ['ruan', '软'], ['rui', '瑞'], ['run', '润'], ['ruo', '若'],
  ['sa', '撒'], ['sai', '塞'], ['san', '三'], ['sang', '桑'], ['sao', '骚'],
  ['se', '色'], ['sen', '森'], ['seng', '僧'], ['sha', '沙'], ['shai', '筛'],
  ['shan', '山'], ['shang', '商'], ['shao', '烧'], ['she', '奢'], ['shen', '申'],
  ['sheng', '升'], ['shi', '诗'], ['shou', '收'], ['shu', '书'], ['shua', '刷'],
  ['shuai', '摔'], ['shuan', '栓'], ['shuang', '双'], ['shui', '谁'], ['shun', '顺'],
  ['shuo', '说'], ['si', '丝'], ['song', '松'], ['sou', '搜'], ['su', '苏'],
  ['suan', '酸'], ['sui', '虽'], ['sun', '孙'], ['suo', '缩'],
  ['ta', '他'], ['tai', '胎'], ['tan', '摊'], ['tang', '汤'], ['tao', '涛'],
  ['te', '特'], ['teng', '腾'], ['ti', '梯'], ['tian', '天'], ['tiao', '挑'],
  ['tie', '贴'], ['ting', '厅'], ['tong', '通'], ['tou', '偷'], ['tu', '突'],
  ['tuan', '湍'], ['tui', '推'], ['tun', '吞'], ['tuo', '拖'],
  ['wa', '挖'], ['wai', '歪'], ['wan', '弯'], ['wang', '汪'], ['wei', '威'],
  ['wen', '温'], ['weng', '翁'], ['wo', '窝'], ['wu', '乌'],
  ['xi', '西'], ['xia', '瞎'], ['xian', '仙'], ['xiang', '香'], ['xiao', '消'],
  ['xie', '些'], ['xin', '心'], ['xing', '星'], ['xiong', '兄'], ['xiu', '休'],
  ['xu', '虚'], ['xuan', '宣'], ['xue', '靴'], ['xun', '勋'],
  ['ya', '丫'], ['yan', '烟'], ['yang', '央'], ['yao', '妖'], ['ye', '耶'],
  ['yi', '一'], ['yin', '音'], ['ying', '英'], ['yo', '哟'], ['yong', '拥'],
  ['you', '优'], ['yu', '迂'], ['yuan', '冤'], ['yue', '约'], ['yun', '晕'],
  ['za', '匝'], ['zai', '灾'], ['zan', '簪'], ['zang', '脏'], ['zao', '遭'],
  ['ze', '则'], ['zei', '贼'], ['zen', '怎'], ['zeng', '增'], ['zha', '扎'],
  ['zhai', '摘'], ['zhan', '沾'], ['zhang', '张'], ['zhao', '招'], ['zhe', '遮'],
  ['zhen', '真'], ['zheng', '争'], ['zhi', '知'], ['zhong', '中'], ['zhou', '周'],
  ['zhu', '猪'], ['zhua', '抓'], ['zhuai', '拽'], ['zhuan', '专'], ['zhuang', '装'],
  ['zhui', '追'], ['zhun', '准'], ['zhuo', '桌'], ['zi', '资'], ['zong', '宗'],
  ['zou', '走'], ['zu', '租'], ['zuan', '钻'], ['zui', '嘴'], ['zun', '尊'], ['zuo', '作'],
];

const ENGLISH_ARPABET = {
  hello: ['HH', 'EH1', 'L', 'OW0'],
  hey: ['HH', 'EY1'],
  hi: ['HH', 'AY1'],
  ok: ['OW1', 'K', 'EY1'],
  okay: ['OW1', 'K', 'EY1'],
  terpsi: ['T', 'ER1', 'P', 'S', 'IY0'],
  buddy: ['B', 'AH1', 'D', 'IY0'],
  muse: ['M', 'Y', 'UW1', 'Z'],
  nova: ['N', 'OW1', 'V', 'AH0'],
  lyra: ['L', 'AY1', 'R', 'AH0'],
  mochi: ['M', 'OW1', 'CH', 'IY0'],
  hitori: ['HH', 'IY0', 'T', 'AO1', 'R', 'IY0'],
  shibahu: ['SH', 'IY1', 'B', 'AA0', 'HH', 'UW0'],
  lacrimosa: ['L', 'AA0', 'K', 'R', 'IY0', 'M', 'OW1', 'S', 'AA0'],
  alice: ['AE1', 'L', 'IH0', 'S'],
  luna: ['L', 'UW1', 'N', 'AH0'],
  miku: ['M', 'IY1', 'K', 'UW0'],
  jarvis: ['JH', 'AA1', 'R', 'V', 'IH0', 'S'],
  friday: ['F', 'R', 'AY1', 'D', 'EY2'],
  wake: ['W', 'EY1', 'K'],
  up: ['AH1', 'P'],
  baby: ['B', 'EY1', 'B', 'IY0'],
  honey: ['HH', 'AH1', 'N', 'IY0'],
  girl: ['G', 'ER1', 'L'],
  boy: ['B', 'OY1'],
  ai: ['EY1', 'AY1'],
};

const TONE_MARKS = {
  a: ['a', 'ā', 'á', 'ǎ', 'à'],
  e: ['e', 'ē', 'é', 'ě', 'è'],
  i: ['i', 'ī', 'í', 'ǐ', 'ì'],
  o: ['o', 'ō', 'ó', 'ǒ', 'ò'],
  u: ['u', 'ū', 'ú', 'ǔ', 'ù'],
  v: ['u', 'ū', 'ǘ', 'ǚ', 'ǜ'],
  ü: ['u', 'ū', 'ǘ', 'ǚ', 'ǜ'],
};

const INITIALS = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w'];
const pinyinCollator = new Intl.Collator('zh-Hans-CN-u-co-pinyin');

function applyToneMark(final, tone) {
  const f = final.replace(/v/g, 'ü');
  if (!tone || tone < 1 || tone > 4) return f.replace(/ü/g, 'u');
  // Standard Pinyin tone placement: a/e first, then o in ou, else last vowel
  for (const vowel of ['a', 'e']) {
    if (f.includes(vowel)) return f.replace(vowel, TONE_MARKS[vowel][tone]);
  }
  if (f.includes('ou')) return f.replace('o', TONE_MARKS.o[tone]);
  for (let i = f.length - 1; i >= 0; i--) {
    const ch = f[i];
    if (TONE_MARKS[ch]) return `${f.slice(0, i)}${TONE_MARKS[ch][tone]}${f.slice(i + 1)}`;
  }
  return f.replace(/ü/g, 'u');
}

function hanziToBasePinyin(ch) {
  let lo = 0;
  let hi = PINYIN_ANCHORS.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cmp = pinyinCollator.compare(PINYIN_ANCHORS[mid][1], ch);
    if (cmp <= 0) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best >= 0 ? PINYIN_ANCHORS[best][0] : '';
}

function syllableToTokens(rawSyllable, tokenSet) {
  let syl = rawSyllable.toLowerCase().trim();
  if (!syl) return [];
  const digitMatch = /([1-5])$/.exec(syl);
  let tone = 0;
  if (digitMatch) {
    tone = Number(digitMatch[1]) % 5;
    syl = syl.slice(0, -1);
  }
  let initial = '';
  for (const cand of INITIALS) {
    if (syl.startsWith(cand) && syl.length > cand.length) {
      initial = cand;
      syl = syl.slice(cand.length);
      break;
    }
  }
  const tonedFinal = tone ? applyToneMark(syl, tone) : syl.replace(/v/g, 'u');
  const finalCandidates = [tonedFinal, tonedFinal.replace(/ü/g, 'u'), syl.replace(/v|ü/g, 'u')];
  const matchedFinal = finalCandidates.find((f) => tokenSet.has(f));
  if (initial && matchedFinal && tokenSet.has(initial)) return [initial, matchedFinal];
  if (!initial && matchedFinal) return [matchedFinal];
  if (tokenSet.has(rawSyllable.toLowerCase())) return [rawSyllable.toLowerCase()];
  return [];
}

function englishWordToPhones(word, tokenSet) {
  const lower = word.toLowerCase();
  if (ENGLISH_ARPABET[lower]) return ENGLISH_ARPABET[lower].filter((p) => tokenSet.has(p));
  // Try as Pinyin syllable first (e.g. "ni3", "hao3", "xiao", "bao")
  const asPinyin = syllableToTokens(lower, tokenSet);
  if (asPinyin.length > 0) return asPinyin;
  // Fallback deterministic grapheme-to-ARPAbet approximation for custom English names
  const phones = [];
  let i = 0;
  while (i < lower.length) {
    const two = lower.slice(i, i + 2);
    const map2 = {
      sh: ['SH'], ch: ['CH'], th: ['TH'], ph: ['F'], ng: ['NG'],
      ee: ['IY1'], oo: ['UW1'], ai: ['EY1'], ay: ['EY1'], ea: ['IY1'],
      ou: ['AW1'], ow: ['OW1'], er: ['ER1'], ar: ['AA1', 'R'], or: ['AO1', 'R'],
    };
    if (map2[two]) {
      phones.push(...map2[two]);
      i += 2;
      continue;
    }
    const map1 = {
      a: 'AE1', b: 'B', c: 'K', d: 'D', e: 'EH1', f: 'F', g: 'G', h: 'HH',
      i: 'IH1', j: 'JH', k: 'K', l: 'L', m: 'M', n: 'N', o: 'AA1', p: 'P',
      q: 'K', r: 'R', s: 'S', t: 'T', u: 'AH1', v: 'V', w: 'W', x: 'K',
      y: 'IY0', z: 'Z',
    };
    if (map1[lower[i]]) phones.push(map1[lower[i]]);
    i++;
  }
  return phones.filter((p) => tokenSet.has(p));
}

export function sanitizeWakeWord(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[\r\n@]+/g, '').replace(/\s+/g, ' ').slice(0, MAX_WAKE_WORD_LEN);
}

export function loadTokenSet(directory) {
  const raw = fs.readFileSync(path.join(directory, 'tokens.txt'), 'utf8');
  const set = new Set();
  for (const line of raw.split(/\r?\n/)) {
    const tok = line.trim().split(/\s+/)[0];
    if (tok) set.add(tok);
  }
  return set;
}

export function compileWakeWord(rawWord, tokenSet) {
  const word = sanitizeWakeWord(rawWord);
  if (!word) throw new Error('请填写语音唤醒词。');
  const label = word.replace(/\s+/g, '_');

  if (PRESET_LINES[word]) {
    return {
      word,
      label,
      lines: PRESET_LINES[word].map((line) => `${line} @${label}`),
      tokenCount: PRESET_LINES[word][0].split(' ').length,
    };
  }

  const tokens = [];
  // Segment into Chinese Hanzi characters and Latin/Pinyin words
  const chunks = word.match(/[\u4e00-\u9fff]|[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+[1-5]?/gu) ?? [];
  for (const chunk of chunks) {
    if (/^[\u4e00-\u9fff]$/.test(chunk)) {
      const toned = TONED_HANZI[chunk];
      const mapped = toned ? syllableToTokens(toned, tokenSet) : [];
      if (mapped.length > 0) {
        tokens.push(...mapped);
      } else {
        const base = hanziToBasePinyin(chunk);
        tokens.push(...syllableToTokens(base, tokenSet));
      }
    } else {
      tokens.push(...englishWordToPhones(chunk, tokenSet));
    }
  }

  if (word.replace(/\s+/g, '').length < 2 || tokens.length < 3) {
    throw new Error('唤醒词至少需要 2 个字或 3 个音素（如「你好星灵」「小宝」或「Hey Terpsi」）。');
  }
  if (tokens.some((tok) => !tokenSet.has(tok))) {
    throw new Error('唤醒词包含暂不支持的音素，请改用中文、拼音或常见英文词。');
  }

  return {
    word,
    label,
    lines: [`${tokens.join(' ')} @${label}`],
    tokenCount: tokens.length,
  };
}
