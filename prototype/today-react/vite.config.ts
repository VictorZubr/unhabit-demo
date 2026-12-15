import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
  build: {
    outDir: mode === "habit-form" ? "dist/habit-form" : "dist",
    license: true,
    rolldownOptions: {
      input: mode === "habit-form" ? "habit-form.html" : "index.html",
      onLog(level, log, report) {
        // Mantine's React Server Components markers have no effect in this client-only build.
        if (log.code === "MODULE_LEVEL_DIRECTIVE" && log.id?.replaceAll("\\", "/").includes("/@mantine/")) {
          return;
        }

        report(level, log);
      },
    },
  },
}));
