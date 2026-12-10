/**
 * AvatarSelectionSection — Built-in 3D avatar picker and custom VRM/GLB/glTF importer card,
 * displayed directly inside the My Companion view.
 *
 * CALLING SPEC:
 *   <AvatarSelectionSection ...props /> -> JSX.Element
 *   Side effects: Opens hidden file input for local model import; delegates changes via callbacks.
 */
import { useRef, useState } from 'react';
import { Check, RotateCw, SlidersHorizontal, Trash2, Upload, UserRound } from 'lucide-react';
import { AVATAR_FILE_MIB } from '../../desktop/motion-format.mjs';
import { useI18n } from '../i18n';
import { getBackdrop } from '../scene/backdrops';
import { BUILT_IN_AVATARS } from '../scene/builtInAvatars';
import { BUILT_IN_AVATAR_IDS, type AvatarId, type BackdropId, type CustomAvatarEntry } from '../types/terpsi';

interface AvatarSelectionSectionProps {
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
  onOpenAppearance: () => void;
}

function formatModelSize(sizeBytes: number): string {
  if (sizeBytes >= 1024 * 1024) return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
}

export function AvatarSelectionSection({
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
  onOpenAppearance,
}: AvatarSelectionSectionProps) {
  const { t, localizeAvatarName, localizeBackdrop } = useI18n();
  const modelInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const backdrop = getBackdrop(backdropId);
  const backdropLoc = localizeBackdrop(backdrop.id, backdrop.label, backdrop.hint);
  const isCustomModel = avatarId === 'custom';

  return (
    <section className="settings-section">
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="settings-heading"><UserRound size={15} aria-hidden="true" /> {t('3D Avatar Selection')}</h2>
            <p className="settings-note">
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

        <p role="status" aria-atomic="true" className={`text-xs break-words ${avatarStatus?.isError ? 'text-[#c23a3a]' : 'text-[var(--glass-muted)]'} empty:m-0 empty:h-0`}>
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
                className="settings-choice min-w-0"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="settings-swatch size-3!"
                    style={{ backgroundColor: preset.accent }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold truncate">{localizeAvatarName(id, preset.name)}</span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-1 pt-3 border-t border-[var(--glass-divider)] flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-[var(--glass-muted)]">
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
            <p className="settings-empty">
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
                    className="settings-well flex min-w-0 items-center justify-between gap-2 px-3 py-2"
                  >
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onSelectCustomAvatar(item.id)}
                      aria-pressed={active}
                      className="flex-1 min-w-0 text-left flex items-center gap-2.5 bg-transparent border-0 p-0 cursor-pointer disabled:opacity-60"
                    >
                      <span className="settings-badge settings-badge-muted uppercase shrink-0">
                        {item.format}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[var(--glass-text)] truncate">{item.name}</span>
                          {active && (
                            <span className="settings-badge settings-badge-blue shrink-0">
                              <Check size={10} aria-hidden="true" /> {t('Active')}
                            </span>
                          )}
                          {loading && <span className="text-[10.5px] text-[var(--glass-accent-deep)]">{t('Loading…')}</span>}
                        </div>
                        <p className="text-[10.5px] text-[var(--glass-muted)] truncate mt-0.5">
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
                          className="desktop-danger desktop-compact-btn"
                        >
                          {t('Confirm')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="desktop-secondary desktop-compact-btn"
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
                        className="desktop-icon-btn desktop-icon-danger"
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
    </section>
  );
}
