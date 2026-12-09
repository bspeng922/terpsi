import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ command }) => {
  const development = command === 'serve';
  const nonce = 'terpsi-development';
  const csp = [
    "default-src 'self'",
    `script-src 'self'${development ? ` 'nonce-${nonce}'` : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    `connect-src 'self' blob: data:${development ? ' ws://127.0.0.1:*' : ''}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "form-action 'none'",
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ');

  return {
    base: './',
    server: { watch: { ignored: ['**/release/**', '**/native/system-audio/target/**'] } },
    html: development ? { cspNonce: nonce } : undefined,
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'terpsi-content-security-policy',
        transformIndexHtml: { order: 'pre', handler: (html) => html.replace('%TERPSI_CSP%', csp) },
      },
    ],
  };
});
