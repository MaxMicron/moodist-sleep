import { defineConfig, fontProviders } from 'astro/config';

import react from '@astrojs/react';
import AstroPWA from '@vite-pwa/astro';

export default defineConfig({
  // Use the tree-shakable icon modules instead of bundling whole CommonJS sets.
  vite: {
    plugins: [
      {
        name: 'moodist-client-icons',
        enforce: 'pre',
        transform(code, id, options) {
          if (
            options?.ssr ||
            !id.endsWith('.tsx') ||
            !code.includes('react-icons/')
          )
            return;
          return code.replace(
            /(['"]react-icons\/\w+\/index)(['"])/g,
            '$1.esm.js$2',
          );
        },
      },
    ],
  },
  fonts: [
    {
      cssVariable: '--font-inter',
      name: 'Inter',
      provider: fontProviders.google(),
      styles: ['normal'],
      subsets: ['latin'],
      weights: [400, 500],
    },
    {
      cssVariable: '--font-inter-tight',
      name: 'Inter Tight',
      provider: fontProviders.google(),
      styles: ['normal'],
      subsets: ['latin'],
      weights: [600, 700],
    },
    {
      cssVariable: '--font-fraunces',
      name: 'Fraunces',
      provider: fontProviders.google(),
      styles: ['normal'],
      subsets: ['latin'],
      weights: [400, 500, 600],
    },
  ],
  integrations: [
    react(),
    AstroPWA({
      manifest: {
        background_color: '#09090b',
        description: 'Ambient sounds for focus and calm.',
        display: 'standalone',
        icons: [
          ...[72, 128, 144, 152, 192, 256, 512].map(size => ({
            sizes: `${size}x${size}`,
            src: `/assets/pwa/${size}.png`,
            type: 'image/png',
          })),
        ],
        name: 'Moodist',
        orientation: 'any',
        scope: '/',
        short_name: 'Moodist',
        start_url: '/',
        theme_color: '#09090b',
      },
      registerType: 'prompt',
      workbox: {
        globPatterns: ['**/*'],
        globIgnores: [
          'sounds/**',
          '**/node_modules/**',
          'images/scene-!(cabin|kyoto|ocean).webp',
        ],
        runtimeCaching: [
          {
            urlPattern: /\/images\/scene-.*\.webp$/,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'moodist-scenes-v1' },
          },
          {
            urlPattern: /\/sounds\/.*\.(mp3|wav)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'moodist-sounds-v1',
              rangeRequests: true,
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
        maximumFileSizeToCacheInBytes: Number.MAX_SAFE_INTEGER,
        navigateFallback: '/',
      },
    }),
  ],
});
