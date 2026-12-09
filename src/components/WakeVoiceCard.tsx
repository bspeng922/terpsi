/**
 * WakeVoiceCard — Local offline voice wake-word settings card supporting built-in presets
 * and user-defined custom Chinese/Pinyin/English wake words.
 *
 * CALLING SPEC:
 *   <WakeVoiceCard
 *     voiceWakeEnabled voiceWakeWord voiceWakeMode listening error configured onChange
 *     petName?
 *   />
 *   Side effects: Updates voiceWake preferences via onChange.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Mic } from 'lucide-react';
import { useI18n } from '../i18n';
import type { Preferences } from '../state/preferences';
import { ToggleSwitchRow } from './settings/AppearanceSettingsSection';
import { StyledSelect } from './settings/StyledSelect';

type WakePreferences = Pick<Preferences, 'voiceWakeEnabled' | 'voiceWakeWord' | 'voiceWakeMode'>;

export interface WakeVoiceCardProps extends WakePreferences {
  listening: boolean;
  error: string;
  configured: boolean;
  petName?: string;
  onChange: (change: Partial<WakePreferences>) => void;
}

export function WakeVoiceCard({
  voiceWakeEnabled, voiceWakeWord, voiceWakeMode, listening, error, configured, petName, onChange,
}: WakeVoiceCardProps) {
  const { locale, t } = useI18n();
  const [wordDraft, setWordDraft] = useState(voiceWakeWord);
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    setWordDraft(voiceWakeWord);
  }, [voiceWakeWord]);

  const presets = useMemo(() => {
    const cleanName = (petName ?? '').trim().replace(/[\r\n@]+/g, '');
    const list = locale === 'zh-CN' ? ['你好搭子', '嗨搭子'] : ['Hey Terpsi'];
    if (cleanName && cleanName.length <= 12) {
      const candidate = /^[\x20-\x7e]+$/.test(cleanName) ? `Hey ${cleanName}` : `你好${cleanName}`;
      if (!list.includes(candidate)) list.push(candidate);
    }
    if (!list.includes('Hey Terpsi')) list.push('Hey Terpsi');
    if (locale !== 'zh-CN' && !list.includes('你好搭子')) list.push('你好搭子');
    return list;
  }, [locale, petName]);

  function saveCustomWord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = wordDraft.trim().replace(/[\r\n@]+/g, '').replace(/\s+/g, ' ').slice(0, 24);
    if (cleaned.length < 2) {
      setSavedNotice(t('Wake word must be at least 2 characters (e.g., "Hey Terpsi").'));
      return;
    }
    setWordDraft(cleaned);
    onChange({ voiceWakeWord: cleaned });
    setSavedNotice(t('Wake word updated to "{word}".', { word: cleaned }));
  }

  function applyPreset(word: string) {
    setWordDraft(word);
    onChange({ voiceWakeWord: word });
    setSavedNotice('');
  }

  return (
    <section className="settings-section" aria-label={t('Voice Wake Word')}>
      <div className="settings-section-head">
        <div>
          <h2 className="settings-heading"><Mic size={15} aria-hidden="true" /> {t('Voice Wake Word')}</h2>
          <p className="settings-note">{t('Offline local microphone wake-word detection supporting Chinese, Pinyin, and English phrases.')}</p>
        </div>
        {voiceWakeEnabled && (
          <span className={`settings-badge ${listening ? 'settings-badge-green' : 'settings-badge-muted'}`}>
            {listening ? t('Listening · {word}', { word: voiceWakeWord }) : t('Standby')}
          </span>
        )}
      </div>

      <ToggleSwitchRow
        checked={voiceWakeEnabled}
        onChange={() => onChange({ voiceWakeEnabled: !voiceWakeEnabled })}
        title={t('Wake Me by Voice')}
        description={t('Listen locally with low power and start your chosen voice mode on trigger.')}
      />

      {voiceWakeEnabled && (
        <div className="skill-details">
          <div className="settings-grid-2">
            <form className="settings-field" onSubmit={saveCustomWord}>
              <label htmlFor="terpsi-wake-word">{t('Custom Wake Word')}</label>
              <div className="settings-inline-input">
                <input
                  id="terpsi-wake-word"
                  type="text"
                  maxLength={24}
                  value={wordDraft}
                  placeholder="Hey Terpsi"
                  autoComplete="off"
                  onChange={(event) => {
                    setWordDraft(event.target.value);
                    setSavedNotice('');
                  }}
                />
                <button
                  type="submit"
                  className="desktop-primary"
                  disabled={wordDraft.trim() === voiceWakeWord}
                >
                  {t('Save')}
                </button>
              </div>
              <div className="settings-actions">
                {presets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="desktop-secondary desktop-compact-btn"
                    aria-pressed={voiceWakeWord === preset}
                    onClick={() => applyPreset(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </form>

            <div className="settings-field">
              <label htmlFor="terpsi-wake-action">{t('Action on Wake')}</label>
              <StyledSelect
                id="terpsi-wake-action"
                value={voiceWakeMode}
                options={[
                  { value: 'ordinary', label: t('Start voice input (auto-send when done)') },
                  { value: 'realtime', label: t('Start live voice call') },
                ]}
                onChange={(value) => onChange({ voiceWakeMode: value as WakePreferences['voiceWakeMode'] })}
              />
              <span className="settings-note">
                {voiceWakeMode === 'ordinary'
                  ? t('Requires a Speech-to-Text model in Brain & Voice.')
                  : t('Requires a Realtime Voice model and the Live Voice skill awakened.')}
              </span>
            </div>
          </div>

          <p className={`settings-note${error ? ' text-[#b53232]' : savedNotice ? ' text-[#1c7d47]' : ''}`} role="status">
            {error || savedNotice || (!configured
              ? voiceWakeMode === 'ordinary'
                ? t('Please select a Speech-to-Text model in Brain & Voice.')
                : t('Please configure a Realtime Voice model and awaken Live Voice in Skill Tree.')
              : listening
                ? t('Listening locally for "{word}"—say it anytime to wake me.', { word: voiceWakeWord })
                : t('Wake microphone is standing by.'))}
          </p>
        </div>
      )}
    </section>
  );
}
