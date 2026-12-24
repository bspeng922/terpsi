/**
 * AboutSection — App metadata, platform details, and user-confirmed software updates.
 *
 * CALLING SPEC:
 *   <AboutSection
 *     chatShortcut={string | null}
 *     appVersion={string | null}
 *     platform={string | null}
 *   />
 *   Side effects: Subscribes to window.terpsi update status events and invokes updater IPC actions.
 */
import { useEffect, useState } from 'react';
import { Download, Info, Monitor, RefreshCw } from 'lucide-react';
import type { UpdateStatus } from '../../desktop';
import { useI18n } from '../../i18n';

interface AboutSectionProps {
  chatShortcut: string | null;
  appVersion: string | null;
  platform: string | null;
}

function DesktopUpdates() {
  const { t } = useI18n();
  const [state, setState] = useState<UpdateStatus>({ phase: 'unavailable' });
  const bridge = window.terpsi;
  useEffect(() => {
    let pending = true;
    const unsubscribe = bridge.onUpdateStatus((value) => { pending = false; setState(value); });
    void bridge.getUpdateStatus().then((value) => { if (pending) setState(value); }, () => {});
    return () => { pending = false; unsubscribe(); };
  }, [bridge]);

  if (state.phase === 'unavailable') return null;
  const ready = state.phase === 'ready';
  const busy = ['checking', 'downloading', 'verifying', 'installing'].includes(state.phase);
  let message = t('Updates download automatically. You decide when to install.');
  switch (state.phase) {
    case 'checking': message = t('Checking for updates…'); break;
    case 'current': message = t('Terpsi is up to date.'); break;
    case 'downloading': message = t('Downloading {version} · {percent}%', { version: state.version, percent: state.percent }); break;
    case 'verifying': message = t('Verifying update…'); break;
    case 'ready': message = t('Version {version} is ready to install.', { version: state.version }); break;
    case 'installing': message = t('Installing update and restarting…'); break;
    case 'error': message = t({
      disk: 'Free up disk space and try again.',
      invalid: 'Update verification failed. The package was not installed.',
      permissions: 'Terpsi cannot replace the app here. Install the update manually.',
      install: 'The update did not finish. Try again or download it manually.',
      check: 'Unable to get the update. Check your connection and try again.',
      save: 'Unable to save preferences. The update was canceled.',
    }[state.reason]); break;
  }

  async function run(action: () => Promise<void>) {
    try { await action(); }
    catch { setState({ phase: 'error', reason: 'check' }); }
  }

  return (
    <div className="settings-row flex-wrap">
      <div className="settings-row-copy flex-1 min-w-44">
        <span className="settings-row-title">{t('Software Updates')}</span>
        <span className="settings-note" role="status">{message}</span>
      </div>
      <div className="settings-actions">
        {state.phase === 'error' && (
          <button type="button" className="desktop-secondary" onClick={() => void run(bridge.openReleases)}>
            <Download size={14} aria-hidden="true" /> {t('Download Manually')}
          </button>
        )}
        <button type="button" className="desktop-secondary" disabled={busy}
          onClick={() => void run(ready ? bridge.reviewUpdate : bridge.checkForUpdates)}>
          <RefreshCw size={14} aria-hidden="true" /> {ready ? t('Review Update') : t('Check for Updates')}
        </button>
      </div>
    </div>
  );
}

export function AboutSection({ chatShortcut, appVersion, platform }: AboutSectionProps) {
  const { t } = useI18n();

  return (
    <div className="settings-stack">
      <section className="settings-section">
        <h2 className="settings-heading"><Info size={15} aria-hidden="true" /> {t('About Terpsi')}</h2>
        <DesktopUpdates />
        <dl className="settings-meta">
          <div><dt>{t('Version')}</dt><dd>{appVersion ?? '—'}</dd></div>
          <div><dt>{t('Platform')}</dt><dd>{platform ?? '—'}</dd></div>
          <div><dt>{t('Chat Trigger')}</dt><dd>{chatShortcut ? t('{shortcut} / Double-click or Ctrl+Click', { shortcut: chatShortcut }) : t('Double-click or Ctrl+Click')}</dd></div>
          <div><dt>{t('Handbook')}</dt><dd><Monitor size={12} aria-hidden="true" /> {t('I stay on your desktop after you close the handbook')}</dd></div>
        </dl>
      </section>
    </div>
  );
}
