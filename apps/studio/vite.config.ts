import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom') || id.includes('node_modules/zustand')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'vendor-icons';
          }
          if (id.includes('node_modules/lottie-web')) {
            return 'vendor-lottie';
          }
          if (id.includes('capcut-cloned-templates')) return 'catalog-templates';
          if (id.includes('capcut-cloned-texts')) return 'catalog-texts';
          if (id.includes('capcut-cloned-luts')) return 'catalog-luts';
          if (id.includes('capcut-cloned-stickers')) return 'catalog-stickers';
          if (id.includes('/engine/WebGLCompositor') || id.includes('/engine/OverlayRenderer') || id.includes('/engine/AnimatedImageCache')) {
            return 'engine-renderer';
          }
          if (id.includes('packages/schema/dist')) return 'tcapcut-schema';
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:47890',
        changeOrigin: true,
      },
    },
  },
});
