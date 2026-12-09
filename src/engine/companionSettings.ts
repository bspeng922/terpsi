import { localizePersona, translateText } from '../i18n';
import { isDefaultSoulTemplate, PERSONA_PRESETS, renderSoulTemplate } from './chatter/personas';
import { MAX_PET_SCALE, MIN_PET_SCALE, type Preferences } from '../state/preferences';

export type CompanionSettingsPatch = Partial<Pick<Preferences,
  'petName' | 'persona' | 'petScale' | 'quietCompanion' | 'roamEnabled' | 'autoSpeakReplies' | 'showVisualizer'>>;

const SWITCHES = {
  quiet_companion: ['quietCompanion', 'Quiet Companion'],
  roam_enabled: ['roamEnabled', 'Desktop Roaming'],
  auto_speak: ['autoSpeakReplies', 'Auto-Speak Replies'],
  audio_glow: ['showVisualizer', 'Audio Glow'],
} as const;

export function readCompanionSettings(args: Record<string, unknown>) {
  const patch: CompanionSettingsPatch = {};
  const changes: string[] = [];
  for (const [field, value] of Object.entries(args)) {
    if (field === 'name' && typeof value === 'string') {
      const name = value.trim();
      if (!name || name.length > 32 || /[\r\n]/u.test(name)) throw new Error(translateText('Name must be 1 to 32 characters on a single line.'));
      patch.petName = name;
      changes.push(translateText('renamed to "{name}"', { name }));
    } else if (field === 'persona') {
      const preset = PERSONA_PRESETS.find(({ id }) => id === value);
      if (!preset) throw new Error(translateText('Please choose a valid persona.'));
      patch.persona = preset.id;
      const loc = localizePersona(preset.id, { label: preset.label, tagline: preset.tagline, description: '' });
      changes.push(translateText('persona set to "{label}"', { label: loc.label }));
    } else if (field === 'scale' && typeof value === 'number' && value >= MIN_PET_SCALE && value <= MAX_PET_SCALE) {
      patch.petScale = Math.round(value * 100) / 100;
      changes.push(translateText('size set to {percent}%', { percent: Math.round(value * 100) }));
    } else if (Object.hasOwn(SWITCHES, field) && typeof value === 'boolean') {
      const [key, label] = SWITCHES[field as keyof typeof SWITCHES];
      patch[key] = value;
      changes.push(value
        ? translateText('enabled {label}', { label: translateText(label) })
        : translateText('disabled {label}', { label: translateText(label) }));
    } else {
      throw new Error(translateText('Received an invalid or unsupported setting.'));
    }
  }
  if (!changes.length) throw new Error(translateText('Please specify at least one setting to update.'));
  return { patch, summary: changes.join(', ') };
}

export function applyCompanionSettings(current: Preferences, patch: CompanionSettingsPatch): Partial<Preferences> {
  const name = patch.petName ?? current.petName;
  const persona = patch.persona ?? current.persona;
  if (name === current.petName && persona === current.persona) return patch;
  const usesTemplate = isDefaultSoulTemplate(current.personaDescription, current.persona, current.petName);
  return usesTemplate ? { ...patch, personaDescription: renderSoulTemplate(persona, name) } : patch;
}
