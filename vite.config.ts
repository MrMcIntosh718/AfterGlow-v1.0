import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vitejs.dev/config/
export default defineConfig({
  // NEXT_PUBLIC_ variables are explicitly documented as browser-safe in this project.
  // Do not add server-only prefixes such as MAPBOX_ACCESS_TOKEN here.
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    port: 3000,
    hmr: false,
  },
});

