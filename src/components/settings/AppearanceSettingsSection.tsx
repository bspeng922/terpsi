/**
 * AppearanceSettingsSection — Pet scale, position reset, lighting backdrop, visualizer, and sleep controls.
 *
 * CALLING SPEC:
 *   <AppearanceSettingsSection ...props />
 *   Side effects: Updates the OS login item and emits appearance preference changes.
 */
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { AudioLines, Layers, Moon, Palette, RotateCcw, Sun } from 'lucide-react';
import type { LoginItemStatus } from '../../desktop';
import { useI18n } from '../../i18n';
import { BACKDROPS } from '../../scene/backdrops';
import { MAX_PET_SCALE, MIN_PET_SCALE } from '../../state/preferences';
import type { BackdropId } from '../../types/terpsi';

interface AppearanceSettingsSectionProps {
  petScale: number;
  onScaleChange: (scale: number) => void;
  backdropId: BackdropId;
  onBackdropChange: (id: BackdropId) => void;
  showVisualizer: boolean;
  onToggleVisualizer: () => void;
  roamEnabled: boolean;
  onToggleRoam: () => void;
  alwaysOnTop: boolean;
  onAlwaysOnTopChange: (alwaysOnTop: boolean) => void;
  quietCompanion: boolean;
  onToggleQuietCompanion: () => void;
  supportsSystemAudio: boolean;
  preferSystemAudio: boolean;
  onTogglePreferSystemAudio: () => void;
  ecoMode: boolean;
  onToggleEco: () => void;
  onResetPosition: () => void;
}

export function ToggleSwitchRow({
  checked,
  onChange,
  title,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: () => void;
  title: string;
  description: string;
  disabled?: boolean;
}) {
  const descriptionId = useId();
  return (
    <div className={`settings-row${disabled ? ' settings-row-disabled' : ''}`}>
      <div className="settings-row-copy">
        <span className="settings-row-title">{title}</span>
        <span id={descriptionId} className="settings-note">{description}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        aria-describedby={descriptionId}
        disabled={disabled}
        onClick={onChange}
        className="settings-switch"
      >
        <span />
      </button>
    </div>
  );
}

function LoginItemSetting() {
  const { t } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const saving = useRef(false);
  const revision = useRef(0);
  const [status, setStatus] = useState<LoginItemStatus | null>(null);
  const [error, setError] = useState('');
  const checked = status === 'enabled' || status === 'requires-approval';

  useEffect(() => {
    const panel = row.current?.ownerDocument.defaultView;
    async function refresh() {
      if (saving.current) return;
      const request = ++revision.current;
      try {
        const value = await window.terpsi.getLoginItemStatus();
        if (request !== revision.current) return;
        setStatus(value);
        setError('');
      } catch {
        if (request !== revision.current) return;
        setStatus(null);
        setError(t('Unable to read startup launch status right now. Reopen Desktop Habits and try again.'));
      }
    }
    void refresh();
    panel?.addEventListener('focus', refresh);
    return () => {
      revision.current++;
      panel?.removeEventListener('focus', refresh);
    };
  }, []);

  async function toggle() {
    if (saving.current || status === null || status === 'unavailable') return;
    saving.current = true;
    const request = ++revision.current;
    setError('');
    try {
      const value = await window.terpsi.setLoginItemEnabled(!checked);
      if (request === revision.current) setStatus(value);
    } catch {
      if (request === revision.current) setError(t('Unable to update startup launch setting. Please try again later.'));
    } finally {
      saving.current = false;
    }
  }

  let description = t('Automatically launch Terpsi when you sign in.');
  if (status === 'unavailable') description = t('Available in installed Windows and macOS desktop builds.');
  if (status === 'requires-approval') description = t('Enable Terpsi in macOS System Settings → General → Login Items.');

  return (
    <div ref={row} className="settings-row-wrap">
      <ToggleSwitchRow checked={checked} onChange={() => void toggle()} title={t('Launch at Login')}
        description={description} disabled={status === null || status === 'unavailable'} />
      {error && <p className="settings-note mt-1.5 text-[#b53232]" role="status">{error}</p>}
    </div>
  );
}

export function AppearanceSettingsSection({
  petScale,
  onScaleChange,
  backdropId,
  onBackdropChange,
  showVisualizer,
  onToggleVisualizer,
  roamEnabled,
  onToggleRoam,
  alwaysOnTop,
  onAlwaysOnTopChange,
  quietCompanion,
  onToggleQuietCompanion,
  supportsSystemAudio,
  preferSystemAudio,
  onTogglePreferSystemAudio,
  ecoMode,
  onToggleEco,
  onResetPosition,
}: AppearanceSettingsSectionProps) {
  const { t, localizeBackdrop } = useI18n();
  return (
    <div className="settings-stack">
      <section className="settings-section">
        <div className="settings-row">
          <div className="settings-row-copy">
            <h2 className="settings-heading"><Palette size={15} aria-hidden="true" /> {t('Size & Placement')}</h2>
            <span className="settings-note">{t('Hold Alt + scroll to zoom. Automatically reserves room for speech bubbles.')}</span>
          </div>
          <span className="settings-value">{Math.round(petScale * 100)}%</span>
        </div>
        <div className="settings-scale-bar">
          <input
            type="range"
            min={MIN_PET_SCALE}
            max={MAX_PET_SCALE}
            step={0.05}
            value={petScale}
            aria-label={t('Avatar scale')}
            onChange={(event) => onScaleChange(Number(event.target.value))}
            style={{ '--range-progress': `${100 * (petScale - MIN_PET_SCALE) / (MAX_PET_SCALE - MIN_PET_SCALE)}%` } as CSSProperties}
            className="terpsi-range"
          />
          <button type="button" className="desktop-secondary desktop-compact-btn" onClick={onResetPosition}>
            <RotateCcw size={13} aria-hidden="true" /> {t('Reset Position')}
          </button>
        </div>
        <div className="settings-row-divider">
          <div className="flex flex-col gap-2">
            <div className="settings-row-copy">
              <span className="settings-row-title inline-flex items-center gap-1.5">
                <Layers size={13} aria-hidden="true" /> {t('Window Layer')}
              </span>
              <span className="settings-note">
                {t('Keep the companion floating above all windows or stay on the desktop layer without blocking work or media (also in tray/right-click menu).')}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" aria-label={t('Window Layer')}>
              <button
                type="button"
                aria-pressed={alwaysOnTop}
                onClick={() => onAlwaysOnTopChange(true)}
                className="settings-choice"
              >
                <span className="settings-choice-copy">
                  <span className="settings-choice-title">{t('Always on Top')}</span>
                  <span className="settings-note">{t('High-priority topmost with anti-occlusion keep-alive')}</span>
                </span>
              </button>
              <button
                type="button"
                aria-pressed={!alwaysOnTop}
                onClick={() => onAlwaysOnTopChange(false)}
                className="settings-choice"
              >
                <span className="settings-choice-copy">
                  <span className="settings-choice-title">{t('Desktop Layer')}</span>
                  <span className="settings-note">{t('Stays behind normal windows; click desktop or tray to interact')}</span>
                </span>
              </button>
            </div>
          </div>
        </div>
        <div className="settings-row-divider">
          <ToggleSwitchRow
            checked={roamEnabled}
            onChange={onToggleRoam}
            title={t('Desktop Roaming')}
            description={t('Stroll gently across your workspace when idle. Pauses during chat, drag, music, or concert.')}
          />
        </div>
      </section>

      <section className="settings-section">
        <h2 className="settings-heading"><Palette size={15} aria-hidden="true" /> {t('Stage Lighting & Atmosphere')}</h2>
        <p className="settings-note">{t('Ambient effects animate gently while idle. Pick a studio theme for clean lighting.')}</p>
        <div className="settings-choices">
          {BACKDROPS.map((backdrop) => {
            const loc = localizeBackdrop(backdrop.id, backdrop.label, backdrop.hint);
            return (
              <button
                key={backdrop.id}
                type="button"
                aria-pressed={backdropId === backdrop.id}
                onClick={() => onBackdropChange(backdrop.id)}
                className="settings-choice"
              >
                <span className="settings-swatch" style={{ backgroundColor: backdrop.swatch }} aria-hidden="true" />
                <span className="settings-choice-copy">
                  <span className="settings-choice-title">{loc.label}</span>
                  <span className="settings-note">{loc.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="settings-section">
        <h2 className="settings-heading"><AudioLines size={15} aria-hidden="true" /> {t('Audio & Visualizer')}</h2>
        <ToggleSwitchRow
          checked={showVisualizer}
          onChange={onToggleVisualizer}
          title={t('Audio Ring')}
          description={t('Show beat-reactive spectrum ring, aura glow, and sparkles during music or dance.')}
        />
        <ToggleSwitchRow
          checked={preferSystemAudio}
          onChange={onTogglePreferSystemAudio}
          title={t('Prefer System Audio')}
          description={supportsSystemAudio
            ? t('Capture system audio playback by default on startup; switch anytime in Music Stage.')
            : t('System audio capture is unavailable on this platform; use built-in tracks, files, or mic.')}
          disabled={!supportsSystemAudio}
        />
      </section>

      <section className="settings-section">
        <h2 className="settings-heading"><Moon size={15} aria-hidden="true" /> {t('Companion Rhythm')}</h2>
        <LoginItemSetting />
        <ToggleSwitchRow
          checked={quietCompanion}
          onChange={onToggleQuietCompanion}
          title={t('Quiet Companion')}
          description={t('Pause proactive greetings, idle chatter, hourly chimes, and stretch nudges. Reminders stay active.')}
        />
        <div className="settings-row">
          <div className="settings-row-copy">
            <span className="settings-row-title">{t('Take a Break')}</span>
            <span className="settings-note">{t('Pause 3D rendering and audio capture while resting. Scheduled reminders will wake me.')}</span>
          </div>
          <button type="button" className="desktop-secondary" onClick={onToggleEco}>
            {ecoMode ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
            {ecoMode ? t('Wake Up') : t('Rest')}
          </button>
        </div>
      </section>
    </div>
  );
}
