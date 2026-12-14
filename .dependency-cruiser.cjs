module.exports = {
  forbidden: [
    {
      name: "independent-acceptance",
      severity: "error",
      from: { path: "^(e2e/|playwright[^/]*\\.ts$|scripts/acceptance/)" },
      to: { path: "^(apps|prototype)/", reachable: true },
    },
    { name: "no-cycles", severity: "error", from: {}, to: { circular: true } },
    { name: "resolved-imports", severity: "error", from: {}, to: { couldNotResolve: true } },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
  },
};
