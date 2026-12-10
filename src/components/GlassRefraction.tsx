/*
 * Edge displacement adapted from Liquid Glass UI's controls/glass/refractionMap.ts.
 * https://github.com/bilalgursen/liquid-glass
 *
 * MIT License
 * Copyright (c) 2026 Bilal Abdullah Gürşen
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { useEffect, useId, useRef } from 'react';

function paintRefractionMap(canvas: HTMLCanvasElement, width: number, height: number, radius: number) {
  canvas.width = Math.ceil(width / 2);
  canvas.height = Math.ceil(height / 2);
  const context = canvas.getContext('2d');
  if (!context) return;

  const image = context.createImageData(canvas.width, canvas.height);
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const half = Math.min(halfWidth, halfHeight);
  const corner = Math.min(radius, half);

  for (let row = 0; row < image.height; row++) {
    const y = (row + 0.5) * height / image.height - halfHeight;
    for (let column = 0; column < image.width; column++) {
      const x = (column + 0.5) * width / image.width - halfWidth;
      const dx = Math.abs(x) - (halfWidth - corner);
      const dy = Math.abs(y) - (halfHeight - corner);
      const distance = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - corner;
      const rim = Math.max(0, 1 - Math.abs(distance) / half) ** 8;
      const coverage = Math.min(1, Math.max(0, (1.5 - distance) / 2));
      const bend = 127 * rim * coverage ** 2 * (3 - 2 * coverage) / (Math.hypot(x, y) || 1);
      const offset = (row * image.width + column) * 4;
      image.data[offset] = 127.5 - x * bend;
      image.data[offset + 1] = 127.5 - y * bend;
      image.data[offset + 2] = 128;
      image.data[offset + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

/** Defines a backdrop filter for its parent, in the document that owns the surface. */
export function GlassRefraction() {
  const id = `glass-refraction-${useId()}`;
  const mapRef = useRef<SVGFEImageElement>(null);

  useEffect(() => {
    const image = mapRef.current;
    const surface = image?.ownerSVGElement?.parentElement;
    const view = surface?.ownerDocument.defaultView;
    if (!image || !surface || !view || !CSS.supports('backdrop-filter', `url("#${id}")`)) return;

    const reducedTransparency = view.matchMedia('(prefers-reduced-transparency: reduce)');
    const canvas = surface.ownerDocument.createElement('canvas');
    const observer = new ResizeObserver(([entry]) => {
      const { inlineSize: width, blockSize: height } = entry.borderBoxSize[0];
      if (width < 1 || height < 1) return;
      const radius = Number.parseFloat(view.getComputedStyle(surface).borderTopLeftRadius) || 0;
      const map = paintRefractionMap(canvas, width, height, radius);
      if (!map) return;

      image.setAttribute('width', String(width));
      image.setAttribute('height', String(height));
      image.setAttribute('href', map);
      surface.style.setProperty('--glass-refraction', `url("#${id}")`);
    });
    const stop = () => {
      observer.disconnect();
      surface.style.removeProperty('--glass-refraction');
    };
    const update = () => {
      if (reducedTransparency.matches) stop();
      else observer.observe(surface, { box: 'border-box' });
    };
    update();
    reducedTransparency.addEventListener('change', update);
    return () => {
      reducedTransparency.removeEventListener('change', update);
      stop();
    };
  }, [id]);

  return (
    <svg className="glass-filter-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id={id} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage ref={mapRef} x="0" y="0" preserveAspectRatio="none" result="refractionMap" />
          <feDisplacementMap in="SourceGraphic" in2="refractionMap" scale="22" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  );
}
