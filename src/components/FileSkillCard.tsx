import { useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { useCompanionResource } from '../hooks/useCompanionResource';
import { useI18n } from '../i18n';

const FILE_CHANGES = ['files'] as const;

export function FileSkillCard({ hasChatModel }: { hasChatModel: boolean }) {
  const { t } = useI18n();
  const bridge = window.terpsi;
  const { data, error } = useCompanionResource(bridge.getFileSkill, FILE_CHANGES);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const root = data?.root;

  async function change(revoke: boolean) {
    setBusy(true);
    setStatus('');
    try {
      if (revoke) {
        await bridge.revokeFileSkillRoot();
        setStatus(t('File Manager paused.'));
      } else {
        const result = await bridge.chooseFileSkillRoot();
        if (result.root && result.root !== root) setStatus(t('File Manager authorized.'));
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : t('Workspace update failed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-section" aria-label={t('File Manager')}>
      <div className="settings-section-head">
        <div>
          <h2 className="settings-heading"><FolderOpen size={15} aria-hidden="true" /> {t('File Manager (Local Workspace)')}</h2>
          <p className="settings-note">{t('Authorize a local folder to search, read, create, copy, move, rename, or trash files in chat. Every write requires confirmation.')}</p>
        </div>
        <div className="settings-actions">
          <button type="button" className="desktop-primary" disabled={busy || !data} onClick={() => void change(false)}>
            {root ? t('Change Folder') : t('Choose Folder & Awaken')}
          </button>
          {root && <button type="button" className="desktop-secondary" disabled={busy} onClick={() => void change(true)}>{t('Revoke Access')}</button>}
        </div>
      </div>
      {root && <p className="skill-endpoint break-all">{root}</p>}
      {!hasChatModel && <p className="settings-note">{t('Configure a default Chat model in Brain & Voice to use File Manager.')}</p>}
      {(status || error) && <p className="skill-status" role="status">{status || error}</p>}
    </section>
  );
}
