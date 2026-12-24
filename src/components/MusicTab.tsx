import { useRef, useSyncExternalStore, type CSSProperties } from 'react';
import { Disc3, Headphones, Mic, Pause, Play, Radio, SkipForward, Sparkles, Upload, Volume2 } from 'lucide-react';
import { STUDIO_TRACKS } from '../audio/musicEngine';
import type { SystemAudioStatus } from '../desktop';
import { getRoutineDisplayLabel, getStageDisplayLabel } from '../engine/danceStateMachine';
import { useI18n } from '../i18n';
import type { AudioSourceMode, TrackInfo } from '../types/terpsi';
import type { createMusicTelemetryStore } from '../utils/musicTelemetry';

export type MusicTelemetry = Pick<ReturnType<typeof createMusicTelemetryStore>, 'subscribe' | 'getSnapshot' | 'getPlayback'>;

interface MusicTabProps {
  currentTrack: TrackInfo;
  audioMode: AudioSourceMode;
  telemetry: MusicTelemetry;
  visible: boolean;
  supportsSystemAudio: boolean;
  systemAudioStatus: SystemAudioStatus;
  platform: string | null;
  volume: number;
  onSelectTrack: (trackId: string) => void;
  onTogglePlay: () => void;
  onVolumeChange: (v: number) => void;
  onUploadAudio: (file: File) => void;
  onToggleMic: () => void;
  onToggleSystem: () => void;
  onUseSynth: () => void;
  onRequestCommentary: () => void;
}

const SYSTEM_STATUS_LABELS: Record<SystemAudioStatus, string> = {
  idle: 'Audio capture paused while resting.',
  starting: 'Connecting to system audio…',
  ready: 'Waiting for system audio playback.',
  waiting: 'Waiting for an active audio output device…',
  unavailable: 'System audio capture unavailable. Retry or switch source.',
};
const ROUTINE_LABEL_KEYS: Record<string, string> = {
  idle_breathe: 'Idle Breath',
  intro_headset: 'Headphones On',
  groove_sway: 'Light Sway',
  groove_step: 'Beat Step',
  groove_combo: '8-Beat Combo',
  chorus_idol: 'Idol Stage',
  chorus_funk: 'City Funk',
  chorus_spin: 'Muse Spin',
  outro_bow: 'Curtain Bow',
};
const subscribeWhileHidden = () => () => {};

export function MusicTab({
  currentTrack,
  audioMode,
  telemetry,
  visible,
  supportsSystemAudio,
  systemAudioStatus,
  platform,
  volume,
  onSelectTrack,
  onTogglePlay,
  onVolumeChange,
  onUploadAudio,
  onToggleMic,
  onToggleSystem,
  onUseSynth,
  onRequestCommentary,
}: MusicTabProps) {
  const { t, localizeDanceStage } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const playback = useSyncExternalStore(visible ? telemetry.subscribe : subscribeWhileHidden, telemetry.getPlayback);
  const systemSelected = audioMode === 'system';
  const micSelected = audioMode === 'mic';
  const liveAudio = systemSelected || micSelected;
  const synthSelected = audioMode === 'synth' || audioMode === 'file';
  const macAudioStatus: Partial<Record<SystemAudioStatus, string>> = {
    starting: 'Connecting to system audio. Allow macOS audio capture permission if prompted.',
    unavailable: 'Allow Terpsi in macOS System Settings → Privacy → Screen & System Audio Recording.',
  };
  const systemStatus = t((platform === 'darwin' ? macAudioStatus[systemAudioStatus] : undefined) ?? SYSTEM_STATUS_LABELS[systemAudioStatus]);

  const statusText = systemSelected
    ? systemAudioStatus === 'ready' && playback.isPlaying
      ? t('Dancing to live system audio.')
      : systemStatus
    : micSelected
      ? t('Capturing ambient sound via microphone.')
      : t('Playing {title} · {bpm} BPM', { title: currentTrack.title, bpm: audioMode === 'file' ? playback.bpm : currentTrack.bpm });

  const handleNextTrack = () => {
    const index = STUDIO_TRACKS.findIndex((track) => track.id === currentTrack.id);
    const next = STUDIO_TRACKS[(index + 1) % STUDIO_TRACKS.length];
    onSelectTrack(next.id);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Top: Audio source selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--glass-divider)]">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-semibold text-[var(--glass-muted)]">{t('Audio Source')}</span>
          <div className="settings-segmented" role="group" aria-label={t('Audio Source')}>
            <button
              type="button"
              aria-pressed={synthSelected}
              onClick={onUseSynth}
            >
              <Disc3 size={13} aria-hidden="true" /> {t('Built-in Tracks')}
            </button>
            <button
              type="button"
              aria-pressed={systemSelected}
              disabled={!supportsSystemAudio}
              onClick={onToggleSystem}
            >
              <Headphones size={13} aria-hidden="true" /> {t('System Audio')}
            </button>
            <button
              type="button"
              aria-pressed={micSelected}
              onClick={onToggleMic}
            >
              <Mic size={13} aria-hidden="true" /> {t('Microphone')}
            </button>
          </div>
        </div>
        <p className="text-xs text-[var(--glass-muted)] flex items-center gap-1.5" role="status">
          {liveAudio && <Radio size={12} className={playback.isPlaying ? 'text-[#1e874c]' : ''} aria-hidden="true" />}
          {statusText}
        </p>
      </div>

      {/* Middle: Playback & Spectrum Card */}
      <div className="settings-well p-3.5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[var(--glass-text)] truncate flex items-center gap-1.5">
              <Disc3 className="w-4 h-4 text-[var(--glass-accent)] shrink-0" aria-hidden="true" />
              <span className="truncate">{systemSelected ? t('System Audio') : micSelected ? t('Live Microphone') : currentTrack.title}</span>
            </p>
            <p className="text-xs mt-0.5 font-mono-tabular text-[var(--glass-muted)]">
              {localizeDanceStage(playback.stage, getStageDisplayLabel(playback.stage))} · {t(ROUTINE_LABEL_KEYS[playback.routine] ?? getRoutineDisplayLabel(playback.routine))} ·{' '}
              {playback.timeScale.toFixed(2)}x
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {!liveAudio && (
              <button type="button" className="desktop-secondary desktop-compact-btn" onClick={onTogglePlay}>
                {playback.isPlaying ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                {playback.isPlaying ? t('Pause') : t('Play')}
              </button>
            )}
            <button
              type="button"
              onClick={handleNextTrack}
              aria-label={t('Next')}
              className="desktop-secondary desktop-compact-btn"
            >
              <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
              {t('Next')}
            </button>
            <button
              type="button"
              onClick={onRequestCommentary}
              disabled={liveAudio}
              title={liveAudio ? t('Local Audio') : undefined}
              className="desktop-secondary desktop-compact-btn"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--glass-accent)]" aria-hidden="true" />
              {t('AI Review')}
            </button>
          </div>
        </div>

        <SpectrumMeters telemetry={telemetry} visible={visible} />

        <label className="flex items-center gap-2.5 pt-0.5">
          <Volume2 className="w-3.5 h-3.5 shrink-0 text-[var(--glass-muted)]" aria-hidden="true" />
          <span className="text-xs text-[var(--glass-muted)] shrink-0">{t('Volume')}</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={volume}
            disabled={liveAudio}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            style={{ '--range-progress': `${volume * 100}%` } as CSSProperties}
            className="terpsi-range w-full"
          />
          <span className="text-xs font-mono-tabular text-[var(--glass-muted)] w-9 text-right">{Math.round(volume * 100)}%</span>
        </label>
      </div>

      {/* Bottom: Track Library */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--glass-muted)]">{t('Built-in Groove Tracks · Click to Dance')}</span>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadAudio(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="desktop-secondary desktop-compact-btn"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              {t('Import Audio')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {STUDIO_TRACKS.map((track) => {
            const isActive = audioMode === 'synth' && currentTrack.id === track.id;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => onSelectTrack(track.id)}
                aria-pressed={isActive}
                className="settings-choice min-w-0"
              >
                <span className="min-w-0 w-full">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{track.title}</span>
                    <span className="text-[11px] font-mono-tabular shrink-0 text-[var(--glass-muted)]">{track.bpm}</span>
                  </span>
                  <span className="block text-[11px] mt-0.5 truncate text-[var(--glass-muted)]">{track.genre}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SpectrumMeters({ telemetry, visible }: Pick<MusicTabProps, 'telemetry' | 'visible'>) {
  const { t } = useI18n();
  const { audioFrame } = useSyncExternalStore(visible ? telemetry.subscribe : subscribeWhileHidden, telemetry.getSnapshot);
  return (
    <div className="grid grid-cols-3 gap-3">
      {[
        { label: t('Bass'), val: audioFrame.bass },
        { label: t('Mid'), val: audioFrame.mid },
        { label: t('High'), val: audioFrame.high },
      ].map((band) => (
        <div key={band.label}>
          <div className="flex justify-between text-[11px] font-mono-tabular text-[var(--glass-muted)]">
            <span>{band.label}</span>
            <span>{Math.round(band.val * 100)}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full overflow-hidden bg-[var(--glass-divider)]">
            <div
              className="h-full [background:var(--glass-primary)] motion-safe:transition-transform duration-75 origin-left"
              style={{ transform: `scaleX(${Math.max(0.04, band.val)})` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
