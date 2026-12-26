import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// VITE_BASE is set to "/<repo>/" when publishing to GitHub Pages; locally it stays "/".
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react(), tailwindcss()],
  server: { port: 5173 },
  build: {
    chunkSizeWarningLimit: 900, // three.js alone is ~750 kB (gzip ~190 kB)
    rollupOptions: {
      output: {
        // three.js is large and rarely changes: keep it in its own cached chunk.
        codeSplitting: {
          groups: [
            { name: "three", test: /node_modules[\\/]three[\\/]/ },
            { name: "r3f", test: /node_modules[\\/]@react-three[\\/]/ },
          ],
        },
      },
    },
  },
});
