/**
 * SpecialDays — Detects holidays, Chinese traditional festivals, custom anniversaries,
 * and special caring occasions (weekend / Monday boost / late-night comfort).
 *
 * CALLING SPEC:
 *   detectSpecialOccasion(date: Date, customDates?: SpecialDateItem[]) -> SpecialOccasion | null
 *   getLocalGreetingFallback(occasion: SpecialOccasion, petName?: string) -> string
 *   wasGreetingSentToday(occasionId: string, date?: Date, storage?) -> boolean
 *   markGreetingSentToday(occasionId: string, date?: Date, storage?) -> void
 *   Side effects: Only localStorage reads/writes in wasGreetingSentToday / markGreetingSentToday.
 */
import { getAppLocale, translateText } from '../i18n';
import type { SpecialDateItem } from '../types/terpsi';

export interface SpecialOccasion {
  id: string;
  name: string;
  type: 'holiday' | 'custom' | 'care';
  dateLabel: string;
  isComfort: boolean;
  fallbackGreeting: string;
}

const FIXED_HOLIDAYS: Record<string, { id: string; name: string; isComfort: boolean; greeting: string }> = {
  '01-01': { id: 'new_year', name: "New Year's Day", isComfort: false, greeting: 'Happy New Year! {name} will keep cheering you on from your desktop all year long!' },
  '02-14': { id: 'valentine', name: "Valentine's Day", isComfort: true, greeting: "Happy Valentine's Day! No matter how today goes, {name} is always in your corner!" },
  '03-08': { id: 'womens_day', name: "Women's Day", isComfort: false, greeting: "Happy Women's Day! Wishing you a bright, warm, and wonderful day!" },
  '04-01': { id: 'april_fools', name: "April Fools' Day", isComfort: false, greeting: "Happy April Fools' Day! Here is one secret that is 100% real: having you here is the best!" },
  '05-01': { id: 'labor_day', name: 'Labor Day', isComfort: true, greeting: 'Happy Labor Day! You work hard—give yourself permission to truly unwind today!' },
  '05-04': { id: 'youth_day', name: 'Youth Day', isComfort: false, greeting: 'May you always keep that spark in your eyes and energy in your step!' },
  '06-01': { id: 'childrens_day', name: "Children's Day", isComfort: false, greeting: "Happy Children's Day! No matter your age, you can always stay playful with {name}!" },
  '09-10': { id: 'teachers_day', name: "Teachers' Day", isComfort: false, greeting: 'Warm autumn wishes and appreciation to everyone who teaches and guides others!' },
  '10-01': { id: 'national_day', name: 'National Day', isComfort: false, greeting: 'Happy National Day! Hope you eat well, rest well, and recharge!' },
  '10-24': { id: 'programmer_day', name: "Programmers' Day", isComfort: true, greeting: "Happy 1024 Programmers' Day! May your builds stay green, bugs stay away, and sleep come early!" },
  '11-11': { id: 'singles_day', name: 'Singles Day', isComfort: true, greeting: 'Treat yourself mindfully today—{name} is right here to keep your day lively and warm!' },
  '12-07': { id: 'daxue_solar', name: 'Major Snow', isComfort: true, greeting: 'Major Snow is here! Stay cozy, layer up, and enjoy something warm to drink.' },
  '12-21': { id: 'winter_solstice', name: 'Winter Solstice', isComfort: true, greeting: 'Happy Winter Solstice! Grab a warm bowl of comfort food and chase the chill away.' },
  '12-22': { id: 'winter_solstice', name: 'Winter Solstice', isComfort: true, greeting: 'Happy Winter Solstice! Grab a warm bowl of comfort food and chase the chill away.' },
  '12-24': { id: 'christmas_eve', name: 'Christmas Eve', isComfort: true, greeting: 'Happy Christmas Eve! Wishing you a peaceful night and sweet dreams.' },
  '12-25': { id: 'christmas', name: 'Christmas', isComfort: false, greeting: 'Merry Christmas! Sending you a lucky holiday star right on your desktop!' },
  '12-31': { id: 'new_years_eve', name: "New Year's Eve", isComfort: true, greeting: "We made it to the end of the year together! Thank you for all your hard work—here's to a bright new year!" },
};

const LUNAR_SPECS: Record<string, { id: string; name: string; greeting: string }> = {
  chuxi: { id: 'chuxi', name: "Lunar New Year's Eve", greeting: "Happy Lunar New Year's Eve! Let the year's fatigue fade away and enjoy a warm reunion!" },
  spring_festival: { id: 'spring_festival', name: 'Lunar New Year', greeting: 'Happy Lunar New Year! Wishing you joy, health, and good fortune—{name} is celebrating with you!' },
  lantern: { id: 'lantern', name: 'Lantern Festival', greeting: 'Happy Lantern Festival! Wishing you bright lights and sweet moments tonight!' },
  dragon_boat: { id: 'dragon_boat', name: 'Dragon Boat Festival', greeting: 'Happy Dragon Boat Festival! Take a breather and enjoy a peaceful, refreshing day.' },
  qixi: { id: 'qixi', name: 'Qixi Festival', greeting: 'Happy Qixi Festival! {name} is lighting up a starry sky right here on your screen for you!' },
  mid_autumn: { id: 'mid_autumn', name: 'Mid-Autumn Festival', greeting: 'Happy Mid-Autumn Festival! Look up at the full moon and remember to rest well tonight!' },
};

// Exact lunar/traditional festival calendar dates (2025-2030)
const LUNAR_DATES: Record<string, keyof typeof LUNAR_SPECS> = {
  '2025-01-28': 'chuxi', '2025-01-29': 'spring_festival', '2025-02-12': 'lantern',
  '2025-05-31': 'dragon_boat', '2025-08-29': 'qixi', '2025-10-06': 'mid_autumn',
  '2026-02-16': 'chuxi', '2026-02-17': 'spring_festival', '2026-03-03': 'lantern',
  '2026-06-19': 'dragon_boat', '2026-08-19': 'qixi', '2026-09-25': 'mid_autumn',
  '2027-02-05': 'chuxi', '2027-02-06': 'spring_festival', '2027-02-20': 'lantern',
  '2027-06-09': 'dragon_boat', '2027-08-08': 'qixi', '2027-09-15': 'mid_autumn',
  '2028-01-25': 'chuxi', '2028-01-26': 'spring_festival', '2028-02-09': 'lantern',
  '2028-05-28': 'dragon_boat', '2028-08-26': 'qixi', '2028-10-03': 'mid_autumn',
  '2029-02-12': 'chuxi', '2029-02-13': 'spring_festival', '2029-02-27': 'lantern',
  '2029-06-16': 'dragon_boat', '2029-08-16': 'qixi', '2029-09-22': 'mid_autumn',
  '2030-02-02': 'chuxi', '2030-02-03': 'spring_festival', '2030-02-17': 'lantern',
  '2030-06-05': 'dragon_boat', '2030-08-05': 'qixi', '2030-09-12': 'mid_autumn',
};

const SENT_STORAGE_KEY = 'terpsi.specialGreeting.v1';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function detectSpecialOccasion(
  date: Date = new Date(),
  customDates: readonly SpecialDateItem[] = [],
): SpecialOccasion | null {
  const fullKey = formatDateKey(date);
  const mmdd = `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  const dateLabel = new Intl.DateTimeFormat(getAppLocale(), { year: 'numeric', month: 'short', day: 'numeric' }).format(date);

  const customMatch = customDates.find((item) => item.monthDay === mmdd);
  if (customMatch) {
    return {
      id: `custom_${customMatch.id}`,
      name: customMatch.title,
      type: 'custom',
      dateLabel,
      isComfort: false,
      fallbackGreeting: translateText('Today is your special day "{title}"! {name} wishes you joy and warmth every single day!', { title: customMatch.title }),
    };
  }

  const lunarKey = LUNAR_DATES[fullKey];
  if (lunarKey) {
    const lunar = LUNAR_SPECS[lunarKey];
    return {
      id: lunar.id,
      name: translateText(lunar.name),
      type: 'holiday',
      dateLabel,
      isComfort: false,
      fallbackGreeting: translateText(lunar.greeting),
    };
  }

  const fixed = FIXED_HOLIDAYS[mmdd];
  if (fixed) {
    return {
      id: fixed.id,
      name: translateText(fixed.name),
      type: 'holiday',
      dateLabel,
      isComfort: fixed.isComfort,
      fallbackGreeting: translateText(fixed.greeting),
    };
  }

  const hour = date.getHours();
  const day = date.getDay();

  if (hour >= 23 || hour < 5) {
    return {
      id: 'late_night_care',
      name: translateText('Late-Night Comfort'),
      type: 'care',
      dateLabel,
      isComfort: true,
      fallbackGreeting: translateText('It is getting late—thank you for working so hard. Even important things can wait until tomorrow; get some rest soon, {name} is right here with you.'),
    };
  }

  if (day === 1 && hour >= 7 && hour < 12) {
    return {
      id: 'monday_boost',
      name: translateText('Monday Boost'),
      type: 'care',
      dateLabel,
      isComfort: true,
      fallbackGreeting: translateText('A fresh week begins! Do not wind yourself too tight—grab a warm drink and take it at your own steady pace.'),
    };
  }

  if (day === 5 && hour >= 16) {
    return {
      id: 'friday_cheer',
      name: translateText('Friday Cheer'),
      type: 'care',
      dateLabel,
      isComfort: false,
      fallbackGreeting: translateText('You made it to Friday evening! Wrap up this last stretch and enjoy a relaxing weekend!'),
    };
  }

  if (day === 0 || day === 6) {
    return {
      id: 'weekend_relax',
      name: translateText('Weekend Check-in'),
      type: 'care',
      dateLabel,
      isComfort: true,
      fallbackGreeting: translateText('Happy weekend! If you are working, remember to take breaks; if you are resting, enjoy your cozy free time!'),
    };
  }

  return null;
}

export function getLocalGreetingFallback(occasion: SpecialOccasion, petName?: string): string {
  const name = petName?.trim() || 'Terpsi';
  return occasion.fallbackGreeting.replaceAll('{name}', () => name);
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function getStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function readSentSet(date: Date, storage: StorageLike): Set<string> {
  const dateKey = formatDateKey(date);
  const raw = storage.getItem(SENT_STORAGE_KEY);
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.date === dateKey && Array.isArray(parsed.ids)) {
      return new Set(parsed.ids.filter((id: unknown): id is string => typeof id === 'string'));
    }
  } catch {
    if (raw.startsWith(`${dateKey}:`)) return new Set([raw.slice(dateKey.length + 1)]);
  }
  return new Set();
}

export function wasGreetingSentToday(
  occasionId: string,
  date: Date = new Date(),
  storage: StorageLike | undefined = getStorage(),
): boolean {
  if (!storage) return false;
  try {
    return readSentSet(date, storage).has(occasionId);
  } catch {
    return false;
  }
}

export function markGreetingSentToday(
  occasionId: string,
  date: Date = new Date(),
  storage: StorageLike | undefined = getStorage(),
): void {
  if (!storage) return;
  try {
    const sent = readSentSet(date, storage);
    sent.add(occasionId);
    storage.setItem(SENT_STORAGE_KEY, JSON.stringify({ date: formatDateKey(date), ids: [...sent] }));
  } catch {
    // ignore storage errors
  }
}
