import { defineConfig } from 'vite';

// 相對路徑：放在 github.io/parking-sim/ 或任何子目錄都能用
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 900 } });
