/**
 * AvatarTab — Built-in and imported avatars with preset actions.
 *
 * CALLING SPEC:
 *   <AvatarTab ...props />
 *   Side effects: None directly; propagates avatar and pose changes via callbacks.
 */
import { useMemo, useRef, useState } from 'react';
import { Check, Flame, RotateCw, Shuffle, SlidersHorizontal, Square, Trash2, Upload } from 'lucide-react';
import { AVATAR_FILE_MIB } from '../../desktop/motion-format.mjs';
import { useI18n } from '../i18n';
import { getBackdrop } from '../scene/backdrops';
import { BUILT_IN_AVATARS } from '../scene/builtInAvatars';
import { BUILTIN_MOTION_CLIPS } from '../scene/builtInMotions';
import { useEmbeddedClips } from '../scene/embeddedClipStore';
import { ACTION_CATEGORIES, PRESET_ACTIONS, type ActionCategory } from '../scene/presetActions';
import { BUILT_IN_AVATAR_IDS } from '../types/terpsi';
import type { ActionType, AvatarId, BackdropId, CustomAvatarEntry, EmotionType } from '../types/terpsi';

interface AvatarTabProps {
  avatarId: AvatarId;
  customAvatars: CustomAvatarEntry[];
  activeCustomAvatarId: string | null;
  loadingCustomAvatarId: string | null;
  avatarStatus: { text: string; isError: boolean } | null;
  petScale: number;
  backdropId: BackdropId;
  onSelectAvatar: (id: Exclude<AvatarId, 'custom'>) => void;
  onSelectCustomAvatar: (id: string) => void;
  onDeleteCustomAvatar: (id: string) => void;
  onRotateCustomAvatar: () => void;
  onImportModel: (file: File) => void;
  onTriggerPose: (action: ActionType, emotion: EmotionType) => void;
  onPlayBuiltInMotion?: (id: string) => void;
  onOpenAppearance: () => void;
}

function formatModelSize(sizeBytes: number): string {
  if (sizeBytes >= 1024 * 1024) return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
}

export function AvatarTab({
  avatarId,
  customAvatars,
  activeCustomAvatarId,
  loadingCustomAvatarId,
  avatarStatus,
  petScale,
  backdropId,
  onSelectAvatar,
  onSelectCustomAvatar,
  onDeleteCustomAvatar,
  onRotateCustomAvatar,
  onImportModel,
  onTriggerPose,
  onPlayBuiltInMotion,
  onOpenAppearance,
}: AvatarTabProps) {
  const { t, localizeAvatarName, localizeActionCategory, localizeActionLabel, localizeBuiltinMotion, localizeBackdrop } = useI18n();
  const modelInputRef = useRef<HTMLInputElement | null>(null);
  const [actionCategory, setActionCategory] = useState<ActionCategory | 'all' | 'showcase' | 'embedded'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const backdrop = getBackdrop(backdropId);
  const backdropLoc = localizeBackdrop(backdrop.id, backdrop.label, backdrop.hint);
  const { clips: embeddedClips, play: playEmbeddedClip, stop: stopEmbeddedClip } = useEmbeddedClips();

  const isCustomModel = avatarId === 'custom';
  const showBuiltInShowcase = Boolean(onPlayBuiltInMotion);
  const effectiveCategory = actionCategory === 'embedded' && embeddedClips.length === 0 ? 'all' : actionCategory;
  const totalActionCount = PRESET_ACTIONS.length
    + (showBuiltInShowcase ? BUILTIN_MOTION_CLIPS.length : 0)
    + embeddedClips.length;

  const visibleShowcase = useMemo(
    () => (showBuiltInShowcase && (effectiveCategory === 'all' || effectiveCategory === 'showcase') ? BUILTIN_MOTION_CLIPS : []),
    [effectiveCategory, showBuiltInShowcase],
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
      onPlayBuiltInMotion?.(visibleShowcase[pick].id);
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
    <div className="flex flex-col gap-5">
      {/* 1. Avatar selection & scale overview */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-semibold text-[#363e50]">{t('3D Avatar Selection')}</span>
            <p className="text-[11px] text-[#667085] mt-0.5">
              {t('Import self-contained VRM, GLB, or glTF models (up to {mb} MB).', { mb: AVATAR_FILE_MIB })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={modelInputRef}
              type="file"
              accept=".vrm,.glb,.gltf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportModel(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => modelInputRef.current?.click()}
              className="desktop-secondary desktop-compact-btn"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              {t('Import VRM / GLB / glTF')}
            </button>
            <button
              type="button"
              onClick={onOpenAppearance}
              className="desktop-secondary desktop-compact-btn"
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              {Math.round(petScale * 100)}% · {backdropLoc.label}
            </button>
          </div>
        </div>

        <p role="status" aria-atomic="true" className={`text-xs break-words ${avatarStatus?.isError ? 'text-[#c23a3a]' : 'text-[#5d677c]'} empty:m-0 empty:h-0`}>
          {avatarStatus?.text}
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {BUILT_IN_AVATAR_IDS.map((id) => {
            const preset = BUILT_IN_AVATARS[id];
            const active = avatarId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectAvatar(id)}
                aria-pressed={active}
                className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'border-[#c98826] bg-[#fdf4e3] text-[#1b202b]'
                    : 'border-[#e0e4ec] bg-[#f8f9fb] hover:bg-[#eff2f7] text-[#1b202b]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-full shrink-0 border border-black/15"
                    style={{ backgroundColor: preset.accent }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold truncate">{localizeAvatarName(id, preset.name)}</span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-1 pt-3 border-t border-[#eceef3] flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-[#475266]">
              {t('Imported 3D Models ({count})', { count: customAvatars.length })}
            </span>
            {isCustomModel && activeCustomAvatarId && (
              <button
                type="button"
                disabled={loadingCustomAvatarId !== null}
                onClick={onRotateCustomAvatar}
                className="desktop-secondary desktop-compact-btn"
              >
                <RotateCw size={13} aria-hidden="true" /> {t('Rotate 90°')}
              </button>
            )}
          </div>

          {customAvatars.length === 0 ? (
            <p className="text-[11.5px] text-[#7a8499] px-3 py-2.5 rounded-lg border border-dashed border-[#dce1ea] bg-[#fafbfd]">
              {t('No imported models yet. Click "Import VRM / GLB / glTF" or drag a model onto the window.')}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {customAvatars.map((item) => {
                const active = isCustomModel && activeCustomAvatarId === item.id;
                const loading = loadingCustomAvatarId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border transition-colors ${
                      active
                        ? 'border-[#c98826] bg-[#fdf4e3]'
                        : 'border-[#e0e4ec] bg-[#f8f9fb] hover:bg-[#eff2f7]'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onSelectCustomAvatar(item.id)}
                      className="flex-1 min-w-0 text-left flex items-center gap-2.5 bg-transparent border-0 p-0 cursor-pointer disabled:opacity-60"
                    >
                      <span className="px-1.5 py-0.5 rounded bg-[#e8ecf4] text-[#455066] text-[10px] font-bold uppercase shrink-0">
                        {item.format}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#1b202b] truncate">{item.name}</span>
                          {active && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#9c6210] bg-[#fbe7c2] px-1.5 py-0.2 rounded-full shrink-0">
                              <Check size={10} aria-hidden="true" /> {t('Active')}
                            </span>
                          )}
                          {loading && <span className="text-[10.5px] text-[#a36811]">{t('Loading…')}</span>}
                        </div>
                        <p className="text-[10.5px] text-[#6b758a] truncate mt-0.5">
                          {item.fileName} · {formatModelSize(item.sizeBytes)}
                        </p>
                      </div>
                    </button>
                    {confirmDeleteId === item.id ? (
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onDeleteCustomAvatar(item.id);
                          }}
                          className="px-2 py-1 rounded text-[11px] font-semibold bg-[#dc2626] text-white border-0 cursor-pointer"
                        >
                          {t('Confirm')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-1 rounded text-[11px] bg-[#e8ecf4] text-[#455066] border-0 cursor-pointer"
                        >
                          {t('Cancel')}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(item.id);
                        }}
                        title={t('Delete imported model')}
                        aria-label={`${t('Delete imported model')} ${item.name}`}
                        className="p-1.5 rounded-md text-[#7c8599] hover:text-[#dc2626] hover:bg-[#fee2e2] transition-colors cursor-pointer shrink-0 bg-transparent border-0"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Unified preset action library (procedural, signature, and embedded clips) */}
      <div className="pt-4 border-t border-[#e4e7ef] flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#363e50]">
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
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'border-[#c98826] bg-[#fdf4e3] text-[#9c6210]'
                    : 'border-[#e0e4ec] bg-[#f8f9fb] text-[#586276] hover:bg-[#eef1f6]'
                }`}
              >
                {localizeActionCategory(cat.id, cat.label)} ({count})
              </button>
            );
          })}
          {showBuiltInShowcase && (
            <button
              type="button"
              aria-pressed={actionCategory === 'showcase'}
              onClick={() => setActionCategory('showcase')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                actionCategory === 'showcase'
                  ? 'border-[#dc546a] bg-[#fff0f2] text-[#b83e54]'
                  : 'border-[#ecccd2] bg-[#fff8f9] text-[#a54155] hover:bg-[#fdecef]'
              }`}
            >
              <Flame size={11} aria-hidden="true" /> {t('Signature ({count})', { count: BUILTIN_MOTION_CLIPS.length })}
            </button>
          )}
          {embeddedClips.length > 0 && (
            <button
              type="button"
              aria-pressed={actionCategory === 'embedded'}
              onClick={() => setActionCategory('embedded')}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                actionCategory === 'embedded'
                  ? 'border-[#c98826] bg-[#fdf4e3] text-[#9c6210]'
                  : 'border-[#d6dce7] bg-[#f4f7fb] text-[#3d4c68] hover:bg-[#e8eef7]'
              }`}
            >
              {t('Embedded ({count})', { count: embeddedClips.length })}
            </button>
          )}
        </div>

        <div className="max-h-64 overflow-y-auto terpsi-scroll pr-1">
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
            {visibleShowcase.map((clip) => {
              const loc = localizeBuiltinMotion(clip.id, clip.name, clip.description);
              return (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => onPlayBuiltInMotion?.(clip.id)}
                  className="min-h-8 px-2.5 py-1.5 rounded-md text-xs font-semibold border border-[#e6bcc4] bg-[#fff5f6] text-[#9e2f44] hover:bg-[#fde7ea] hover:border-[#dc546a] transition-colors flex items-center justify-center gap-1 cursor-pointer"
                  title={`${loc.name} (${clip.duration.toFixed(1)}s) — ${loc.description}`}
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
                className="min-h-8 px-2.5 py-1.5 rounded-md text-xs font-semibold border border-[#c6d4ea] bg-[#f2f6fc] text-[#284574] hover:bg-[#e4edf9] hover:border-[#6a90cf] transition-colors flex items-center justify-center cursor-pointer"
                title={`${clip.name} (${clip.duration.toFixed(1)}s)`}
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
                  className="min-h-8 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[#d6dce7] bg-[#f8f9fb] text-[#222836] hover:bg-[#fdf4e3] hover:border-[#d6a452] transition-colors flex items-center justify-center cursor-pointer"
                  title={label}
                >
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
