import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

const rootDir = import.meta.dirname;

/**
 * Dedicated standalone build for the separate Admin Control Software.
 * Outputs to `dist-admin/` with ZERO viewer TV player code so it can be hosted
 * on its own Render Static Site, Netlify, Vercel, or Cloudflare Pages domain.
 */
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'copy-admin-html-as-index',
      apply: 'build',
      closeBundle(error?: Error): void {
        if (error) return;
        const outDir = path.resolve(rootDir, 'dist-admin');
        const adminHtml = path.join(outDir, 'admin.html');
        const indexHtml = path.join(outDir, 'index.html');
        if (fs.existsSync(adminHtml)) {
          fs.copyFileSync(adminHtml, indexHtml);
        }
      },
    },
  ],
  publicDir: 'public',
  resolve: {
    alias: {
      '@': path.resolve(rootDir, '.'),
    },
  },
  build: {
    outDir: 'dist-admin',
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: path.resolve(rootDir, 'admin.html'),
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) {
            return 'vendor-firebase';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'vendor-icons';
          }
          return undefined;
        },
      },
    },
  },
});
