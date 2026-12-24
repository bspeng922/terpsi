import * as THREE from 'three';
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js';

// The stage owns a single WebGL context. Once a bundled texture is uploaded,
// keep only its original compressed bytes for recovery after context loss.
export async function prepareAvatarTextures(parser: GLTFParser) {
  if (typeof ImageBitmap === 'undefined' || THREE.Cache.enabled) return;

  // A bitmap shared by different textures may still be needed by another
  // sampler after the first upload. Leave those sources under loader ownership.
  const unique = new Map<ImageBitmap, THREE.Texture | null>();
  for (const asset of parser.associations.keys()) {
    if (!(asset instanceof THREE.Texture) || !(asset.image instanceof ImageBitmap)) continue;
    unique.set(asset.image, unique.has(asset.image) ? null : asset);
  }

  const sources = new Map<THREE.Texture, Blob>();
  for (const texture of unique.values()) {
    if (!texture || texture.onUpdate) continue;
    const index = parser.associations.get(texture)?.textures;
    if (index === undefined) continue;
    const image = parser.json.images?.[parser.json.textures[index].source];
    if (image?.bufferView === undefined) continue;
    const bytes: ArrayBuffer = await parser.getDependency('bufferView', image.bufferView);
    sources.set(texture, new Blob([bytes], { type: image.mimeType }));
    texture.onUpdate = closeUploadedBitmap;
  }
  if (sources.size) return textureRecovery(sources);
}

function closeUploadedBitmap(texture: THREE.Texture) {
  if (texture.image instanceof ImageBitmap) texture.image.close();
}

// Keep the parser and its full GLB out of the mounted avatar's closure.
function textureRecovery(sources: Map<THREE.Texture, Blob>) {
  let restoring: Promise<void> | undefined;
  async function decode() {
    const results = await Promise.allSettled(Array.from(sources, async ([texture, blob]) => {
      if (!(texture.image instanceof ImageBitmap) || texture.image.width) return;
      // Match GLTFLoader's ImageBitmapLoader options exactly.
      const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      if (!sources.has(texture)) {
        bitmap.close();
        return;
      }
      texture.image = bitmap;
      texture.needsUpdate = true;
    }));
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason;
    }
  }
  return {
    restore() {
      return restoring ??= decode().finally(() => { restoring = undefined; });
    },
    dispose() {
      for (const texture of sources.keys()) texture.onUpdate = null;
      sources.clear();
    },
  };
}
