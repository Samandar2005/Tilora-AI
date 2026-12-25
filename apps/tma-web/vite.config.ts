import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const configDir = dirname(fileURLToPath(import.meta.url));
const monorepoRoot = resolve(configDir, '../..');

/** Asks for the interface font together with the styles instead of after them. */
function preloadInterfaceFont(): Plugin {
  return {
    name: 'preload-interface-font',
    transformIndexHtml: {
      order: 'post',
      handler: (_html, { bundle }) =>
        Object.keys(bundle ?? {})
          .filter((file) => /onest-latin-wght/.test(file))
          .map((file) => ({
            tag: 'link',
            attrs: {
              rel: 'preload',
              as: 'font',
              type: 'font/woff2',
              href: `/${file}`,
              crossorigin: '',
            },
            injectTo: 'head-prepend',
          })),
    },
  };
}

/** Gives the script in index.html the same API address as the app. */
function apiAddressInPage(): Plugin {
  let address = '';
  return {
    name: 'api-address-in-page',
    configResolved(config) {
      address = String(config.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
    },
    transformIndexHtml: (html) => html.replace('__API_BASE__', address),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, monorepoRoot, '');
  const rawPort =
    process.env.TILORA_API_PORT || env.TILORA_API_PORT || process.env.PORT || env.PORT || '3010';
  const apiPort = mode === 'development' && rawPort === '3000' ? '3010' : rawPort;
  const apiTarget =
    process.env.VITE_API_PROXY_TARGET || env.VITE_API_PROXY_TARGET || `http://127.0.0.1:${apiPort}`;

  return {
    plugins: [react(), preloadInterfaceFont(), apiAddressInPage()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          ws: true, // live talks
        },
        '/health': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      rollupOptions: {
        output: {
          // React changes rarely: after a release only the app's own files are downloaded again
          manualChunks: { react: ['react', 'react-dom', 'react-dom/client'] },
        },
      },
    },
  };
});
