/**
 * SecuritySettingsSection — Tool approval safety and local data management.
 *
 * CALLING SPEC:
 *   <SecuritySettingsSection
 *     safetyMode={boolean}
 *     onToggleSafetyMode={() => void}
 *     messageCount={number}
 *     onClearChat={() => void}
 *     onResetPreferences={() => void}
 *   />
 *   Side effects: Triggers preference reset or chat clearing through props callbacks.
 */
import { useEffect, useState } from 'react';
import { KeyRound, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { ToggleSwitchRow } from './AppearanceSettingsSection';

interface SecuritySettingsSectionProps {
  safetyMode: boolean;
  onToggleSafetyMode: () => void;
  messageCount: number;
  onClearChat: () => void;
  onResetPreferences: () => void;
}

export function SecuritySettingsSection({
  safetyMode,
  onToggleSafetyMode,
  messageCount,
  onClearChat,
  onResetPreferences,
}: SecuritySettingsSectionProps) {
  const { t } = useI18n();
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!confirmReset) return;
    const timer = window.setTimeout(() => setConfirmReset(false), 5000);
    return () => window.clearTimeout(timer);
  }, [confirmReset]);

  return (
    <div className="settings-stack">
      <section className="settings-section">
        <h2 className="settings-heading"><ShieldCheck size={15} aria-hidden="true" /> {t('Tool Approval Safety')}</h2>
        <ToggleSwitchRow
          checked={safetyMode}
          onChange={onToggleSafetyMode}
          title={t('Confirm Before Executing')}
          description={t('Ask for your confirmation in the speech bubble before running sensitive tool actions.')}
        />
      </section>

      <section className="settings-section">
        <h2 className="settings-heading"><KeyRound size={15} aria-hidden="true" /> {t('Data & Privacy')}</h2>
        <p className="settings-note">
          {t('API keys are encrypted by your OS keychain. Manage, export, or erase long-term memories anytime in Diary.')}
        </p>
        <div className="settings-row">
          <div className="settings-row-copy">
            <span className="settings-row-title">{t('Conversation History')}</span>
            <span className="settings-note">{t('{count} messages in current chat context. Clearing also removes pending organizer snippets.', { count: messageCount })}</span>
          </div>
          <button type="button" className="desktop-secondary" onClick={onClearChat}>
            <Trash2 size={14} aria-hidden="true" /> {t('Clear Chat')}
          </button>
        </div>
        <div className="settings-row">
          <div className="settings-row-copy">
            <span className="settings-row-title">{t('Reset Preferences')}</span>
            <span className="settings-note">{t('Reset name, persona, lighting, reminders, and toggles without deleting AI providers or keys.')}</span>
          </div>
          {confirmReset ? (
            <div className="settings-actions">
              <button type="button" className="desktop-secondary" onClick={() => setConfirmReset(false)}>{t('Cancel')}</button>
              <button
                type="button"
                className="desktop-danger"
                onClick={() => { setConfirmReset(false); onResetPreferences(); }}
              >
                {t('Confirm Reset')}
              </button>
            </div>
          ) : (
            <button type="button" className="desktop-secondary" onClick={() => setConfirmReset(true)}>
              <RotateCcw size={14} aria-hidden="true" /> {t('Reset Defaults')}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
