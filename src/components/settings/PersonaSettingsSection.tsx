/**
 * PersonaSettingsSection — Configures pet name, preset personality, and OpenClaw/Hermes-style SOUL.md.
 *
 * CALLING SPEC:
 *   <PersonaSettingsSection
 *     petName={string}
 *     persona={PersonaId}
 *     personaDescription={string}
 *     onPetNameChange={(name: string) => void}
 *     onPersonaChange={(persona: PersonaId, nextSoul?: string) => void}
 *     onPersonaDescriptionChange={(desc: string) => void}
 *   />
 *   Side effects: Supports local .md import/export via file input / Blob download.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Download, RotateCcw, Sparkles, Upload } from 'lucide-react';
import {
  PERSONA_PRESETS,
  countPersonaChatterLines,
  getPersonaPreset,
  isDefaultSoulTemplate,
  renderSoulTemplate,
} from '../../engine/chatter';
import { useI18n } from '../../i18n';
import type { PersonaId } from '../../types/terpsi';
import { WakeVoiceCard, type WakeVoiceCardProps } from '../WakeVoiceCard';

interface PersonaSettingsSectionProps {
  petName: string;
  persona: PersonaId;
  personaDescription: string;
  wakeVoice: WakeVoiceCardProps;
  onPetNameChange: (name: string) => void;
  onPersonaChange: (persona: PersonaId, nextDescription?: string) => void;
  onPersonaDescriptionChange: (description: string) => void;
}

export function PersonaSettingsSection({
  petName,
  persona,
  personaDescription,
  wakeVoice,
  onPetNameChange,
  onPersonaChange,
  onPersonaDescriptionChange,
}: PersonaSettingsSectionProps) {
  const { locale, t, localizePersona } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const [nameDraft, setNameDraft] = useState(petName);
  const [savedName, setSavedName] = useState('');
  useEffect(() => { setNameDraft(petName); }, [petName]);

  const activePreset = getPersonaPreset(persona);
  const activePersonaText = localizePersona(activePreset.id, {
    label: activePreset.label,
    tagline: activePreset.tagline,
    description: activePreset.defaultDescription,
  });
  const currentTemplate = useMemo(() => renderSoulTemplate(persona, petName, locale), [locale, persona, petName]);
  const effectiveSoul = isDefaultSoulTemplate(personaDescription, persona, petName)
    ? currentTemplate
    : personaDescription;

  const lineCounts = useMemo(
    () => Object.fromEntries(PERSONA_PRESETS.map((preset) => [preset.id, countPersonaChatterLines(preset.id)])),
    [],
  );

  const handleSelectPreset = (nextId: PersonaId) => {
    const isDefaultOrEmpty = isDefaultSoulTemplate(personaDescription, persona, petName);
    onPersonaChange(nextId, isDefaultOrEmpty ? renderSoulTemplate(nextId, petName, locale) : undefined);
  };

  const handleSaveName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      nameInputRef.current?.setCustomValidity(t('Please enter a name.'));
      nameInputRef.current?.reportValidity();
      return;
    }
    setNameDraft(trimmed);
    onPetNameChange(trimmed);
    setSavedName(trimmed);
  };

  const handleImportSoul = async (file: File) => {
    const text = (await file.text()).trim().slice(0, 2500);
    if (text) onPersonaDescriptionChange(text);
  };

  const handleExportSoul = () => {
    const targetDoc = nameInputRef.current?.ownerDocument ?? document;
    const blob = new Blob([`${effectiveSoul.trim()}\n`], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = targetDoc.createElement('a');
    anchor.href = url;
    anchor.download = `${(petName.trim() || 'terpsi').replace(/[\\/:*?"<>|]/g, '_')}.SOUL.md`;
    targetDoc.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="settings-stack">
      <section className="settings-section">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-heading" id="companion-name-heading"><Sparkles size={15} aria-hidden="true" /> {t('Name Your Companion')}</h2>
            <p className="settings-note">{t('I will use this name in chats, greetings, and reminders.')}</p>
          </div>
          <span className="settings-badge settings-badge-gold">
            {t('{count} tailored chatter lines', { count: lineCounts[persona]?.toLocaleString(locale) ?? 0 })}
          </span>
        </div>

        <div className="settings-grid-2">
          <form className="settings-field" aria-labelledby="companion-name-heading" onSubmit={handleSaveName}>
            <label htmlFor="terpsi-pet-name">{t('Companion Name')}</label>
            <div className="settings-inline-input">
              <input
                ref={nameInputRef}
                id="terpsi-pet-name"
                name="companion-name"
                type="text"
                required
                maxLength={32}
                value={nameDraft}
                placeholder={t('e.g. Stella, Sora, Muse')}
                autoComplete="off"
                onChange={(event) => {
                  event.currentTarget.setCustomValidity('');
                  setNameDraft(event.currentTarget.value);
                  setSavedName('');
                }}
              />
              <button type="submit" className="desktop-primary">{t('Save')}</button>
            </div>
            {savedName && savedName === petName && (
              <span className="settings-note text-[#1c7d47]" role="status">
                {t('Got it! Call me "{name}" from now on.', { name: petName })}
              </span>
            )}
          </form>
          <div className="settings-field min-w-0">
            <label>{t('Active Persona')}</label>
            <div className="settings-pill-display" title={`${activePersonaText.label} · ${activePersonaText.tagline}`}>
              <span className="settings-swatch shrink-0" style={{ backgroundColor: activePreset.swatch }} aria-hidden="true" />
              <span className="font-semibold text-[var(--glass-text)] whitespace-nowrap shrink-0">{activePersonaText.label}</span>
              <span className="text-[var(--glass-muted)] min-w-0 truncate">· {activePersonaText.tagline}</span>
            </div>
          </div>
        </div>
      </section>

      <WakeVoiceCard {...wakeVoice} petName={petName} />

      <section className="settings-section">
        <h2 className="settings-heading"><Sparkles size={15} aria-hidden="true" /> {t('Personality Presets')}</h2>
        <p className="settings-note">
          {t('Each preset includes 1,000+ head-pat, poke, screen-edge, and daily care lines.')}
        </p>

        <div className="persona-grid">
          {PERSONA_PRESETS.map((preset) => {
            const active = persona === preset.id;
            const loc = localizePersona(preset.id, {
              label: preset.label,
              tagline: preset.tagline,
              description: preset.defaultDescription,
            });
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectPreset(preset.id)}
                className="persona-card"
              >
                <div className="persona-card-top">
                  <span className="settings-swatch" style={{ backgroundColor: preset.swatch }} aria-hidden="true" />
                  <span className="persona-card-title">{loc.label}</span>
                  <span className="persona-card-count">{lineCounts[preset.id]}+</span>
                </div>
                <p className="persona-card-desc">{loc.description}</p>
              </button>
            );
          })}
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-heading"><Sparkles size={15} aria-hidden="true" /> {t('SOUL.md Character Prompt')}</h2>
            <p className="settings-note">
              {t('Define core traits, speech style, and boundaries here—injected live into the chat system prompt.')}
            </p>
          </div>
          <div className="settings-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.txt"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleImportSoul(file);
                event.target.value = '';
              }}
            />
            <button
              type="button"
              className="desktop-secondary desktop-compact-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={13} aria-hidden="true" /> {t('Import .md')}
            </button>
            <button
              type="button"
              className="desktop-secondary desktop-compact-btn"
              onClick={handleExportSoul}
            >
              <Download size={13} aria-hidden="true" /> {t('Export SOUL.md')}
            </button>
            <button
              type="button"
              className="desktop-secondary desktop-compact-btn"
              onClick={() => onPersonaDescriptionChange(currentTemplate)}
            >
              <RotateCcw size={13} aria-hidden="true" /> {t('Load Template')}
            </button>
          </div>
        </div>

        <div className="settings-field">
          <label htmlFor="terpsi-soul-editor" className="sr-only">{t('SOUL.md Character Prompt')}</label>
          <textarea
            id="terpsi-soul-editor"
            rows={10}
            maxLength={2500}
            value={effectiveSoul}
            onChange={(event) => onPersonaDescriptionChange(event.target.value)}
            placeholder={t('Write personality background, speaking style, boundaries, and companionship habits…')}
            className="soul-editor font-mono-tabular terpsi-scroll"
          />
          <div className="settings-field-footer">
            <span className="settings-note">{t('Supports Markdown; auto-saved and active on your next chat.')}</span>
            <span className="settings-note font-mono-tabular">{effectiveSoul.length} / 2500</span>
          </div>
        </div>
      </section>

    </div>
  );
}
