/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  build: { chunkSizeWarningLimit: 900 },
  test: { environment: 'jsdom', globals: true, include: ['tests/**/*.test.ts?(x)'], testTimeout: 60000 },
});

