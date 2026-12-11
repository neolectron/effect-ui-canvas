import { defineConfig } from "vite"

export default defineConfig({
  // GitHub Pages serves the site under /<repo>/.
  base: "./",
  // Yoga's WebAssembly loader uses top-level await.
  build: { target: "es2022", outDir: "dist", emptyOutDir: true },
  // One copy of effect, or services and schemas from two copies stop matching.
  resolve: { dedupe: ["effect"] },
})
