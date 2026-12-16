module.exports = {
  forbidden: [
    {
      name: "shared-is-lower-level",
      severity: "error",
      from: { path: "^apps/web/src/shared/" },
      to: { path: "^apps/web/src/(app|features)/", reachable: true },
    },
    {
      name: "feature-boundary",
      severity: "error",
      from: { path: "^apps/web/src/features/([^/]+)/" },
      to: { path: "^apps/web/src/(app/|features/(?!$1/))" },
    },
    {
      name: "dev-entry-only",
      severity: "error",
      from: { path: "^apps/web/", pathNot: "^apps/web/src/(demo/|main\\.tsx$)" },
      to: { path: "^apps/web/src/demo/" },
    },
    {
      name: "contracts-independent",
      severity: "error",
      from: { path: "^packages/contracts/" },
      to: { path: "^apps/", reachable: true },
    },
    {
      name: "independent-acceptance",
      severity: "error",
      from: { path: "^(e2e/|playwright[^/]*\\.ts$|scripts/acceptance/)" },
      to: { path: "^([Aa][Pp][Pp][Ss]|[Pp][Rr][Oo][Tt][Oo][Tt][Yy][Pp][Ee])/", reachable: true },
    },
    { name: "no-cycles", severity: "error", from: {}, to: { circular: true } },
    { name: "resolved-imports", severity: "error", from: {}, to: { couldNotResolve: true } },
  ],
  options: {
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
      mainFields: ["module", "main", "types"],
    },
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
  },
};
