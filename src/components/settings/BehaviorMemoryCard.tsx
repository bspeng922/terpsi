/**
 * BehaviorMemoryCard — Displays interaction telemetry, recorded feedback/habit notes,
 * AI habit analysis, and special holiday/anniversary proactive greetings.
 *
 * CALLING SPEC:
 *   <BehaviorMemoryCard ...props />
 *   Side effects: None directly; delegates to callbacks.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { BrainCircuit, CalendarHeart, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { detectSpecialOccasion } from '../../engine/specialDays';
import { topEntry, type HabitCategory, type UserBehaviorProfile } from '../../engine/userBehavior';
import { useI18n } from '../../i18n';
import type { SpecialDateItem } from '../../types/terpsi';
import { ToggleSwitchRow } from './AppearanceSettingsSection';
import { DiaryOrganizerSection, DiarySection } from './DiarySection';
import { StyledSelect } from './StyledSelect';

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

interface BehaviorMemoryCardProps {
  profile: UserBehaviorProfile;
  hasChatModel: boolean;
  enableAiProactive: boolean;
  analyzing: boolean;
  analyzeStatus: string;
  customSpecialDates: SpecialDateItem[];
  onToggleAiProactive: () => void;
  onAnalyzeHabits: () => void;
  onSendSpecialGreeting: () => void;
  onAddSpecialDate: (title: string, monthDay: string) => void;
  onRemoveSpecialDate: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onClearMemory: () => void;
}

const CATEGORY_LABELS: Record<HabitCategory, { label: string; badgeClass: string }> = {
  habit: { label: 'Habit', badgeClass: 'settings-badge-blue' },
  feedback: { label: 'Feedback', badgeClass: 'settings-badge-rose' },
  preference: { label: 'Preference', badgeClass: 'settings-badge-green' },
};

const PERIOD_LABELS: Record<keyof UserBehaviorProfile['activePeriods'], string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  lateNight: 'Late Night',
};

export function BehaviorMemoryCard({
  profile,
  hasChatModel,
  enableAiProactive,
  analyzing,
  analyzeStatus,
  customSpecialDates,
  onToggleAiProactive,
  onAnalyzeHabits,
  onSendSpecialGreeting,
  onAddSpecialDate,
  onRemoveSpecialDate,
  onDeleteNote,
  onClearMemory,
}: BehaviorMemoryCardProps) {
  const { locale, t } = useI18n();
  const [dateTitle, setDateTitle] = useState('');
  const [dateMonth, setDateMonth] = useState('');
  const [dateDay, setDateDay] = useState('');

  const monthOptions = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { month: 'short' });
    return Array.from({ length: 12 }, (_, idx) => ({
      value: String(idx + 1).padStart(2, '0'),
      label: fmt.format(new Date(2024, idx, 1)),
    }));
  }, [locale]);

  const maxDay = dateMonth ? DAYS_IN_MONTH[Number(dateMonth) - 1] ?? 31 : 31;
  const dayOptions = useMemo(
    () => Array.from({ length: maxDay }, (_, idx) => {
      const day = idx + 1;
      return {
        value: String(day).padStart(2, '0'),
        label: locale === 'en' ? String(day) : `${day}日`,
      };
    }),
    [locale, maxDay],
  );

  const { interactions, activePeriods, trackPlays, habitNotes, lastAnalysis } = profile;
  const touchTotal = interactions.pat + interactions.poke + interactions.edge + interactions.drag;
  const topPeriod = topEntry(activePeriods) as keyof UserBehaviorProfile['activePeriods'] | null;
  const topTrack = topEntry(trackPlays);
  const todayOccasion = useMemo(() => detectSpecialOccasion(new Date(), customSpecialDates), [customSpecialDates]);

  const handleAddDate = (event: FormEvent) => {
    event.preventDefault();
    const title = dateTitle.trim();
    if (!title || !dateMonth || !dateDay) return;
    const mmdd = `${dateMonth}-${dateDay}`;
    if (!/^\d{2}-\d{2}$/.test(mmdd)) return;
    onAddSpecialDate(title, mmdd);
    setDateTitle('');
    setDateMonth('');
    setDateDay('');
  };

  return (
    <div className="settings-stack">
      <DiarySection />
      <DiaryOrganizerSection hasChatModel={hasChatModel} />
      <section className="settings-section">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-heading"><BrainCircuit size={15} aria-hidden="true" /> {t('Notes & Habits')}</h2>
            <p className="settings-note">
              {t('With a Chat model configured, your companion adapts replies to interactions and remembers your habits and preferences.')}
            </p>
          </div>
          <div className="settings-actions">
            <button
              type="button"
              disabled={!hasChatModel || analyzing}
              onClick={onAnalyzeHabits}
              className="desktop-primary desktop-compact-btn"
            >
              <Sparkles size={12} aria-hidden="true" />
              {analyzing ? t('Analyzing…') : t('AI Habit Analysis')}
            </button>
            <button
              type="button"
              disabled={touchTotal + interactions.chat + habitNotes.length === 0 && !lastAnalysis}
              onClick={onClearMemory}
              className="desktop-secondary desktop-compact-btn"
            >
              <Trash2 size={12} aria-hidden="true" /> {t('Clear Notes')}
            </button>
          </div>
        </div>

        <ToggleSwitchRow
          checked={enableAiProactive}
          onChange={onToggleAiProactive}
          disabled={!hasChatModel}
          title={t('Enable AI proactive reactions')}
          description={hasChatModel
            ? t('Generate personalized AI reactions on head pats, pokes, screen edges, and idle check-ins.')
            : t('Configure a default Chat model in Brain & Voice to enable AI reactions and analysis.')}
        />

        <dl className="settings-meta">
          <div><dt>{t('Desktop Interactions')}</dt><dd>{t('{total} total (Pat {pat} · Poke {poke} · Edge {edge})', { total: touchTotal, pat: interactions.pat, poke: interactions.poke, edge: interactions.edge })}</dd></div>
          <div><dt>{t('Chats & Tracks')}</dt><dd>{t('{chats} chats · {tracks} tracks', { chats: interactions.chat, tracks: interactions.music })}</dd></div>
          <div><dt>{t('Most Active Period')}</dt><dd>{topPeriod ? t(PERIOD_LABELS[topPeriod]) : t('Collecting…')}</dd></div>
          <div><dt>{t('Favorite Track')}</dt><dd>{topTrack ?? t('Collecting…')}</dd></div>
        </dl>

        {analyzeStatus && (
          <p role="status" className="text-xs font-medium text-[#b47414]">{analyzeStatus}</p>
        )}

        {lastAnalysis && (
          <div className="rounded-lg border border-[#e6d1a7] bg-[#fdf8ed] px-3.5 py-2.5 text-xs text-[#3b3019] leading-relaxed">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-semibold text-[#8f5c10]">{t('Latest AI Habit Summary')}</span>
              <span className="font-mono-tabular text-[11px] text-[#846d41]">
                {new Date(lastAnalysis.analyzedAt).toLocaleString(locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            <p>{lastAnalysis.summary}</p>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-[#3a4254]">{t('Remembered Habits, Preferences & Feedback ({count})', { count: habitNotes.length })}</span>
          {habitNotes.length === 0 ? (
            <p className="settings-empty">{t('No notes yet. Share your schedule or favorite music in chat, or click "AI Habit Analysis".')}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {habitNotes.map((note) => {
                const meta = CATEGORY_LABELS[note.category];
                return (
                  <div
                    key={note.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#dfe3ec] bg-[#f8f9fb] text-xs text-[#1f2532]"
                  >
                    <span className={`settings-badge ${meta.badgeClass}`}>{t(meta.label)}</span>
                    <span>{note.text}</span>
                    <button
                      type="button"
                      onClick={() => onDeleteNote(note.id)}
                      aria-label={`${t('Remove')} ${note.text}`}
                      className="p-0.5 rounded-full text-[#6f788c] hover:text-[#c23a3a] hover:bg-black/5 cursor-pointer"
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-section-head">
          <div>
            <h2 className="settings-heading"><CalendarHeart size={15} aria-hidden="true" /> {t('Special Dates')}</h2>
            <p className="settings-note">
              {t('Send warm greetings on holidays, weekends, or custom anniversaries.')}
            </p>
          </div>
          <button
            type="button"
            onClick={onSendSpecialGreeting}
            className="desktop-secondary desktop-compact-btn"
          >
            <Sparkles size={12} className="text-[#c98826]" aria-hidden="true" />
            {t("Send Today's Greeting")}
          </button>
        </div>

        <p className="text-xs text-[#3a4254] bg-[#f8f9fb] border border-[#e0e4ec] rounded-lg px-3 py-2">
          {todayOccasion
            ? t('Today: {name} ({date})', { name: todayOccasion.name, date: todayOccasion.dateLabel })
            : t('Today: Regular day · Add a birthday or anniversary below')}
        </p>

        <form onSubmit={handleAddDate} className="settings-inline-input flex-wrap sm:flex-nowrap">
          <div className="settings-field flex-1 min-w-[160px]">
            <input
              type="text"
              maxLength={40}
              value={dateTitle}
              onChange={(e) => setDateTitle(e.target.value)}
              placeholder={t('Occasion name (e.g. Birthday / Anniversary)')}
              aria-label={t('Special Dates')}
            />
          </div>
          <div className="w-[104px] shrink-0">
            <StyledSelect
              value={dateMonth}
              options={monthOptions}
              placeholder={t('Month')}
              onChange={(nextMonth) => {
                setDateMonth(nextMonth);
                const nextMax = DAYS_IN_MONTH[Number(nextMonth) - 1] ?? 31;
                if (dateDay && Number(dateDay) > nextMax) setDateDay(String(nextMax).padStart(2, '0'));
              }}
            />
          </div>
          <div className="w-[88px] shrink-0">
            <StyledSelect
              value={dateDay}
              options={dayOptions}
              placeholder={t('Day')}
              onChange={setDateDay}
            />
          </div>
          <button
            type="submit"
            disabled={!dateTitle.trim() || !dateMonth || !dateDay}
            className="desktop-secondary shrink-0"
          >
            <Plus size={12} aria-hidden="true" /> {t('Add Date')}
          </button>
        </form>

        {customSpecialDates.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {customSpecialDates.map((item) => (
              <div
                key={item.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#e6d1a7] bg-[#fdf8ed] text-xs text-[#694a15]"
              >
                <span className="font-mono-tabular font-semibold">{item.monthDay}</span>
                <span>{item.title}</span>
                <button
                  type="button"
                  onClick={() => onRemoveSpecialDate(item.id)}
                  aria-label={`${t('Remove')} ${item.title}`}
                  className="p-0.5 rounded-full text-[#8c6b32] hover:text-[#c23a3a] cursor-pointer"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
