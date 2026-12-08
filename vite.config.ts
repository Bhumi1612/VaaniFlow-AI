import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig(({ mode }) => {
  const enableCloudflare = mode !== 'test' && process.env.DISABLE_CF_PLUGIN !== '1';
  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(enableCloudflare ? [cloudflare()] : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    worker: {
      format: 'es',
    },
  };
});
