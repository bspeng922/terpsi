/**
 * PresetActionsSection — Built-in preset action catalog, signature showcase motions,
 * and embedded avatar clips, rendered inside the Motion & Dance Library tab.
 *
 * CALLING SPEC:
 *   <PresetActionsSection onTriggerPose onPlayBuiltInMotion /> -> JSX.Element
 *   Side effects: Triggers stage pose gestures, built-in signature clips, or embedded model clips.
 */
import { useMemo, useState } from 'react';
import { Flame, Shuffle, Square } from 'lucide-react';
import { useI18n } from '../i18n';
import { BUILTIN_MOTION_CLIPS } from '../scene/builtInMotions';
import { useEmbeddedClips } from '../scene/embeddedClipStore';
import { ACTION_CATEGORIES, PRESET_ACTIONS, type ActionCategory } from '../scene/presetActions';
import type { ActionType, EmotionType } from '../types/terpsi';

interface PresetActionsSectionProps {
  onTriggerPose: (action: ActionType, emotion: EmotionType) => void;
  onPlayBuiltInMotion: (id: string) => void;
}

export function PresetActionsSection({ onTriggerPose, onPlayBuiltInMotion }: PresetActionsSectionProps) {
  const { t, localizeActionCategory, localizeActionLabel, localizeBuiltinMotion } = useI18n();
  const [actionCategory, setActionCategory] = useState<ActionCategory | 'all' | 'showcase' | 'embedded'>('all');
  const { clips: embeddedClips, play: playEmbeddedClip, stop: stopEmbeddedClip } = useEmbeddedClips();

  const effectiveCategory = actionCategory === 'embedded' && embeddedClips.length === 0 ? 'all' : actionCategory;
  const totalActionCount = PRESET_ACTIONS.length + BUILTIN_MOTION_CLIPS.length + embeddedClips.length;

  const visibleShowcase = useMemo(
    () => (effectiveCategory === 'all' || effectiveCategory === 'showcase' ? BUILTIN_MOTION_CLIPS : []),
    [effectiveCategory],
  );
  const visibleEmbedded = useMemo(
    () => (effectiveCategory === 'all' || effectiveCategory === 'embedded' ? embeddedClips : []),
    [effectiveCategory, embeddedClips],
  );
  const visibleActions = useMemo(
    () => (effectiveCategory === 'showcase' || effectiveCategory === 'embedded'
      ? []
      : effectiveCategory === 'all'
        ? PRESET_ACTIONS
        : PRESET_ACTIONS.filter((a) => a.category === effectiveCategory)),
    [effectiveCategory],
  );

  const handleRandomAction = () => {
    const total = visibleShowcase.length + visibleEmbedded.length + visibleActions.length;
    if (total === 0) return;
    let pick = Math.floor(Math.random() * total);
    if (pick < visibleShowcase.length) {
      onPlayBuiltInMotion(visibleShowcase[pick].id);
      return;
    }
    pick -= visibleShowcase.length;
    if (pick < visibleEmbedded.length) {
      playEmbeddedClip(visibleEmbedded[pick].index);
      return;
    }
    pick -= visibleEmbedded.length;
    const item = visibleActions[pick] ?? PRESET_ACTIONS[0];
    onTriggerPose(item.id, item.emotion);
  };

  return (
    <section className="settings-section" aria-label={t('Preset Action Library · {count} Motions', { count: totalActionCount })}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--glass-text)]">
            {t('Preset Action Library · {count} Motions', { count: totalActionCount })}
          </span>
          <div className="flex items-center gap-1.5">
            {embeddedClips.length > 0 && (
              <button
                type="button"
                onClick={stopEmbeddedClip}
                className="desktop-secondary desktop-compact-btn"
              >
                <Square size={11} aria-hidden="true" /> {t('Stop Native Clip')}
              </button>
            )}
            <button
              type="button"
              onClick={handleRandomAction}
              className="desktop-secondary desktop-compact-btn"
            >
              <Shuffle size={12} aria-hidden="true" /> {t('Random Motion')}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ACTION_CATEGORIES.map((cat) => {
            const active = actionCategory === cat.id;
            const count = cat.id === 'all'
              ? totalActionCount
              : PRESET_ACTIONS.filter((a) => a.category === cat.id).length;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActionCategory(cat.id)}
                className="desktop-secondary desktop-compact-btn"
              >
                {localizeActionCategory(cat.id, cat.label)} ({count})
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={actionCategory === 'showcase'}
            onClick={() => setActionCategory('showcase')}
            className="desktop-secondary desktop-compact-btn is-rose"
          >
            <Flame size={11} aria-hidden="true" /> {t('Signature ({count})', { count: BUILTIN_MOTION_CLIPS.length })}
          </button>
          {embeddedClips.length > 0 && (
            <button
              type="button"
              aria-pressed={actionCategory === 'embedded'}
              onClick={() => setActionCategory('embedded')}
              className="desktop-secondary desktop-compact-btn"
            >
              {t('Embedded ({count})', { count: embeddedClips.length })}
            </button>
          )}
        </div>

        <div className="max-h-[420px] overflow-y-auto terpsi-scroll pr-1">
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
            {visibleShowcase.map((clip) => {
              const loc = localizeBuiltinMotion(clip.id, clip.name, clip.description);
              return (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => onPlayBuiltInMotion(clip.id)}
                  className="settings-choice settings-motion-button is-rose"
                  title={loc.name}
                >
                  <Flame size={11} className="shrink-0 text-[#dc546a]" aria-hidden="true" />
                  <span className="truncate">{loc.name}</span>
                </button>
              );
            })}
            {visibleEmbedded.map((clip) => (
              <button
                key={`embedded-${clip.index}`}
                type="button"
                onClick={() => playEmbeddedClip(clip.index)}
                className="settings-choice settings-motion-button is-embedded"
                title={clip.name}
              >
                <span className="truncate">{clip.name}</span>
              </button>
            ))}
            {visibleActions.map((pose) => {
              const label = localizeActionLabel(pose.id, pose.label);
              return (
                <button
                  key={pose.id}
                  type="button"
                  onClick={() => onTriggerPose(pose.id, pose.emotion)}
                  className="settings-choice settings-motion-button"
                  title={label}
                >
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
