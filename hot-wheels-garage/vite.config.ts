import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // "prompt" without a prompt: a new version waits until the app is next
      // opened, so an update can never reload the page in the middle of a scan.
      registerType: 'prompt',
      injectRegister: 'script-defer',
      manifest: false, // hand-written in public/manifest.webmanifest
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/\.netlify\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  // The 3D engine is one lazy ~600 kB chunk; that is expected.
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
