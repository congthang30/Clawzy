import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const useHttps = process.env.HTTPS === 'true';
const keyPath = path.resolve(process.cwd(), 'certs', 'key.pem');
const certPath = path.resolve(process.cwd(), 'certs', 'cert.pem');

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    https:
      useHttps && fs.existsSync(keyPath) && fs.existsSync(certPath)
        ? {
            key: fs.readFileSync(keyPath),
            cert: fs.readFileSync(certPath),
          }
        : undefined,
    proxy: {
      '/api': {
        target: useHttps ? 'https://localhost:3001' : 'http://localhost:3001',
        changeOrigin: false,
        secure: false,
      },
      '/ws': {
        target: useHttps ? 'wss://localhost:3001' : 'ws://localhost:3001',
        ws: true,
        secure: false,
      },
    },
  },
});
