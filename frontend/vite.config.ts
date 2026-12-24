import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const rootDir = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig(({ mode }) => {
  const { PORT = '3000' } = loadEnv(mode, rootDir, 'PORT');

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: { '/api': `http://localhost:${PORT}` },
    },
    test: {
      environment: 'jsdom',
      include: ['test/**/*.test.tsx'],
      setupFiles: './test/setup.ts',
    },
  };
});
