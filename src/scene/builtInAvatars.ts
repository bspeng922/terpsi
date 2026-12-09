import hitoriUrl from '../assets/avatars/hitori.glb?url';
import lacrimosaUrl from '../assets/avatars/lacrimosa.glb?url';
import nanallyUrl from '../assets/avatars/nanally.glb?url';
import shibahuUrl from '../assets/avatars/shibahu.glb?url';
import type { BuiltInAvatarId } from '../types/terpsi';

export const BUILT_IN_AVATARS: Record<BuiltInAvatarId, { name: string; url: string; accent: string }> = {
  lacrimosa: { name: 'Lacrimosa', url: lacrimosaUrl, accent: '#805b93' },
  shibahu: { name: 'Shibahu', url: shibahuUrl, accent: '#419788' },
  hitori: { name: '后藤一里', url: hitoriUrl, accent: '#bf6c91' },
  nanally: { name: 'Nanally', url: nanallyUrl, accent: '#dc546a' },
};
