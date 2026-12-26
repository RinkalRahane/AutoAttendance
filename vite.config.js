import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (!res.headersSent) {
              res.writeHead(502, { 'Content-Type': 'application/json' });
            }
            res.end(
              JSON.stringify({
                detail:
                  'Backend API server at http://127.0.0.1:8000 is unreachable. Start the FastAPI backend (uvicorn main:app --port 8000) and retry.',
              })
            );
          });
        },
      },
    },
  },
});
