import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Footprints, Play, Trash2, Upload } from 'lucide-react';
import { MAX_SEQUENCE_STEPS, MOTION_FILE_BYTES, MOTION_FILE_MIB } from '../../desktop/motion-format.mjs';
import { BUILTIN_MOTION_CLIPS } from '../scene/builtInMotions';
import { useI18n } from '../i18n';
import { inspectMotionFile } from '../scene/motionImport';
import { STREET_ACTION_IDS, STREET_SEQUENCE_ID } from '../scene/choreography';
import { ACTION_CATEGORIES, PRESET_ACTIONS } from '../scene/presetActions';
import type { DanceSequence, MotionBone, MotionImport, MotionLibrary, SequenceDraft, SequenceStep } from '../types/motions';
import { AiChoreographyBar, AiMotionGenerator, type MoveCatalogItem } from './AiMotionStudio';
import { StyledSelect, type SelectOption } from './settings/StyledSelect';

const QUICK_PREVIEW_MOVES = PRESET_ACTIONS.filter(({ id }) => STREET_ACTION_IDS.includes(id));
const BONE_LABELS: Record<MotionBone, string> = {
  hips: 'Hips', spine: 'Spine', chest: 'Chest', upperChest: 'Upper Chest', neck: 'Neck', head: 'Head',
  leftShoulder: 'Left Shoulder', rightShoulder: 'Right Shoulder',
  leftUpperArm: 'Left Upper Arm', leftLowerArm: 'Left Forearm', leftHand: 'Left Hand',
  rightUpperArm: 'Right Upper Arm', rightLowerArm: 'Right Forearm', rightHand: 'Right Hand',
  leftUpperLeg: 'Left Thigh', leftLowerLeg: 'Left Shin', leftFoot: 'Left Foot',
  rightUpperLeg: 'Right Thigh', rightLowerLeg: 'Right Shin', rightFoot: 'Right Foot',
  leftToes: 'Left Toes', rightToes: 'Right Toes',
};

export interface DanceLibraryProps {
  data: MotionLibrary | null;
  error: string;
  bones: MotionBone[];
  concertId: string | null;
  onConcertChange: (id: string | null) => void;
  onPreview: (sequence: SequenceDraft, clip?: MotionImport, syncMusic?: boolean) => Promise<void>;
  onPlay: (id: string, syncMusic?: boolean) => Promise<void>;
  onStop: () => void;
}

type Draft = SequenceDraft & Partial<Pick<DanceSequence, 'id' | 'revision'>>;
const newStep = (): SequenceStep => ({ motionId: STREET_ACTION_IDS[0], beats: 4, transition: 0.5 });
const EMPTY_DRAFT: Draft = { name: '', bpm: 120, loop: true, steps: [newStep()] };

export function DanceLibrary({ data, error, bones, concertId, onConcertChange, onPreview, onPlay, onStop }: DanceLibraryProps) {
  const { t, localizeActionCategory, localizeBuiltinMotion, localizeActionLabel } = useI18n();
  const clipSelectId = useId();
  const concertSelectId = useId();
  const choreographyHeadingId = useId();
  const bridge = window.terpsi;
  const picker = useRef<HTMLInputElement>(null);
  const routineName = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<ReturnType<typeof inspectMotionFile> | null>(null);
  const [candidate, setCandidate] = useState<MotionImport | null>(null);
  const [clipIndex, setClipIndex] = useState(0);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [originalDraft, setOriginalDraft] = useState(EMPTY_DRAFT);
  const [draftKey, setDraftKey] = useState(0);
  const [choreographyPrompt, setChoreographyPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [syncMusic, setSyncMusic] = useState(true);

  const categoryLabels = useMemo(() => Object.fromEntries(
    ACTION_CATEGORIES.map(({ id, label }) => [id, localizeActionCategory(id, label)]),
  ), [localizeActionCategory]);

  const moveOptions = useMemo<SelectOption[]>(() => [
    ...BUILTIN_MOTION_CLIPS.map(({ id, name, description, duration }) => ({
      value: id,
      label: localizeBuiltinMotion(id, name, description).name,
      badge: `${duration.toFixed(1)}s`,
    })),
    ...(data?.clips.map(({ id, name, duration, format }) => ({
      value: id,
      label: name,
      badge: `${format.toUpperCase()} · ${duration.toFixed(1)}s`,
    })) ?? []),
    ...PRESET_ACTIONS.map(({ id, label, category }) => ({
      value: id,
      label: localizeActionLabel(id, label),
      badge: categoryLabels[category] ?? t('Preset'),
    })),
  ], [categoryLabels, data?.clips, localizeActionLabel, localizeBuiltinMotion, t]);

  const aiCatalog = useMemo<MoveCatalogItem[]>(() => [
    ...(data?.clips.map(({ id, name, format, description }) => ({
      id,
      label: description ? `${name}: ${description.slice(0, 48)}` : name,
      tag: format === 'ai' ? 'custom-ai' : 'custom-clip',
    })) ?? []),
    ...BUILTIN_MOTION_CLIPS.map(({ id, name, description }) => ({
      id,
      label: localizeBuiltinMotion(id, name, description).name,
      tag: 'builtin-showcase',
    })),
    ...PRESET_ACTIONS.map(({ id, label, category }) => ({
      id,
      label: localizeActionLabel(id, label),
      tag: category,
    })),
  ], [data?.clips, localizeActionLabel, localizeBuiltinMotion]);

  const concertOptions = useMemo<SelectOption[]>(() => [
    { value: '', label: t('Freestyle to Music') },
    { value: STREET_SEQUENCE_ID, label: t('Street Showcase'), badge: t('Built-in') },
    ...(data?.sequences.map(({ id, name }) => ({
      value: id,
      label: name,
      badge: t('Custom'),
    })) ?? []),
  ], [data?.sequences, t]);

  const fileClipOptions = useMemo<SelectOption[]>(() => (
    file?.names.map((name, index) => ({ value: String(index), label: name })) ?? []
  ), [file]);
  const seen = new Set(bones);
  const candidateBones = candidate?.tracks.flatMap(({ bone }) => bone === 'lift' || bone === 'rootPos' ? [] : [bone]) ?? [];
  const matched = candidateBones.filter((bone) => seen.has(bone));
  const missing = candidateBones.filter((bone) => !seen.has(bone));

  async function perform(action: () => Promise<void>, message = '') {
    setBusy(true);
    setStatus('');
    try {
      await action();
      setStatus(message);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t('Motion action did not complete.'));
    } finally {
      setBusy(false);
    }
  }

  function select(index: number, source = file) {
    setClipIndex(index);
    setCandidate(null);
    if (source) setCandidate(source.read(index));
  }

  function stepChange(index: number, patch: Partial<SequenceStep>) {
    setDraft((value) => ({ ...value, steps: value.steps.map((item, i) => i === index ? { ...item, ...patch } : item) }));
  }

  function reorder(index: number, offset: number) {
    setDraft((value) => {
      const steps = [...value.steps];
      [steps[index], steps[index + offset]] = [steps[index + offset], steps[index]];
      return { ...value, steps };
    });
  }

  function startDraft(value: Draft) {
    setOriginalDraft(value);
    setDraft(value);
    // Reset the motion pickers when replacing the draft.
    setDraftKey((key) => key + 1);
  }

  function clearDraft() {
    if (!routineName.current) return;
    startDraft(EMPTY_DRAFT);
    setChoreographyPrompt('');
    onStop();
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !data) return;
    void perform(async () => {
      await bridge.saveDanceSequence(draft);
      clearDraft();
    }, t('Routine saved.'));
  }

  return (
    <section className="settings-section" aria-label={t('Dance Motion Library')}>
      <div className="settings-section-head">
        <div>
          <h2 className="settings-heading"><Footprints size={17} aria-hidden="true" /> {t('Dance Motion Library')}</h2>
          <p className="settings-note">{t('Preview motions on the current avatar or sequence clips into beat-synced choreography.')}</p>
        </div>
        <button type="button" className="desktop-secondary" disabled={busy} onClick={() => picker.current?.click()}>
          <Upload size={15} aria-hidden="true" /> {t('Import VRMA / GLB / BVH / VMD')}
        </button>
        <input ref={picker} type="file" accept=".vrma,.glb,.bvh,.vmd" hidden onChange={(event) => {
          const source = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!source) return;
          setFile(null);
          setCandidate(null);
          void perform(async () => {
            if (source.size > MOTION_FILE_BYTES) throw new Error(t('Please choose a motion file under {max} MiB.', { max: MOTION_FILE_MIB }));
            const document = inspectMotionFile(source.name, await source.arrayBuffer());
            setFile(document);
            select(0, document);
          });
        }} />
      </div>

      {file && (
        <div className="skill-details">
          <div className="settings-field">
            <label htmlFor={clipSelectId}>{t('Source Motion Clip')}</label>
            <StyledSelect
              id={clipSelectId}
              value={String(clipIndex)}
              disabled={busy}
              options={fileClipOptions}
              onChange={(value) => {
                const index = Number(value);
                void perform(async () => select(index));
              }}
            />
          </div>
          {candidate && <>
            <label className="settings-field">
              <span>{t('Library Name')}</span>
              <input maxLength={80} value={candidate.name} onChange={(event) => setCandidate({ ...candidate, name: event.target.value })} />
            </label>
            <p className="settings-note">
              {t('{duration}s · Matched {matched}/{total} bones on current avatar', {
                duration: candidate.duration.toFixed(1),
                matched: matched.length,
                total: candidateBones.length,
              })}
            </p>
            {matched.length > 0 && <p className="settings-note">{t('Matched: {bones}', { bones: matched.map((bone) => t(BONE_LABELS[bone])).join(', ') })}</p>}
            {missing.length > 0 && <p className="settings-note">{t('Missing: {bones}', { bones: missing.map((bone) => t(BONE_LABELS[bone])).join(', ') })}</p>}
          </>}
          <div className="settings-actions">
            <button type="button" className="desktop-secondary" disabled={busy || !candidate || !matched.length}
              onClick={() => candidate && void perform(() => onPreview({
                name: candidate.name, bpm: 120,
                loop: false, steps: [{ motionId: 'motion-preview', beats: Math.min(32, Math.max(1, Math.round(candidate.duration * 2))), transition: 0.25 }],
              }, candidate, false))}>{t('Preview Clip')}</button>
            <button type="button" className="desktop-primary" disabled={busy || !candidate?.name.trim()}
              onClick={() => candidate && void perform(async () => {
                await bridge.importMotion(candidate);
                setFile(null);
                setCandidate(null);
              })}>{t('Save to Library')}</button>
            <button type="button" className="desktop-secondary" onClick={() => {
              setFile(null);
              setCandidate(null);
              onStop();
            }}>{t('Cancel')}</button>
          </div>
        </div>
      )}

      <AiMotionGenerator busy={busy} onPreview={onPreview} onStop={onStop} onRun={perform} />

      <div className="skill-actions">
        <label className="settings-note"><input type="checkbox" checked={syncMusic} onChange={(event) => setSyncMusic(event.target.checked)} /> {t('Sync preview to music')}</label>
        <button type="button" className="desktop-secondary" onClick={onStop}>{t('Stop Preview')}</button>
      </div>
      <div className="skill-actions">
        {BUILTIN_MOTION_CLIPS.map((clip) => {
          const loc = localizeBuiltinMotion(clip.id, clip.name, clip.description);
          return (
            <button key={clip.id} type="button" className="desktop-primary" disabled={busy}
              title={loc.name}
              onClick={() => void perform(() => onPlay(clip.id, syncMusic))}>
              {loc.name}
            </button>
          );
        })}
        {QUICK_PREVIEW_MOVES.map(({ id, label }) => {
          const locLabel = localizeActionLabel(id, label);
          return (
            <button key={id} type="button" className="desktop-secondary" disabled={busy}
              onClick={() => void perform(() => onPlay(id, syncMusic))}>{locLabel}</button>
          );
        })}
      </div>
      {data?.clips.map((clip) => (
        <div className="settings-row" key={clip.id}>
          <div className="settings-row-copy min-w-0">
            <strong className="settings-row-title break-words">{clip.name}</strong>
            <span className="settings-note break-all">
              {clip.format === 'ai'
                ? `AI · ${clip.duration.toFixed(1)}s · ${t('Universal')}`
                : `${clip.format.toUpperCase()} · ${clip.duration.toFixed(1)}s · ${clip.bones.filter((bone) => seen.has(bone)).length}/${clip.bones.length}`}
            </span>
            {clip.description && <span className="settings-note break-words">{clip.description}</span>}
            <span className="settings-note break-all">{clip.id}</span>
          </div>
          <div className="settings-actions">
            <button type="button" className="desktop-secondary" disabled={busy || (clip.format !== 'ai' && !clip.bones.some((bone) => seen.has(bone)))}
              onClick={() => void perform(() => onPlay(clip.id, syncMusic))}>{t('Preview')}</button>
            <button type="button" className="desktop-secondary" disabled={busy} onClick={() => void perform(() => bridge.deleteMotion(clip.id))}>{t('Remove')}</button>
          </div>
        </div>
      ))}

      <h3 id={choreographyHeadingId} className="settings-heading">{t('Beat Choreography')}</h3>
      <AiChoreographyBar
        busy={busy}
        syncMusic={syncMusic}
        catalog={aiCatalog}
        prompt={choreographyPrompt}
        onPromptChange={setChoreographyPrompt}
        onComposed={startDraft}
        onPreview={onPreview}
        onRun={perform}
      />
      <div className="settings-field">
        <label htmlFor={concertSelectId}>{t('Fullscreen Concert Routine')}</label>
        <StyledSelect
          id={concertSelectId}
          value={concertId ?? ''}
          options={concertOptions}
          onChange={(value) => onConcertChange(value || null)}
        />
      </div>
      {data?.sequences.map((sequence) => (
        <div key={sequence.id} className="settings-row">
          <div className="settings-row-copy min-w-0">
            <strong className="settings-row-title break-words">{sequence.name}</strong>
            <span className="settings-note break-all">{sequence.id}</span>
          </div>
          <div className="settings-actions">
            <button type="button" className="desktop-secondary" disabled={busy} onClick={() => void perform(() => onPlay(sequence.id, syncMusic))}>{t('Preview')}</button>
            <button type="button" className="desktop-secondary" disabled={busy} onClick={() => {
              startDraft(sequence);
              setChoreographyPrompt('');
              setStatus('');
              routineName.current?.focus();
            }}>{t('Edit')}</button>
            <button type="button" className="desktop-secondary" disabled={busy} onClick={() => void perform(async () => {
              await bridge.deleteDanceSequence(sequence);
              if (concertId === sequence.id) onConcertChange(STREET_SEQUENCE_ID);
              if (draft.id === sequence.id) clearDraft();
            })}>{t('Remove')}</button>
          </div>
        </div>
      ))}

      <form className="skill-details" aria-labelledby={choreographyHeadingId} onSubmit={save}>
        {draft.id && <p className="settings-note">{t('Editing "{name}"', { name: originalDraft.name })}</p>}
        <div className="flex flex-wrap items-end gap-2 gap-x-3">
          <label className="settings-field grow basis-44 max-w-72">
            <span>{t('Routine Name')}</span>
            <input ref={routineName} required maxLength={80} disabled={busy} value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </label>
          <label className="settings-field w-[6.5rem] shrink-0">
            <span>{t('Fallback BPM')}</span>
            <input type="number" required min={45} max={240} disabled={busy} value={Number.isNaN(draft.bpm) ? '' : draft.bpm}
              onChange={(event) => setDraft({ ...draft, bpm: event.target.valueAsNumber })} />
          </label>
          <label className="settings-note inline-flex items-center gap-1.5 h-9 px-1 cursor-pointer whitespace-nowrap">
            <input type="checkbox" disabled={busy} checked={draft.loop} onChange={(event) => setDraft({ ...draft, loop: event.target.checked })} /> {t('Loop')}
          </label>
        </div>
        <div>
          {draft.steps.map((step, index) => (
            <fieldset className="choreography-step" key={`${draftKey}-${index}`} disabled={busy}>
              <legend className="sr-only">{t('Step {n}', { n: index + 1 })}</legend>
              <div className="choreography-step-main">
                <span className="choreography-step-number" aria-hidden="true">{index + 1}</span>
                <div className="choreography-step-motion">
                  <label className="sr-only" htmlFor={`${concertSelectId}-step-${index}`}>{t('Motion')}</label>
                  <StyledSelect
                    id={`${concertSelectId}-step-${index}`}
                    value={step.motionId}
                    options={moveOptions}
                    searchable
                    searchPlaceholder={t('Search motions…')}
                    onChange={(value) => stepChange(index, { motionId: value })}
                  />
                </div>
                <div className="choreography-step-actions">
                  <button
                    type="button"
                    className="desktop-icon-btn"
                    aria-label={t('Preview Step')}
                    title={t('Preview Step')}
                    onClick={() => {
                      const bpm = Number.isFinite(draft.bpm) ? Math.min(240, Math.max(45, Math.round(draft.bpm))) : 120;
                      const beats = Number.isFinite(step.beats) ? Math.min(32, Math.max(1, Math.round(step.beats))) : 4;
                      const maxTrans = Math.min(4, beats / 2);
                      const transition = Number.isFinite(step.transition) ? Math.min(maxTrans, Math.max(0, step.transition)) : 0.5;
                      void perform(() => onPreview({
                        name: draft.name || t('Step {n}', { n: index + 1 }),
                        bpm,
                        loop: false,
                        steps: [{ motionId: step.motionId, beats, transition }],
                      }, undefined, syncMusic));
                    }}
                  >
                    <Play size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="desktop-icon-btn"
                    aria-label={t('Move Up')}
                    title={t('Move Up')}
                    disabled={index === 0}
                    onClick={() => reorder(index, -1)}
                  >
                    <ArrowUp size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="desktop-icon-btn"
                    aria-label={t('Move Down')}
                    title={t('Move Down')}
                    disabled={index === draft.steps.length - 1}
                    onClick={() => reorder(index, 1)}
                  >
                    <ArrowDown size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="desktop-icon-btn desktop-icon-danger"
                    aria-label={t('Remove Step')}
                    title={t('Remove Step')}
                    disabled={draft.steps.length === 1}
                    onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, i) => i !== index) })}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="choreography-step-timing">
                <label className="settings-field">
                  <span>{t('Beats')}</span>
                  <input type="number" required min={1} max={32} value={Number.isNaN(step.beats) ? '' : step.beats}
                    onChange={(event) => stepChange(index, { beats: event.target.valueAsNumber })} />
                </label>
                <label className="settings-field">
                  <span>{t('Blend Beats')}</span>
                  <input type="number" required min={0} max={Math.min(4, (step.beats || 1) / 2)} step={0.25}
                    value={Number.isNaN(step.transition) ? '' : step.transition}
                    onChange={(event) => stepChange(index, { transition: event.target.valueAsNumber })} />
                </label>
              </div>
            </fieldset>
          ))}
        </div>
        <div className="settings-actions">
          <button type="button" className="desktop-secondary" disabled={busy || draft.steps.length >= MAX_SEQUENCE_STEPS}
            onClick={() => setDraft({ ...draft, steps: [...draft.steps, newStep()] })}>{t('Add Step')}</button>
          <button type="button" className="desktop-secondary" disabled={busy}
            onClick={() => {
              const sanitized: SequenceDraft = {
                ...draft,
                bpm: Number.isFinite(draft.bpm) ? Math.min(240, Math.max(45, Math.round(draft.bpm))) : 120,
                steps: draft.steps.map((s) => {
                  const beats = Number.isFinite(s.beats) ? Math.min(32, Math.max(1, Math.round(s.beats))) : 8;
                  const maxTrans = Math.min(4, beats / 2);
                  const transition = Number.isFinite(s.transition) ? Math.min(maxTrans, Math.max(0, s.transition)) : 0.5;
                  return { ...s, beats, transition };
                }),
              };
              void perform(() => onPreview(sanitized, undefined, syncMusic));
            }}>{t('Preview Routine')}</button>
          <button type="submit" className="desktop-primary" disabled={!data || busy}>
            {t(draft.id ? 'Save Changes' : 'Save Routine')}
          </button>
          {originalDraft !== EMPTY_DRAFT && (
            <button type="button" className="desktop-secondary" disabled={busy || draft === originalDraft} onClick={() => {
              startDraft(originalDraft);
              setStatus('');
              onStop();
              routineName.current?.focus();
            }}>{t('Restore Original')}</button>
          )}
          {draft !== EMPTY_DRAFT && (
            <button type="button" className="desktop-secondary" disabled={busy} onClick={() => {
              clearDraft();
              setStatus('');
              routineName.current?.focus();
            }}>{t(draft.id ? 'Cancel Editing' : 'Clear Draft')}</button>
          )}
        </div>
      </form>
      <p className="skill-status" role="status">{status || error}</p>
    </section>
  );
}
