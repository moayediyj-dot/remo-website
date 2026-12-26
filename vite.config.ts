import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          if (fs.existsSync(distDir)) {
            // Read-only copy of catalog.json for static/Cloudflare Workers JSON fallback
            const catalogSrc = path.resolve(__dirname, 'data/catalog.json');
            const catalogDest = path.resolve(distDir, 'catalog-fallback.json');
            if (fs.existsSync(catalogSrc)) {
              fs.copyFileSync(catalogSrc, catalogDest);
            }
            // Emit ONLY public Firebase web config fields (never copy data/owner.json or secrets)
            const fbSrc = path.resolve(__dirname, 'firebase-applet-config.json');
            const fbDest = path.resolve(distDir, 'firebase-config.json');
            if (fs.existsSync(fbSrc)) {
              try {
                const raw = JSON.parse(fs.readFileSync(fbSrc, 'utf8')) as Record<string, unknown>;
                const publicCfg = {
                  projectId: String(raw.projectId || ''),
                  appId: String(raw.appId || ''),
                  apiKey: String(raw.apiKey || ''),
                  authDomain: String(raw.authDomain || ''),
                  firestoreDatabaseId: String(raw.firestoreDatabaseId || ''),
                  storageBucket: String(raw.storageBucket || ''),
                  messagingSenderId: String(raw.messagingSenderId || ''),
                };
                fs.writeFileSync(fbDest, JSON.stringify(publicCfg, null, 2), 'utf8');
              } catch {
                // Skip emitting if config JSON cannot be parsed
              }
            }
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
