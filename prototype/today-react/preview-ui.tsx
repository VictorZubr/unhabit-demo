import { createTheme } from "@mantine/core";

export const theme = createTheme({
  fontFamily: '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
  defaultRadius: "md",
  primaryColor: "teal",
  respectReducedMotion: true,
  cursorType: "pointer",
});

const iconShapes = {
  arrow: <path d="M4 12h16m-7-7 7 7-7 7" />,
  gear: (
    <>
      <path d="m9.5 3 .6-1h3.8l1 2.8 2 .9 2.6-1 2 3.5-2 2.2v3.2l2 2.2-2 3.5-2.6-1-2 .9-1 2.8h-3.8l-1-2.8-2-.9-2.6 1-2-3.5 2-2.2v-3.2l-2-2.2 2-3.5 2.6 1 2-.9Z" />
      <circle cx="12" cy="12" r="3.5" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2.2 2.2m11.6 11.6L20 20M4 20l2.2-2.2M17.8 6.2 20 4" />
    </>
  ),
  bookmark: <path d="M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-4.5Z" />,
  flag: <path d="M5 22V4c6-5 9 4 15 0v10c-6 4-9-5-15 0" />,
  trash: <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />,
  exit: <path d="M10 3H5q-2 0-2 2v14q0 2 2 2h5m-1-9h12m-5-5 5 5-5 5" />,
};

export function Icon({ name }: { name: keyof typeof iconShapes }) {
  return (
    <svg className={`icon icon--${name}`} viewBox="0 0 24 24" aria-hidden="true">
      {iconShapes[name]}
    </svg>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <svg className="brand-mark" viewBox="0 0 36 36" aria-hidden="true">
        <path d="M5 8v11a12 12 0 0 0 24 0v-3" strokeWidth="5" />
        <path fill="currentColor" stroke="none" d="M16 17C15 7 22 2 32 2c-1 9-6 15-16 15" />
      </svg>
      Unhabit
    </div>
  );
}
