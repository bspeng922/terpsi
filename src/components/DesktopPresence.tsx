import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n';

export type DesktopPresencePhase = 'enter' | 'exit';

const SPARK_POSITIONS = [
  [14, 48], [23, 31], [25, 72], [34, 83], [38, 24],
  [62, 28], [73, 76], [77, 34], [85, 49], [88, 63],
] as const;

export function DesktopPresence({ phase, petName, onFinish }: {
  phase: DesktopPresencePhase;
  petName: string;
  onFinish: (phase: DesktopPresencePhase) => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const animations = ref.current?.getAnimations() ?? [];
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
      if (active) onFinish(phase);
    });
    return () => { active = false; };
  }, [onFinish, phase]);

  return (
    <div className="desktop-presence">
      <div className="desktop-presence-light" aria-hidden="true">
        <div className="desktop-presence-orbit" />
        <div className="desktop-presence-sparks">
          {SPARK_POSITIONS.map(([left, top]) => (
            <span key={left} style={{ left: `${left}%`, top: `${top}%` }} />
          ))}
        </div>
      </div>
      <div ref={ref} className="desktop-presence-caption" role="status">
        <span className="desktop-presence-name">{petName}</span>
        <span>{phase === 'enter' ? t('I am here!') : t('See you next time!')}</span>
      </div>
    </div>
  );
}
