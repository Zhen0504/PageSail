import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const backendTarget = env.VITE_BACKEND_PROXY_TARGET?.trim() || 'http://localhost:8000';

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      proxy: {
        '/api': {
          target: backendTarget,
          changeOrigin: true,
        },
        '/health': {
          target: backendTarget,
          changeOrigin: true,
        },
      },
    },
    build: {
      // The on-device embedding runtime is intentionally lazy-loaded and currently
      // lands at ~558 kB minified. Keep warnings focused on accidental app/page bloat.
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) {
              return undefined;
            }
            const normalized = id.split(path.sep).join('/');
            if (
              normalized.includes('/react/') ||
              normalized.includes('/react-dom/') ||
              normalized.includes('/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (normalized.includes('/motion/')) {
              return 'vendor-motion';
            }
            if (
              normalized.includes('/antd/') ||
              normalized.includes('/@ant-design/') ||
              normalized.includes('/rc-')
            ) {
              return 'vendor-antd';
            }
            if (normalized.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
            if (normalized.includes('/katex/')) {
              return 'vendor-katex';
            }
            if (normalized.includes('/react-markdown/')) {
              return 'vendor-react-markdown';
            }
            if (
              normalized.includes('/remark-') ||
              normalized.includes('/rehype-') ||
              normalized.includes('/unified/') ||
              normalized.includes('/micromark') ||
              normalized.includes('/mdast-') ||
              normalized.includes('/hast-') ||
              normalized.includes('/unist-') ||
              normalized.includes('/vfile')
            ) {
              return 'vendor-markdown-core';
            }
            if (normalized.includes('/@xyflow/')) {
              return 'vendor-flow';
            }
            if (
              normalized.includes('/@huggingface/transformers/') ||
              normalized.includes('/onnxruntime-web/')
            ) {
              return 'vendor-transformers';
            }
            if (normalized.includes('/@capacitor/')) {
              return 'vendor-capacitor';
            }
            return undefined;
          },
        },
      },
    },
  };
});
