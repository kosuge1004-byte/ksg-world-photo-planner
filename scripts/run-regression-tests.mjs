import { spawnSync } from "node:child_process";

const cases = [
  { name: "PLATEAU building ingest tool: real sample files, exact roof faces, partial fetch, CRC check, resume",
    arguments: ["--test", "./tools/plateau-building-ingest/plateau-building-ingest.test.mjs"] },
  { name: "PLATEAU building survey tool: zip directory over partial requests, ZIP64, per-folder totals",
    arguments: ["--test", "./tools/plateau-size-survey/plateau-bldg-survey.test.mjs"] },
  { name: "PLATEAU size survey tool: catalogue paging, size probes, newest-year-per-city totals",
    arguments: ["--test", "./tools/plateau-size-survey/plateau-size-survey.test.mjs"] },
  { name: "pin placement: provisional pin while the height resolves, no internal error text, no needless OSM wait",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/pin-placement-feedback-20261010.test.mjs"] },
  { name: "precision first: per-point geoid, no stored-section shortcut, fallback terrain never confirmed",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/precision-first-20261010.test.mjs"] },
  { name: "tripod crossings are searched and refined on the 1 m terrain data; no candidate stuck on a 10 m sample",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/terrain-detail-mismatch-refinement.test.mjs"] },
  { name: "free view mode: subject-free fixed-eye camera, sun/moon/milky way tracks, observer search, shared viewer restore, baseline equivalence",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/free-view.test.mjs"] },
  { name: "2026-10-09 audit fixes: old-device abort signals, carried-over moon pass, Photon labels, storage guards, shell cache pruning",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/audit-fixes-20261009.test.mjs"] },
  { name: "spot flow error causes: published data beyond-range fallback, section coverage guard, browser-safe Nominatim headers, history save failure",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/spot-flow-error-causes.test.mjs"] },
  { name: "unknown building height places the subject pin on the ground with a closable notice",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/subject-height-unknown-ground-pin.test.mjs"] },
  { name: "moon age calendar: per-day moonrise at the displayed map position, select-then-jump, today button",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/moon-calendar.test.mjs"] },
  { name: "AR camera focal length correction: 35mm-equivalent focal length to the on-screen view, per-camera saved value",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/ar-camera-focal-length.test.mjs"] },
  { name: "person placement keeps working when the map is tapped (pin menu closed like subject/tripod placement)",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/foreground-placement-map-tool.test.mjs"] },
  { name: "spot candidate monthly lists on the data drive; registrations kept in D1 while the data service is unreachable and pulled later",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/spot-candidate-list-and-pending-queue.test.mjs"] },
  { name: "terrain profile geometry and exact-only tripod candidate line integration",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/tripod-terrain-arc.test.mjs"] },
  { name: "exact tripod candidate line starts near the selected time and preserves terrain gaps",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/tripod-candidate-exact-track.test.mjs"] },
  { name: "tripod candidate line and foreground point share the exact search without altering foreground diagnostics",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/tripod-shared-exact-track-solver.test.mjs"] },
  { name: "legacy calculated and verified candidate arc geometry",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/tripod-candidate-arc-display.test.mjs"] },
  { name: "exact terrain sections become available progressively and resume only missing sections",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/tripod-terrain-section-progress.test.mjs"] },
  { name: "preset restores only condition-matched exact candidate lines from IndexedDB",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/project-terrain-arc-preset-cache.test.mjs"] },
  { name: "removed candidate visibility feature has no client, API or local-service execution path",
    arguments: ["--test", "./tests/regression/candidate-visibility-removed.test.mjs"] },
  { name: "hamburger display guide covers all main-screen lines, points, pins and controls",
    arguments: ["--test", "./tests/regression/display-guide.test.mjs"] },
  { name: "Google Maps short link resolves from the redirect without loading the maps page; client outwaits the server",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/google-maps-short-url-fast-path.test.mjs"] },
  { name: "spot search candidate list, autocomplete, spelling variants and map-centre ranking",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/place-candidates.test.mjs"] },
  { name: "GSI z16 water polygons preserve point order, land, river and lake classification",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/gsi-water-surface.test.mjs"] },
  { name: "GSI bridge roads preserve existing deck DEM or use the two approach elevations",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/gsi-bridge-surface.test.mjs"] },
  { name: "water-only client splits failed batches and preserves completed work",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/water-only-client-resilience.test.mjs"] },
  { name: "compact water-only Overpass queries preserve pointwise classification",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/water-only-query.test.mjs"] },
  { name: "browser direct Overpass fallback after Cloudflare egress timeout",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/site-context-browser-overpass-fallback.test.mjs"] },
  { name: "download source preservation, geoid queue, cancellation and full bearing runtime",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/download-runtime.test.mjs"] },
  { name: "bearing profile batch endpoint precision and fallback",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/bearing-profile-batch.test.mjs"] },
  { name: "registered spot coordinate snap and visible direct-download fallback reason",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/registered-spot-snap-and-fallback-notice.test.mjs"] },
  { name: "registered structures anchor to catalogue coordinates and never fall back to ground",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/registered-structure-height-anchor.test.mjs"] },
  { name: "verified DEM terrain obstruction filters tripod candidates without guessing on failures",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/terrain-los-filter.test.mjs"] },
  { name: "every landmark states subject surface and height; unverified list only shrinks",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/landmark-subject-spec.test.mjs"] },
  { name: "landmark height audit measures against the app DEM ground and applies only accepted rows",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/landmark-height-audit.test.mjs"] },
  { name: "bearing profile manager batch round-trip reduction",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/bearing-profile-batch-runtime.test.mjs"] },
  { name: "E-drive exact profile chunks arbitrary coordinates without legacy fallback",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/edrive-exact-profile-runtime.test.mjs"] },
  { name: "registered profiles avoid the per-bearing path; arbitrary coordinates complete on device",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/registered-profile-no-direct-fallback.test.mjs"] },
  { name: "precomputed terrain accelerates coarse spot search while preserving exact refinement",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/precomputed-spot-search-terrain.test.mjs"] },
  { name: "device-direct GSI terrain equals server values and survives a Pages outage",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/device-direct-terrain.test.mjs"] },
  { name: "stale 3D preview cancellation",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/preview-cancellation.test.mjs"] },
  { name: "tripod candidate arc, downloaded-profile shortcut and progressive 3D preview",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/tripod-arc-and-preview-speed.test.mjs"] },
  { name: "persistent site-context connection recovery and network fallback",
    arguments: ["--import", "./scripts/register-typescript-source-loader.mjs", "--test", "./tests/regression/site-context-connection-recovery.test.mjs"] },
  { name: "downloaded data audit fixes", arguments: ["./scripts/verify-downloaded-data-audit-fixes-20260908.mjs"] },
  { name: "river point geoid final", arguments: ["./scripts/verify-river-point-geoid-final-20260908.mjs"] },
  { name: "bearing profile download stall guard", arguments: ["./scripts/verify-bearing-profile-download-stall-fix-20260908.mjs"] },
  { name: "bearing profile direct-download root-cause fixes", arguments: ["./scripts/verify-bearing-profile-direct-download-20260909.mjs"] },
  { name: "bearing profile server-job concurrency (retained unused path)", arguments: ["./scripts/verify-bearing-profile-job-concurrency-20260909.mjs"] },
  { name: "bearing profile server-job timeout safety (retained unused path)", arguments: ["./scripts/verify-bearing-profile-job-timeout-safety-20260909.mjs"] },
  { name: "bearing profile server-job progress persistence (retained unused path)", arguments: ["./scripts/verify-bearing-profile-progress-visibility-20260909.mjs"] },
  {
    name: "downloaded spot high precision cache",
    arguments: ["./scripts/verify-downloaded-spot-high-precision-20260908.mjs"],
  },
  {
    name: "downloaded site context cache",
    arguments: ["./scripts/verify-downloaded-site-context-cache-20260908.mjs"],
  },
  {
    name: "downloaded data detailed management",
    arguments: ["./scripts/verify-downloaded-data-management-detail-20260908.mjs"],
  },
  {
    name: "downloaded spot shared DEM reference management",
    arguments: ["./scripts/verify-downloaded-spot-shared-dem-refs-20260908.mjs"],
  },
  {
    name: "water surface zero-elevation contracts",
    arguments: ["./scripts/verify-water-surface-zero-20260903.mjs"],
  },
  {
    name: "production calculation regression",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/core-calculations.test.mjs",
    ],
  },
  {
    name: "tripod candidate round-trip / multi-intersection / height-basis regression",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/tripod-candidate-round-trip.test.mjs",
    ],
  },
  {
    name: "tripod candidate and preview share the same forward terrain model",
    arguments: ["./scripts/verify-tripod-preview-forward-model-20260830.mjs"],
  },
  {
    name: "tripod candidate progressive display and finite fallback waits",
    arguments: ["./scripts/verify-tripod-candidate-performance-resilience.mjs"],
  },
  {
    name: "tripod candidate visible fallback and progressive rendering",
    arguments: ["./scripts/verify-tripod-candidate-rendering.mjs"],
  },
  {
    name: "surface obstruction (building + vegetation) line-of-sight geometry (Phase2-3)",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/surface-obstruction-line-of-sight.test.mjs",
    ],
  },
  {
    name: "viewCorrection integration wiring",
    arguments: ["./scripts/verify-view-correction.mjs"],
  },
  {
    name: "Karney inverse geodesic references",
    arguments: ["./scripts/verify-geodesic-comparison.mjs"],
  },
  {
    name: "Karney direct geodesic references",
    arguments: ["./scripts/verify-geodesic-direct.mjs"],
  },
  {
    name: "shared frame-boundary wiring and telephoto sampling",
    arguments: ["./scripts/verify-frame-boundaries.mjs"],
  },
  {
    name: "condition-complete cache keys and invalidation",
    arguments: ["./scripts/verify-cache-keys.mjs"],
  },
  {
    name: "stale search-generation rejection",
    arguments: ["./scripts/verify-search-generation.mjs"],
  },
  {
    name: "search progress, generation and ETA",
    arguments: ["./scripts/verify-search-progress.mjs"],
  },
  {
    name: "progressive DEM/Google 3D occlusion wiring",
    arguments: ["./scripts/verify-occlusion-state.mjs"],
  },
  {
    name: "user-visible errors and fallbacks",
    arguments: ["./scripts/verify-user-error-handling.mjs"],
  },
  {
    name: "precision descriptions and unchanged defaults",
    arguments: ["./scripts/verify-precision-descriptions.mjs"],
  },
  {
    name: "performance and lifecycle cleanup",
    arguments: ["./scripts/verify-performance-lifecycle.mjs"],
  },
  {
    name: "focal-length input contract",
    arguments: ["./scripts/verify-focal-length-input.mjs"],
  },
  {
    name: "Google Maps URL parsing",
    arguments: ["./scripts/verify-google-maps-url.mjs"],
  },
  {
    name: "static Japan landmark instant search",
    arguments: ["./scripts/verify-static-landmark-search-20260831.mjs"],
  },
  {
    name: "subject building roof resolution and saved-history round trip",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/subject-roof-resolution.test.mjs",
    ],
  },
  {
    name: "Android, iPhone and browser compatibility contracts",
    arguments: ["./scripts/verify-platform-compatibility.mjs"],
  },
  {
    name: "3D map pointer input is not blocked by 2D placement overlays",
    arguments: ["./scripts/verify-3d-map-input-20260903.mjs"],
  },
  {
    name: "Cesium Google Photorealistic root usage counter matches root-request unit",
    arguments: ["./scripts/verify-cesium-root-usage-counter-20260907.mjs"],
  },
  {
    name: "final source cleanup and strict TypeScript contracts",
    arguments: ["./scripts/verify-final-cleanup.mjs"],
  },
  {
    name: "search engine indexing exclusion contracts",
    arguments: ["./scripts/verify-search-engine-exclusion.mjs"],
  },
  {
    name: "Chrome PWA installability contracts",
    arguments: ["./scripts/verify-pwa-installability.mjs"],
  },
  {
    name: "bundled JPGEO2024 interpolation and network-free geoid API",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/gsi-geoid-local.test.mjs",
    ],
  },
  {
    name: "resilient Cloudflare DEM batching",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/gsi-elevation-client.test.mjs",
    ],
  },
  {
    name: "GSI elevation R2, memory, shared and bypass cache paths",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/gsi-elevation-cache-path.test.mjs",
    ],
  },
  {
    name: "GSI GML local DEM encoding, interpolation and R2-first lookup",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/gsi-local-dem.test.mjs",
    ],
  },
  {
    name: "authenticated E-drive DEM gateway security and precision-tier ordering",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/local-dem-gateway.test.mjs",
      "./tests/regression/local-dem-registration.test.mjs",
      "./tests/regression/http-request-limits.test.mjs",
      "./tools/local-dem-server/local-dem-server.test.mjs",
    ],
  },
  {
    name: "Dynamic Spot persistence, provenance, resume, exact identity and API safety",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/dynamic-spots.test.mjs",
    ],
  },
  {
    name: "constrained bicubic interpolation (overshoot clamping)",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "./tests/regression/constrained-bicubic-interpolation.test.mjs",
    ],
  },
  {
    name: "DEM 4x4 neighborhood: tile boundary, NoData, sea gaps, cliffs, LOS safe-side (Phase F-1)",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "./tests/regression/gsi-elevation-neighborhood.test.mjs",
    ],
  },
  {
    name: "celestial occlusion recalculation and boundary stability",
    arguments: ["./scripts/verify-celestial-occlusion-stability.mjs"],
  },
  {
    name: "person placement and display contracts",
    arguments: ["./scripts/verify-person-display.mjs"],
  },
  {
    name: "Cloudflare Pages Functions migration contracts",
    arguments: ["./scripts/verify-cloudflare-migration.mjs"],
  },
  {
    name: "R2 full free-tier safety on all cache paths",
    arguments: ["./scripts/verify-r2-safety-all-paths-20260824.mjs"],
  },
  {
    name: "device DEM tile cache parity with server interpolation",
    arguments: ["--experimental-strip-types", "./scripts/verify-device-dem-tile-cache-20260829.mjs"],
  },
  {
    name: "tripod candidate speed caches preserve exact-result safety (persistent per-device seed cache disabled)",
    arguments: ["--experimental-strip-types", "./scripts/verify-tripod-speed-cache-20260829.mjs"],
  },
  {
    command: process.execPath,
    arguments: ["./scripts/verify-tripod-candidate-weather-cell-20260908.mjs"],
  },
  {
    name: "tripod timeout-elimination: bounded abortable water/river helpers",
    arguments: ["./scripts/verify-tripod-timeout-elimination-20260907.mjs"],
  },
  {
    name: "spot search surrounding-data three-choice flow",
    arguments: ["./scripts/verify-spot-search-surrounding-download-choice-20260908.mjs"],
  },
  {
    name: "Cloudflare API and geo-tz runtime contracts",
    arguments: [
      "--import",
      "./scripts/register-typescript-source-loader.mjs",
      "--test",
      "./tests/regression/cloudflare-functions.test.mjs",
    ],
  },
];

const failures = [];
for (const testCase of cases) {
  const normalized = typeof testCase === "string"
    ? { name: testCase, command: process.execPath, arguments: [testCase] }
    : {
        name: testCase.name ?? testCase.script ?? testCase.arguments?.[0] ?? "unnamed regression",
        command: testCase.command ?? process.execPath,
        arguments: testCase.arguments ?? (testCase.script ? [testCase.script] : []),
      };
  if (normalized.arguments.length === 0) {
    throw new Error(`${normalized.name}: regression test has no executable arguments`);
  }
  console.log(`\n[regression] ${normalized.name}`);
  // Use the same production-source loader for every Node case, including the
  // older strip-types scripts whose transitive imports are extensionless.
  const argumentsWithLoader = normalized.command === process.execPath &&
    !normalized.arguments.includes("./scripts/register-typescript-source-loader.mjs")
    ? ["--import", "./scripts/register-typescript-source-loader.mjs", ...normalized.arguments]
    : normalized.arguments;
  const result = spawnSync(normalized.command, argumentsWithLoader, {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) {
    throw new Error(`${normalized.name}: ${result.error.message}`);
  }
  // 2026-10-09: 1件失敗しても残りを実行し、最後に失敗した項目をまとめて表示する
  // （以前は最初の失敗で止まり、後ろのテストが実行されなかった）。
  if (result.status !== 0) {
    failures.push(`${normalized.name} (exit code ${result.status ?? "unknown"})`);
    console.error(`[regression] FAIL: ${normalized.name}`);
  }
}

if (failures.length > 0) {
  console.error(`\nRegression suite: FAIL (${failures.length} of ${cases.length} groups)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`\nRegression suite: PASS (${cases.length} groups)`);
