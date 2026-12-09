/**
 * useCustomAvatars — Manages persistent imported 3D models (list, import, switch, delete, startup restore).
 *
 * CALLING SPEC:
 *   const avatarOps = useCustomAvatars({
 *     bridge, stageRef, activeCustomAvatarId,
 *     onSetActiveCustomAvatarId, onSetBuiltInAvatarId,
 *     onWake, onRecordAvatar, onNotice,
 *   });
 *   Side effects: Loads/saves/removes custom model binaries via bridge IPC and drives stageRef load/action.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AVATAR_FILE_BYTES, AVATAR_FILE_MIB } from '../../desktop/motion-format.mjs';
import type { DesktopBridge } from '../desktop';
import type { TerpsiStageHandle } from '../scene/TerpsiStage';
import { AvatarPreparationError, type AvatarMotionSupport } from '../scene/externalAvatar';
import { translateText } from '../i18n';
import type { AvatarId, CustomAvatarEntry } from '../types/terpsi';

interface UseCustomAvatarsOptions {
  bridge: DesktopBridge;
  stageRef: React.MutableRefObject<TerpsiStageHandle | null>;
  activeCustomAvatarId: string | null;
  onSetActiveCustomAvatarId: (id: string | null) => void;
  onSetBuiltInAvatarId: (id: Exclude<AvatarId, 'custom'>) => void;
  onWake: () => void;
  onRecordAvatar: (name: string) => void;
  onNotice: (text: string, isError?: boolean) => void;
}

const MOTION_NOTICE: Record<AvatarMotionSupport, string> = {
  full: 'Full-body rig matched. You can preview wave, bow, and dances.',
  partial: 'Partial skeleton matched. Preset actions will drive the matched joints.',
  static: 'Ready for display and full-body turning. Waving, bowing, and dances require a recognizable skinned rig.',
};

export function useCustomAvatars({
  bridge,
  stageRef,
  activeCustomAvatarId,
  onSetActiveCustomAvatarId,
  onSetBuiltInAvatarId,
  onWake,
  onRecordAvatar,
  onNotice,
}: UseCustomAvatarsOptions) {
  const [customAvatars, setCustomAvatars] = useState<CustomAvatarEntry[]>([]);
  const [loadingCustomAvatarId, setLoadingCustomAvatarId] = useState<string | null>(null);
  const [avatarStatus, setAvatarStatus] = useState<{ text: string; isError: boolean } | null>(null);
  const busyRef = useRef(false);
  const initialActiveIdRef = useRef(activeCustomAvatarId);
  const report = useCallback((text: string, isError = false) => {
    setAvatarStatus({ text, isError });
    onNotice(text, isError);
  }, [onNotice]);

  useEffect(() => {
    let cancelled = false;
    const restoreId = initialActiveIdRef.current;
    if (restoreId) busyRef.current = true;
    void bridge.listCustomAvatars().then(async (items) => {
      if (cancelled) return;
      setCustomAvatars(items);
      if (!restoreId) return;
      const target = items.find((item) => item.id === restoreId);
      if (!target) {
        busyRef.current = false;
        onSetActiveCustomAvatarId(null);
        return;
      }
      setLoadingCustomAvatarId(target.id);
      try {
        const loaded = await bridge.readCustomAvatar(target.id);
        if (cancelled) return;
        if (!stageRef.current) {
          onSetActiveCustomAvatarId(null);
          return;
        }
        const { fileName, quarterTurns } = loaded.entry;
        const motion = await stageRef.current.loadCustomModel({ name: fileName, bytes: loaded.bytes, quarterTurns });
        if (!cancelled) setAvatarStatus({ text: translateText(MOTION_NOTICE[motion]), isError: false });
      } catch {
        if (!cancelled) onSetActiveCustomAvatarId(null);
      } finally {
        busyRef.current = false;
        if (!cancelled) setLoadingCustomAvatarId(null);
      }
    }, () => {
      busyRef.current = false;
      if (cancelled || !restoreId) return;
      onSetActiveCustomAvatarId(null);
    });
    return () => {
      cancelled = true;
      busyRef.current = false;
    };
  }, [bridge, onSetActiveCustomAvatarId, stageRef]);

  const selectBuiltInAvatar = useCallback(
    (id: Exclude<AvatarId, 'custom'>) => {
      if (busyRef.current) return;
      onWake();
      setAvatarStatus(null);
      onSetBuiltInAvatarId(id);
      onRecordAvatar(id);
      stageRef.current?.triggerAction('spin', 'happy', 1.4);
    },
    [onRecordAvatar, onSetBuiltInAvatarId, onWake, stageRef],
  );

  const importModel = useCallback(
    async (file: File) => {
      const stage = stageRef.current;
      if (!stage || busyRef.current) return;
      if (file.size > AVATAR_FILE_BYTES) {
        report(translateText('A single model file cannot exceed {max} MB.', { max: AVATAR_FILE_MIB }), true);
        return;
      }
      if (file.size === 0) {
        report(translateText('The model file is empty.'), true);
        return;
      }
      busyRef.current = true;
      try {
        onWake();
        report(translateText('Processing 3D model "{name}"...', { name: file.name }));
        const bytes = new Uint8Array(await file.arrayBuffer());
        let saved: Awaited<ReturnType<DesktopBridge['saveCustomAvatar']>> | undefined;
        const motion = await stage.loadCustomModel({ name: file.name, bytes }, async () => {
          saved = await bridge.saveCustomAvatar({ fileName: file.name, bytes });
        });
        if (!saved) throw new Error(translateText('Failed to save the imported model.'));
        const { entry, items } = saved;
        setCustomAvatars(items);
        onSetActiveCustomAvatarId(entry.id);
        onRecordAvatar(entry.name);
        if (motion !== 'static') stage.triggerAction('wave', 'excited', 2.2);
        report(translateText('Imported "{name}". {detail}', { name: entry.name, detail: translateText(MOTION_NOTICE[motion]) }));
      } catch (error) {
        const msg = error instanceof Error && (error instanceof AvatarPreparationError || /仅支持|内容为空|不能超过|最多保存|only supports|empty|exceed|at most/i.test(error.message))
          ? error.message
          : translateText('Failed to load model. Please use a self-contained VRM, GLB, or glTF file.');
        report(msg, true);
      } finally {
        busyRef.current = false;
      }
    },
    [bridge, onRecordAvatar, onSetActiveCustomAvatarId, onWake, report, stageRef],
  );

  const selectCustomAvatar = useCallback(
    async (id: string) => {
      const stage = stageRef.current;
      if (!stage || busyRef.current) return;
      busyRef.current = true;
      setLoadingCustomAvatarId(id);
      try {
        onWake();
        const loaded = await bridge.readCustomAvatar(id);
        const { fileName, quarterTurns } = loaded.entry;
        const motion = await stage.loadCustomModel({ name: fileName, bytes: loaded.bytes, quarterTurns });
        onSetActiveCustomAvatarId(loaded.entry.id);
        onRecordAvatar(loaded.entry.name);
        if (motion !== 'static') stage.triggerAction('wave', 'happy', 2.0);
        report(translateText('Switched to "{name}". {detail}', { name: loaded.entry.name, detail: translateText(MOTION_NOTICE[motion]) }));
      } catch {
        report(translateText('Failed to load custom model. Please verify the file or re-import it.'), true);
      } finally {
        busyRef.current = false;
        setLoadingCustomAvatarId(null);
      }
    },
    [bridge, onRecordAvatar, onSetActiveCustomAvatarId, onWake, report, stageRef],
  );

  const rotateCustomAvatar = useCallback(async () => {
    const stage = stageRef.current;
    const id = activeCustomAvatarId;
    const entry = customAvatars.find((item) => item.id === id);
    if (!id || !entry || !stage || busyRef.current) return;
    busyRef.current = true;
    setLoadingCustomAvatarId(id);
    try {
      onWake();
      const quarterTurns = (entry.quarterTurns + 1) % 4;
      const motion = await stage.rotateCustomModel(quarterTurns, async () => {
        setCustomAvatars(await bridge.setCustomAvatarQuarterTurns({ id, quarterTurns }));
      });
      report(translateText('Adjusted orientation for "{name}". {detail}', { name: entry.name, detail: translateText(MOTION_NOTICE[motion]) }));
    } catch {
      report(translateText('Unable to adjust model orientation. Please try again later.'), true);
    } finally {
      setLoadingCustomAvatarId(null);
      busyRef.current = false;
    }
  }, [activeCustomAvatarId, bridge, customAvatars, onWake, report, stageRef]);

  const deleteCustomAvatar = useCallback(
    async (id: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        const remaining = await bridge.removeCustomAvatar(id);
        setCustomAvatars(remaining);
        if (activeCustomAvatarId === id) {
          onSetActiveCustomAvatarId(null);
        }
        report(translateText('Removed custom model from the list.'));
      } catch {
        report(translateText('Failed to remove model. Please try again later.'), true);
      } finally {
        busyRef.current = false;
      }
    },
    [activeCustomAvatarId, bridge, onSetActiveCustomAvatarId, report],
  );

  return {
    customAvatars,
    loadingCustomAvatarId,
    avatarStatus,
    selectBuiltInAvatar,
    importModel,
    selectCustomAvatar,
    rotateCustomAvatar,
    deleteCustomAvatar,
  } as const;
}
