import { defineConfig } from "vitest/config"

export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
  // One copy of effect, or services and schemas from two copies stop matching.
  resolve: { dedupe: ["effect"] },
})
