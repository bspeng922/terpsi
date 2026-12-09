/**
 * BankBuilder — Deterministic expansion and anti-repeat selection over chatter pools.
 *
 * TOOL CONTRACT:
 *   expandCategory(spec) -> string[] (deduplicated, trimmed lines)
 *   expandPersonaPool(pool) -> Record<ChatterCategory, string[]>
 *   countPoolLines(expanded) -> number (total unique lines across all categories)
 *   createShufflePicker(expanded) -> (category, petName) => string
 *   Side effects: expand* functions are pure; shuffle picker tracks recent indices in its closure.
 */
import type { CategoryPoolSpec, ChatterCategory, PersonaPoolSpec } from './types';

export const CHATTER_CATEGORIES: readonly ChatterCategory[] = [
  'pat_head',
  'poke',
  'edge',
  'drag_start',
  'drag_end',
  'idle',
];

export function expandCategory(spec: CategoryPoolSpec): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const pushUnique = (raw: string) => {
    const line = raw.trim();
    if (!line || seen.has(line)) return;
    seen.add(line);
    out.push(line);
  };

  for (const line of spec.curated) pushUnique(line);

  for (const bp of spec.blueprints) {
    for (const prefix of bp.prefixes) {
      for (const middle of bp.middles) {
        for (const suffix of bp.suffixes) {
          pushUnique(`${prefix}${middle}${suffix}`);
        }
      }
    }
  }

  return out;
}

export function expandPersonaPool(pool: PersonaPoolSpec): Record<ChatterCategory, string[]> {
  return {
    pat_head: expandCategory(pool.pat_head),
    poke: expandCategory(pool.poke),
    edge: expandCategory(pool.edge),
    drag_start: expandCategory(pool.drag_start),
    drag_end: expandCategory(pool.drag_end),
    idle: expandCategory(pool.idle),
  };
}

export function countPoolLines(expanded: Record<ChatterCategory, string[]>): number {
  const unique = new Set<string>();
  for (const cat of CHATTER_CATEGORIES) {
    for (const line of expanded[cat]) unique.add(line);
  }
  return unique.size;
}

export function formatChatterLine(template: string, petName?: string): string {
  const name = typeof petName === 'string' && petName.trim() ? petName.trim().slice(0, 32) : 'Terpsi';
  return template.replace(/\{\{petName\}\}|\{name\}/gu, () => name);
}

/**
 * Stateful anti-repeat bag per category: shuffles indices using Fisher-Yates so
 * consecutive interactions always yield fresh lines until the entire category is visited.
 */
export function createCategoryPicker() {
  const bags = new Map<string, number[]>();
  const lastPicked = new Map<string, number>();

  return function pick(
    cacheKey: string,
    lines: readonly string[],
    petName?: string,
    rng: () => number = Math.random,
  ): string {
    if (lines.length === 0) return `${petName?.trim() || 'Terpsi'} 在这儿呢！`;
    if (lines.length === 1) return formatChatterLine(lines[0], petName);

    let bag = bags.get(cacheKey);
    if (!bag || bag.length === 0) {
      bag = Array.from({ length: lines.length }, (_, idx) => idx);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      // Prevent back-to-back repeat across bag refills
      const prev = lastPicked.get(cacheKey);
      if (prev !== undefined && bag[bag.length - 1] === prev && bag.length > 1) {
        [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      }
      bags.set(cacheKey, bag);
    }

    const index = bag.pop()!;
    lastPicked.set(cacheKey, index);
    return formatChatterLine(lines[index], petName);
  };
}
