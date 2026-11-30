import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022', assetsInlineLimit: 0,
    rollupOptions: { output: { manualChunks: { three: ['three', 'three/examples/jsm/loaders/GLTFLoader.js'] } } },
  },
  server: { port: 5151, strictPort: true },
});
