/**
 * AiMotionStudio — Natural-language AI custom 3D motion generator and AI choreography
 * composer cards embedded inside the Dance Motion Library panel.
 *
 * CALLING SPEC:
 *   <AiMotionGenerator busy syncMusic onPreview onStop onRun /> -> JSX.Element
 *   <AiChoreographyBar busy syncMusic catalog prompt onPromptChange onComposed onPreview onRun /> -> JSX.Element
 *   Side effects: Calls window.terpsi.generateAiMotion / composeAiChoreography / importMotion.
 */
import { useState } from 'react';
import { Play, Sparkles, Wand2 } from 'lucide-react';
import { useI18n } from '../i18n';
import type { MotionImport, SequenceDraft } from '../types/motions';

export interface MoveCatalogItem {
  id: string;
  label: string;
  tag?: string;
}

interface AiMotionGeneratorProps {
  busy: boolean;
  onPreview: (sequence: SequenceDraft, clip?: MotionImport, syncMusic?: boolean) => Promise<void>;
  onStop: () => void;
  onRun: (action: () => Promise<void>, message?: string) => Promise<void>;
}

export function AiMotionGenerator({ busy, onPreview, onStop, onRun }: AiMotionGeneratorProps) {
  const { t, locale } = useI18n();
  const [prompt, setPrompt] = useState('');
  const [generated, setGenerated] = useState<MotionImport | null>(null);

  const previewGenerated = (clip: MotionImport) => onPreview({
    name: clip.name,
    bpm: 120,
    loop: false,
    steps: [{
      motionId: 'motion-preview',
      beats: Math.min(32, Math.max(1, Math.round(clip.duration * 2))),
      transition: 0.25,
    }],
  }, clip, false);

  return (
    <div className="skill-details">
      <div className="settings-field">
        <label htmlFor="ai-motion-prompt" className="inline-flex items-center gap-1.5">
          <Sparkles size={14} aria-hidden="true" /> {t('AI Custom Motion Generator')}
        </label>
        <p className="settings-note">
          {t('Describe a custom 3D motion in natural language. Your configured Chat model converts it into standardized avatar keyframes ready to preview and save.')}
        </p>
        <textarea
          id="ai-motion-prompt"
          rows={2}
          maxLength={600}
          disabled={busy}
          value={prompt}
          placeholder={t('e.g. Raise both arms to cheer, spin 360 degrees playfully, then strike a peace pose')}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </div>
      <div className="settings-actions">
        <button
          type="button"
          className="desktop-primary"
          disabled={busy || !prompt.trim()}
          onClick={() => void onRun(async () => {
            const clip = await window.terpsi.generateAiMotion({ description: prompt.trim(), locale });
            setGenerated(clip);
            await previewGenerated(clip).catch(() => undefined);
          }, t('AI motion generated and previewing on stage.'))}
        >
          <Sparkles size={14} aria-hidden="true" /> {t('Generate Motion')}
        </button>
      </div>
      {generated && (
        <div className="skill-details">
          <label className="settings-field">
            <span>{t('Library Name')}</span>
            <input
              maxLength={80}
              value={generated.name}
              onChange={(event) => setGenerated({ ...generated, name: event.target.value })}
            />
          </label>
          <p className="settings-note">
            {t('{duration}s · {count} keyframes · Works on all avatars', {
              duration: generated.duration.toFixed(1),
              count: generated.poseKeyframes?.length ?? 0,
            })}
          </p>
          <div className="settings-actions">
            <button
              type="button"
              className="desktop-secondary"
              disabled={busy}
              onClick={() => void onRun(() => previewGenerated(generated))}
            >
              <Play size={14} aria-hidden="true" /> {t('Preview Motion')}
            </button>
            <button
              type="button"
              className="desktop-primary"
              disabled={busy || !generated.name.trim()}
              onClick={() => void onRun(async () => {
                await window.terpsi.importMotion(generated);
                setGenerated(null);
                setPrompt('');
              }, t('AI custom motion saved to library.'))}
            >
              {t('Save to Library')}
            </button>
            <button
              type="button"
              className="desktop-secondary"
              disabled={busy}
              onClick={() => {
                setGenerated(null);
                onStop();
              }}
            >
              {t('Discard')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface AiChoreographyBarProps {
  busy: boolean;
  syncMusic: boolean;
  catalog: MoveCatalogItem[];
  prompt: string;
  onPromptChange: (prompt: string) => void;
  onComposed: (draft: SequenceDraft) => void;
  onPreview: (sequence: SequenceDraft, clip?: MotionImport, syncMusic?: boolean) => Promise<void>;
  onRun: (action: () => Promise<void>, message?: string) => Promise<void>;
}

export function AiChoreographyBar({
  busy,
  syncMusic,
  catalog,
  prompt,
  onPromptChange,
  onComposed,
  onPreview,
  onRun,
}: AiChoreographyBarProps) {
  const { t, locale } = useI18n();

  return (
    <div className="skill-details">
      <div className="settings-field">
        <label htmlFor="ai-choreo-prompt" className="inline-flex items-center gap-1.5">
          <Wand2 size={14} aria-hidden="true" /> {t('AI Natural-Language Choreography')}
        </label>
        <p className="settings-note">
          {t('Describe the stage vibe, tempo, or sequence. AI picks from preset, built-in, and your custom motions—then previews it so you can tweak or save.')}
        </p>
        <textarea
          id="ai-choreo-prompt"
          rows={2}
          maxLength={800}
          disabled={busy}
          value={prompt}
          placeholder={t('e.g. 124 BPM energetic idol stage: wave hello, popping & waacking combo, spin turn, and finish with heart hands')}
          onChange={(event) => onPromptChange(event.target.value)}
        />
      </div>
      <div className="settings-actions">
        <button
          type="button"
          className="desktop-primary"
          disabled={busy || !prompt.trim()}
          onClick={() => void onRun(async () => {
            const composed = await window.terpsi.composeAiChoreography({
              description: prompt.trim(),
              locale,
              catalog,
            });
            onComposed(composed);
            await onPreview(composed, undefined, syncMusic).catch(() => undefined);
          }, t('AI choreography drafted and previewing. You can fine-tune steps below before saving.'))}
        >
          <Wand2 size={14} aria-hidden="true" /> {t('AI Compose & Preview')}
        </button>
      </div>
    </div>
  );
}
