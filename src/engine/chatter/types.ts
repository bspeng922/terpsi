/**
 * ChatterTypes — Shared types and contracts for personality presets and chatter pools.
 *
 * CALLING SPEC:
 *   import type { ChatterCategory, ChatterPoolSpec, PersonaPreset } from './types';
 *   - Pure type declarations; zero runtime side effects.
 */
import type { ActionType, EmotionType, PersonaId } from '../../types/terpsi';

export type ChatterCategory = 'pat_head' | 'poke' | 'edge' | 'drag_start' | 'drag_end' | 'idle';

export interface ChatterBlueprint {
  prefixes: readonly string[];
  middles: readonly string[];
  suffixes: readonly string[];
}

export interface CategoryPoolSpec {
  curated: readonly string[];
  blueprints: readonly ChatterBlueprint[];
}

export type PersonaPoolSpec = Record<ChatterCategory, CategoryPoolSpec>;

export interface PersonaPreset {
  id: PersonaId;
  label: string;
  tagline: string;
  defaultDescription: string;
  defaultSoul: string;
  systemPromptBase: string;
  swatch: string;
  defaultEmotion: EmotionType;
  edgeEmotion: EmotionType;
  edgeAction: ActionType;
}
