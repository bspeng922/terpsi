/**
 * UserBehavior — Tracks real desktop pet interactions, music/avatar preferences,
 * active hours, and LLM-extracted user feedback/habit notes.
 *
 * TOOL CONTRACT:
 *   loadBehaviorProfile(storage?) -> UserBehaviorProfile
 *   saveBehaviorProfile(profile, storage?) -> void
 *   recordBehaviorEvent(profile, type, detail?, now?) -> UserBehaviorProfile
 *   upsertHabitNote(profile, category, text, now?) -> UserBehaviorProfile
 *   removeHabitNote(profile, id) -> UserBehaviorProfile
 *   buildBehaviorSummary(profile) -> string
 *   Side effects: Pure functions except load/save/clear storage helpers.
 */

export type BehaviorEventType = 'pat' | 'poke' | 'edge' | 'drag' | 'chat' | 'music' | 'avatar';
export type HabitCategory = 'habit' | 'feedback' | 'preference';

export interface HabitNote {
  id: string;
  category: HabitCategory;
  text: string;
  updatedAt: number;
}

export interface BehaviorEventRecord {
  at: number;
  type: BehaviorEventType;
  detail?: string;
}

export interface UserBehaviorProfile {
  version: 1;
  interactions: Record<BehaviorEventType, number>;
  activePeriods: {
    morning: number;
    afternoon: number;
    evening: number;
    lateNight: number;
  };
  trackPlays: Record<string, number>;
  avatarChoices: Record<string, number>;
  recentEvents: BehaviorEventRecord[];
  habitNotes: HabitNote[];
  lastAnalysis: { summary: string; analyzedAt: number } | null;
}

export const BEHAVIOR_STORAGE_KEY = 'terpsi.behavior.v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function createEmptyBehaviorProfile(): UserBehaviorProfile {
  return {
    version: 1,
    interactions: { pat: 0, poke: 0, edge: 0, drag: 0, chat: 0, music: 0, avatar: 0 },
    activePeriods: { morning: 0, afternoon: 0, evening: 0, lateNight: 0 },
    trackPlays: {},
    avatarChoices: {},
    recentEvents: [],
    habitNotes: [],
    lastAnalysis: null,
  };
}

function getPeriod(hour: number): keyof UserBehaviorProfile['activePeriods'] {
  if (hour >= 6 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'lateNight';
}

const PERIOD_LABELS: Record<keyof UserBehaviorProfile['activePeriods'], string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  lateNight: 'Late Night',
};

export function sanitizeBehaviorProfile(raw: unknown): UserBehaviorProfile {
  const empty = createEmptyBehaviorProfile();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  const src = raw as Record<string, unknown>;

  const interactions = { ...empty.interactions };
  if (src.interactions && typeof src.interactions === 'object') {
    const map = src.interactions as Record<string, unknown>;
    for (const key of Object.keys(interactions) as BehaviorEventType[]) {
      const val = Number(map[key]);
      if (Number.isFinite(val) && val >= 0) interactions[key] = Math.floor(val);
    }
  }

  const activePeriods = { ...empty.activePeriods };
  if (src.activePeriods && typeof src.activePeriods === 'object') {
    const map = src.activePeriods as Record<string, unknown>;
    for (const key of Object.keys(activePeriods) as Array<keyof typeof activePeriods>) {
      const val = Number(map[key]);
      if (Number.isFinite(val) && val >= 0) activePeriods[key] = Math.floor(val);
    }
  }

  const sanitizeCounts = (input: unknown): Record<string, number> => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>).slice(0, 32)) {
      const num = Number(v);
      if (k.trim() && Number.isFinite(num) && num > 0) out[k.trim().slice(0, 80)] = Math.floor(num);
    }
    return out;
  };

  const recentEvents: BehaviorEventRecord[] = Array.isArray(src.recentEvents)
    ? src.recentEvents
      .filter((entry): entry is BehaviorEventRecord =>
        Boolean(entry && typeof entry === 'object' && Number.isFinite((entry as BehaviorEventRecord).at) && typeof (entry as BehaviorEventRecord).type === 'string'))
      .slice(-24)
    : [];

  const habitNotes: HabitNote[] = Array.isArray(src.habitNotes)
    ? src.habitNotes.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const item = entry as Partial<HabitNote>;
      const text = typeof item.text === 'string' ? item.text.trim().slice(0, 180) : '';
      const category: HabitCategory = item.category === 'feedback' || item.category === 'preference' ? item.category : 'habit';
      if (!text) return [];
      return [{
        id: typeof item.id === 'string' && item.id ? item.id.slice(0, 64) : text,
        category,
        text,
        updatedAt: Number.isFinite(item.updatedAt) ? Number(item.updatedAt) : Date.now(),
      }];
    }).slice(0, 24)
    : [];

  const rawAnalysis = src.lastAnalysis as Record<string, unknown> | null | undefined;
  const lastAnalysis = rawAnalysis && typeof rawAnalysis === 'object' && typeof rawAnalysis.summary === 'string' && rawAnalysis.summary.trim()
    ? {
      summary: rawAnalysis.summary.trim().slice(0, 600),
      analyzedAt: Number.isFinite(rawAnalysis.analyzedAt) ? Number(rawAnalysis.analyzedAt) : Date.now(),
    }
    : null;

  return {
    version: 1,
    interactions,
    activePeriods,
    trackPlays: sanitizeCounts(src.trackPlays),
    avatarChoices: sanitizeCounts(src.avatarChoices),
    recentEvents,
    habitNotes,
    lastAnalysis,
  };
}

export function recordBehaviorEvent(
  profile: UserBehaviorProfile,
  type: BehaviorEventType,
  detail?: string,
  now = Date.now(),
): UserBehaviorProfile {
  const hour = new Date(now).getHours();
  const period = getPeriod(hour);
  const cleanDetail = detail?.trim().slice(0, 80);

  const trackPlays = { ...profile.trackPlays };
  if (type === 'music' && cleanDetail) {
    trackPlays[cleanDetail] = (trackPlays[cleanDetail] ?? 0) + 1;
  }

  const avatarChoices = { ...profile.avatarChoices };
  if (type === 'avatar' && cleanDetail) {
    avatarChoices[cleanDetail] = (avatarChoices[cleanDetail] ?? 0) + 1;
  }

  return {
    ...profile,
    interactions: {
      ...profile.interactions,
      [type]: (profile.interactions[type] ?? 0) + 1,
    },
    activePeriods: {
      ...profile.activePeriods,
      [period]: profile.activePeriods[period] + 1,
    },
    trackPlays,
    avatarChoices,
    recentEvents: [...profile.recentEvents, { at: now, type, ...(cleanDetail ? { detail: cleanDetail } : {}) }].slice(-24),
  };
}

export function upsertHabitNote(
  profile: UserBehaviorProfile,
  category: HabitCategory,
  rawText: string,
  now = Date.now(),
): UserBehaviorProfile {
  const text = rawText.trim().slice(0, 180);
  if (!text) return profile;
  const existing = profile.habitNotes.find((n) => n.text === text);
  const rest = profile.habitNotes.filter((n) => n.text !== text);
  const nextNote: HabitNote = {
    id: existing?.id ?? `note_${now}_${Math.random().toString(36).slice(2, 7)}`,
    category,
    text,
    updatedAt: now,
  };
  return {
    ...profile,
    habitNotes: [nextNote, ...rest].slice(0, 24),
  };
}

export function removeHabitNote(profile: UserBehaviorProfile, id: string): UserBehaviorProfile {
  return {
    ...profile,
    habitNotes: profile.habitNotes.filter((note) => note.id !== id),
  };
}

export function topEntry(map: Record<string, number>): string | null {
  let bestKey: string | null = null;
  let bestVal = 0;
  for (const [k, v] of Object.entries(map)) {
    if (v > bestVal) {
      bestVal = v;
      bestKey = k;
    }
  }
  return bestKey;
}

export function buildBehaviorSummary(profile: UserBehaviorProfile): string {
  const { interactions, activePeriods, trackPlays, avatarChoices, habitNotes } = profile;
  const total = Object.values(interactions).reduce((sum, n) => sum + n, 0);
  const topPeriodKey = topEntry(activePeriods) as keyof UserBehaviorProfile['activePeriods'] | null;
  const topTrack = topEntry(trackPlays);
  const topAvatar = topEntry(avatarChoices);

  const parts = [
    `Interactions (total ${total}): pat ${interactions.pat}, poke ${interactions.poke}, edge ${interactions.edge}, drag ${interactions.drag}, chat ${interactions.chat}, music ${interactions.music}`,
  ];
  if (topPeriodKey) parts.push(`Most active period: ${PERIOD_LABELS[topPeriodKey]}`);
  if (topTrack) parts.push(`Favorite track: ${topTrack}`);
  if (topAvatar) parts.push(`Favorite avatar: ${topAvatar}`);
  if (habitNotes.length > 0) {
    parts.push(`Recorded habits & feedback: ${habitNotes.slice(0, 8).map((n) => `[${n.category}] ${n.text}`).join('; ')}`);
  }
  return parts.join(' | ');
}

function getStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function loadBehaviorProfile(storage: StorageLike | undefined = getStorage()): UserBehaviorProfile {
  if (!storage) return createEmptyBehaviorProfile();
  try {
    const raw = storage.getItem(BEHAVIOR_STORAGE_KEY);
    if (!raw) return createEmptyBehaviorProfile();
    return sanitizeBehaviorProfile(JSON.parse(raw));
  } catch {
    return createEmptyBehaviorProfile();
  }
}

export function saveBehaviorProfile(
  profile: UserBehaviorProfile,
  storage: StorageLike | undefined = getStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(BEHAVIOR_STORAGE_KEY, JSON.stringify(sanitizeBehaviorProfile(profile)));
  } catch {
    // ignore storage quota errors
  }
}
