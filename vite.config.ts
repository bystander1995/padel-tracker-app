/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

export default defineConfig(({ mode }) => {
const env = loadEnv(mode, process.cwd(), 'VITE_');
const isBeta = env.VITE_APP_FLAVOUR === 'beta';
// GitHub Pages project site lives at https://<user>.github.io/<repo>/
// The beta gets its own path, so its service worker and install never overlap the real app's.
const base = process.env.VITE_BASE ?? (isBeta ? '/padel-tracker-app/video-beta/' : '/padel-tracker-app/');

return {
  base,
  // Older phone browsers (e.g. Samsung Internet, older Android WebView) need a wider target than Vite's default.
  build: { chunkSizeWarningLimit: 1200, target: ['es2020', 'chrome87', 'safari14', 'firefox78', 'edge88'] },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: isBeta ? 'Court Log Video BETA' : 'Padel Performance',
        short_name: isBeta ? 'Court Log β' : 'Court Log',
        id: base,
        description: 'Track your padel matches and performance, fully offline.',
        theme_color: isBeta ? '#FFCD00' : '#00234C',
        background_color: '#EAF2FB',
        display: 'standalone',
        orientation: 'any',
        start_url: base,
        scope: base,
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: `${base}index.html`,
      },
    }),
  ],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
};
});
