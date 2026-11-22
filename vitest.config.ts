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
      include: [
        "src/actions/auth.ts",
        "src/actions/gems.ts",
        "src/schemas/index.ts",
        "src/lib/utils.ts",
        "src/lib/geo.ts",
      ],
    },
  },
});
