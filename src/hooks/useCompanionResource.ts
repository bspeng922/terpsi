import { useEffect, useState } from 'react';
import type { CompanionChange } from '../desktop';
import { translateText } from '../i18n';
import { subscribeCompanionChanged } from '../utils/companionBus';

export function useCompanionResource<T>(load: () => Promise<T>, areas: readonly CompanionChange[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let sequence = 0;
    let disposed = false;
    function refresh() {
      const request = ++sequence;
      void load().then((value) => {
        if (disposed || request !== sequence) return;
        setData(value);
        setError('');
      }).catch((cause) => {
        if (disposed || request !== sequence) return;
        setError(cause instanceof Error ? cause.message : translateText('Unable to load data right now.'));
      });
    }
    const unsubscribe = subscribeCompanionChanged((area) => {
      if (areas.includes(area)) refresh();
    });
    refresh();
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [areas, load]);

  return { data, error };
}
