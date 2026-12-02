import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      // Lapisan logika. Komponen (.tsx), halaman, dan hook UI (src/features) sengaja tidak diukur.
      include: [
        "src/actions/**/*.ts",
        "src/lib/**/*.ts",
        "src/schemas/**/*.ts",
        "src/types/**/*.ts",
        "src/middleware.ts",
        "src/app/api/**/*.ts",
      ],
    },
  },
});
