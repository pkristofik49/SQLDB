import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';
import { readVersion } from './server/version.js';

export default defineConfig({
  define: {
    'import.meta.env.SQLDB_BUILD': JSON.stringify(await readVersion()),
  },
  plugins: [
    vue(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'SQLDB — Databázový workspace',
        short_name: 'SQLDB',
        description: 'Prohlížeč databází Oracle, PostgreSQL a SQLite',
        lang: 'cs',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#101619',
        theme_color: '#101619',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icon-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/^\/api/],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      },
    }),
  ],
  server: { host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:3001' } },
});
