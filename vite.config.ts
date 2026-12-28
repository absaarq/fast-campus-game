import { defineConfig } from "vite";

export default defineConfig({
  build: { chunkSizeWarningLimit: 1200 },
  // For "npm run dev:client": instant reload here, game rooms from "npm run dev" next door.
  server: { proxy: { "/ws": { target: "ws://localhost:8787", ws: true } } },
});
