import { useEffect, useState, type FormEvent } from 'react';
import { BellPlus, Play, Trash2 } from 'lucide-react';
import { formatRemainingTime, formatReminderClock } from '../engine/reminderScheduler';
import { useI18n } from '../i18n';
import type { ReminderItem } from '../types/terpsi';
import { StyledSelect } from './settings/StyledSelect';

export interface ReminderSkillPanelProps {
  reminders: ReminderItem[];
  visible: boolean;
  onAddReminder: (title: string, delaySeconds: number) => void;
  onDeleteReminder: (id: string) => void;
  onTriggerTestReminder: () => void;
}

export function ReminderSkillPanel({
  reminders, visible, onAddReminder, onDeleteReminder, onTriggerTestReminder,
}: ReminderSkillPanelProps) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [seconds, setSeconds] = useState(15);
  const [nowMs, setNowMs] = useState(Date.now);
  const entries = reminders.filter((reminder) => !reminder.dismissed);
  const hasCountdown = entries.some((entry) => !entry.triggered);

  useEffect(() => {
    if (!visible || !hasCountdown) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [visible, hasCountdown]);

  function add(event: FormEvent) {
    event.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    onAddReminder(clean, seconds);
    setTitle('');
  }

  return (
    <div className="skill-details">
      <form className="skill-actions" onSubmit={add}>
        <div className="settings-field skill-fill">
          <label htmlFor="skill-reminder-title">{t('Reminder Title')}</label>
          <input id="skill-reminder-title" value={title} onChange={(event) => setTitle(event.target.value)}
            placeholder={t('e.g. Drink water')} required maxLength={120} />
        </div>
        <div className="settings-field min-w-[120px]">
          <label htmlFor="skill-reminder-delay">{t('Remind In')}</label>
          <StyledSelect
            id="skill-reminder-delay"
            value={String(seconds)}
            options={[
              { value: '5', label: t('In 5s') },
              { value: '15', label: t('In 15s') },
              { value: '60', label: t('In 1 min') },
              { value: '300', label: t('In 5 min') },
              { value: '1500', label: t('In 25 min') },
            ]}
            onChange={(value) => setSeconds(Number(value))}
          />
        </div>
        <button type="submit" className="desktop-primary" disabled={!title.trim()}>
          <BellPlus size={14} aria-hidden="true" /> {t('Add Reminder')}
        </button>
        <button type="button" className="desktop-secondary" onClick={onTriggerTestReminder}>
          <Play size={14} aria-hidden="true" /> {t('Test Alert')}
        </button>
      </form>
      {entries.length > 0 ? (
        <ul className="skill-reminders terpsi-scroll">
          {entries.map((entry) => (
            <li key={entry.id} className="settings-row">
              <div className="settings-row-copy">
                <span className="settings-row-title">{entry.title}</span>
                <span className="settings-note">{formatReminderClock(entry.triggerAt, nowMs)} · {entry.triggered ? t('Triggered') : formatRemainingTime(entry.triggerAt, nowMs)}</span>
              </div>
              <button type="button" onClick={() => onDeleteReminder(entry.id)}
                aria-label={`${t('Remove')} ${entry.title}`} className="desktop-icon-btn desktop-icon-danger">
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="settings-note">{t('No reminders yet. You can also ask in chat: "Remind me about standup at 9am tomorrow."')}</p>}
    </div>
  );
}
