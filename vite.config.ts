import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

// meSpeak's generated emscripten source predates UTF-8 packaging.
function voiceSource(): Plugin {
  return {
    name: 'voice-encoding',
    enforce: 'pre',
    load(id) {
      if (id.replaceAll('\\', '/').endsWith('/mespeak/src/ESpeak.js')) return readFileSync(id, 'latin1')
    },
  }
}
export default defineConfig({
  plugins: [voiceSource(), react(), tailwind()],
  worker: { plugins: () => [voiceSource()] },
  clearScreen: false,
  build: { target: 'es2022' },
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/.local-dev/**'] },
  },
})
