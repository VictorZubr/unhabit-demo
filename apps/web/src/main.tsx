import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { UiProvider } from "./shared/ui/UiProvider";

const demo =
  import.meta.env.MODE === "dev" && import.meta.env.VITE_DEMO_ENABLED !== "false"
    ? (await import("./demo/DemoPanel")).DemoPanel
    : undefined;

createRoot(document.getElementById("root")!).render(
  <UiProvider>
    <App demo={demo} />
  </UiProvider>,
);
