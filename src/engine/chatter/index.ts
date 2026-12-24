/**
 * ChatterIndex — Registry and unified entry point for Terpsi personality chatter.
 *
 * CALLING SPEC:
 *   pickChatterLine(persona, category, petName?) -> string
 *   getChatterLines(persona, category) -> readonly string[]
 *   countPersonaChatterLines(persona) -> number (guaranteed >= 1,000 per persona)
 *   Re-exports PERSONA_PRESETS, getPersonaPreset, buildPersonaSystemPrompt.
 *   Side effects: pickChatterLine advances per-(persona, category) anti-repeat shuffle bags.
 */
import type { PersonaId } from '../../types/terpsi';
import type { ChatterLine } from '../../desktop';
import { getAppLocale } from '../../i18n';
import { countPoolLines, createCategoryPicker, expandCategory, expandPersonaPool } from './bankBuilder';
import { getLocalizedChatterLines } from './localizedChatter';
import { ASSISTANT_POOL } from './poolsAssistant';
import { CHILL_POOL } from './poolsChill';
import { CUSTOM_POOL } from './poolsCustom';
import { ENERGETIC_POOL } from './poolsEnergetic';
import { MUSE_POOL } from './poolsMuse';
import { TSUNDERE_POOL } from './poolsTsundere';
import type { ChatterCategory, PersonaPoolSpec } from './types';

export { CHATTER_CATEGORIES, formatChatterLine } from './bankBuilder';
export { PERSONA_PRESETS, buildPersonaSystemPrompt, getPersonaPreset, isDefaultSoulTemplate, renderSoulTemplate } from './personas';
export type { ChatterCategory, PersonaPreset } from './types';

const POOL_SPECS: Record<PersonaId, PersonaPoolSpec> = {
  muse: MUSE_POOL,
  assistant: ASSISTANT_POOL,
  tsundere: TSUNDERE_POOL,
  energetic: ENERGETIC_POOL,
  chill: CHILL_POOL,
  custom: CUSTOM_POOL,
};

// Only expand the categories the user has encountered. The handbook needs
// counts for every persona, but retaining all the generated strings is costly.
const linesBySpec = new Map<PersonaPoolSpec[ChatterCategory], string[]>();
const counts = new Map<PersonaId, number>();
const pickFromBag = createCategoryPicker();

function personaKey(persona: PersonaId): PersonaId {
  return Object.hasOwn(POOL_SPECS, persona) ? persona : 'muse';
}

export function getChatterLines(persona: PersonaId, category: ChatterCategory): readonly string[] {
  const spec = POOL_SPECS[personaKey(persona)][category];
  let lines = linesBySpec.get(spec);
  if (!lines) {
    lines = expandCategory(spec);
    linesBySpec.set(spec, lines);
  }
  return lines;
}

export function countPersonaChatterLines(persona: PersonaId): number {
  const key = personaKey(persona);
  let count = counts.get(key);
  if (count === undefined) {
    count = countPoolLines(expandPersonaPool(POOL_SPECS[key]));
    counts.set(key, count);
  }
  return count;
}

export function pickChatterLine(
  persona: PersonaId,
  category: ChatterCategory,
  petName?: string,
  rng?: () => number,
): string {
  const locale = getAppLocale();
  if (locale !== 'zh-CN') {
    const localized = getLocalizedChatterLines(locale, category);
    return pickFromBag(`${locale}:${category}`, localized, petName, rng);
  }
  const key = personaKey(persona);
  const lines = getChatterLines(key, category);
  return pickFromBag(`${key}:${category}`, lines, petName, rng);
}

export const CHATTER_SCENE_LABELS: Record<ChatterCategory, string> = {
  pat_head: 'Head Pat',
  poke: 'Poke',
  edge: 'Near Screen Edge',
  drag_start: 'Drag Start',
  drag_end: 'Drop Avatar',
  idle: 'Idle',
};

export function createChatterPicker(entries: readonly ChatterLine[]) {
  const pools = new Map<string, string[]>();
  for (const { persona, category, text } of entries) {
    const key = `${persona}:${category}`;
    const pool = pools.get(key) ?? [];
    pool.push(text);
    pools.set(key, pool);
  }
  const pick = createCategoryPicker();
  const justCustomized = new Set<string>();
  return (persona: PersonaId, category: ChatterCategory, name: string) => {
    const key = `${persona}:${category}`;
    const pool = pools.get(key);
    if (pool?.length && !(pool.length === 1 && justCustomized.has(key))) {
      justCustomized.add(key);
      return pick(key, pool, name);
    }
    justCustomized.delete(key);
    return pickChatterLine(persona, category, name);
  };
}
