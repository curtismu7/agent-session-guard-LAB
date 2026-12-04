import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()], root: 'web', base: './',
  build: { outDir: '../dist', emptyOutDir: true },
  define: { __LAB_VERSION__: JSON.stringify('0.1.0') },
  server: { host: '127.0.0.1', port: 7846, proxy: { '/api': 'http://127.0.0.1:7845' } },
  test: { environment: 'jsdom', setupFiles: './test-setup.js', include: ['src/**/*.test.{js,jsx}', 'test/**/*.test.{js,jsx}'], testTimeout: 15000 },
});
