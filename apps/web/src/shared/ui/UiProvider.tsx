import { MantineProvider, createTheme } from "@mantine/core";
import type { PropsWithChildren } from "react";

import "@mantine/core/styles.layer.css";
import "./ui.css";

const theme = createTheme({
  fontFamily: "Segoe UI, system-ui, sans-serif",
  headings: { fontFamily: "Segoe UI, system-ui, sans-serif" },
  primaryColor: "forest",
  colors: {
    forest: [
      "#eff6f2",
      "#e3eee4",
      "#cadfd1",
      "#a9cbb6",
      "#85b29a",
      "#609579",
      "#40785d",
      "#245c46",
      "#1a4937",
      "#172f2a",
    ],
  },
  primaryShade: 7,
  defaultRadius: "md",
  components: {
    Button: { defaultProps: { size: "md" } },
    TextInput: { defaultProps: { size: "md" } },
  },
});

export function UiProvider({ children }: PropsWithChildren) {
  return (
    <MantineProvider theme={theme} forceColorScheme="light">
      {children}
    </MantineProvider>
  );
}
