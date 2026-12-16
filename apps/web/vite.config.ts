import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.VITE_API_TARGET || "http://127.0.0.1:8000";
  const proxy = { "/api": { target } };

  return {
    plugins: [react()],
    server: { proxy },
    preview: { proxy },
    build: {
      rolldownOptions: {
        onLog(level, log, handler) {
          const source = log.id ?? log.loc?.file ?? log.message;
          const mantineSource = /[\\/]@mantine[\\/](core|hooks)[\\/]/.test(source);
          if (
            log.code === "MODULE_LEVEL_DIRECTIVE" &&
            log.message.includes('"use client"') &&
            mantineSource
          )
            return;
          handler(level, log);
        },
      },
    },
  };
});
